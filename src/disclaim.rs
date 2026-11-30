//! macOS: run a program as its own responsible process, not Quoterm's.
//!
//! macOS charges privacy decisions to a process's "responsible" app, which a
//! child inherits from Quoterm. App Management then refuses `hc update` the
//! replacement of a core bundle signed by another team (Herdr's), unless
//! Quoterm itself may manage apps, and asks for it. Disclaimed, `hc` is its
//! own responsible process: the core replaces its own bundle, as it does when
//! run from a terminal (herdr-core's holders spawn the same way).

use std::ffi::{CString, OsStr, OsString};
use std::io::{self, Read};
use std::os::fd::{FromRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::process::ExitStatusExt;
use std::process::{Command, Output};

type Disclaim = unsafe extern "C" fn(*mut libc::posix_spawnattr_t, libc::c_int) -> libc::c_int;
/// <spawn.h>: close every descriptor not set up by the file actions.
const POSIX_SPAWN_CLOEXEC_DEFAULT: libc::c_short = 0x4000;

/// `cmd.output()` with stdin from /dev/null, disclaiming responsibility.
/// Its program, arguments and environment; a working directory isn't supported.
pub fn output(cmd: &Command) -> io::Result<Output> {
    let child = spawn(cmd, true)?;
    child.wait_with_output()
}

pub(crate) struct Child {
    pub(crate) pid: libc::pid_t,
    stdout: OwnedFd,
    stderr: OwnedFd,
}

fn cstring(s: &OsStr) -> io::Result<CString> {
    CString::new(s.as_bytes()).map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a NUL byte in a command"))
}

fn check(code: libc::c_int) -> io::Result<()> {
    if code == 0 { Ok(()) } else { Err(io::Error::from_raw_os_error(code)) }
}

fn pipe() -> io::Result<(OwnedFd, OwnedFd)> {
    let mut fds = [0 as RawFd; 2];
    if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: pipe() just returned these two open descriptors, owned from here.
    let (read, write) = unsafe { (OwnedFd::from_raw_fd(fds[0]), OwnedFd::from_raw_fd(fds[1])) };
    for fd in fds {
        unsafe { libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC) };
    }
    Ok((read, write))
}

pub(crate) fn spawn(cmd: &Command, disclaim: bool) -> io::Result<Child> {
    if cmd.get_current_dir().is_some() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "disclaim::spawn takes no working directory"));
    }
    let program = cstring(cmd.get_program())?;
    let mut argv = vec![program.clone()];
    for arg in cmd.get_args() {
        argv.push(cstring(arg)?);
    }
    let mut env: Vec<(OsString, OsString)> = std::env::vars_os().collect();
    for (key, value) in cmd.get_envs() {
        env.retain(|(k, _)| k != key);
        if let Some(value) = value {
            env.push((key.to_owned(), value.to_owned()));
        }
    }
    let envp: Vec<CString> = env
        .iter()
        .map(|(k, v)| {
            let mut kv = k.clone();
            kv.push("=");
            kv.push(v);
            cstring(&kv)
        })
        .collect::<io::Result<_>>()?;
    let mut argv_ptrs: Vec<*mut libc::c_char> = argv.iter().map(|a| a.as_ptr() as *mut _).collect();
    argv_ptrs.push(std::ptr::null_mut());
    let mut envp_ptrs: Vec<*mut libc::c_char> = envp.iter().map(|e| e.as_ptr() as *mut _).collect();
    envp_ptrs.push(std::ptr::null_mut());

    let (out_read, out_write) = pipe()?;
    let (err_read, err_write) = pipe()?;
    let dev_null = c"/dev/null";
    unsafe {
        let mut actions: libc::posix_spawn_file_actions_t = std::mem::zeroed();
        check(libc::posix_spawn_file_actions_init(&mut actions))?;
        let mut attr: libc::posix_spawnattr_t = std::mem::zeroed();
        if let Err(e) = check(libc::posix_spawnattr_init(&mut attr)) {
            libc::posix_spawn_file_actions_destroy(&mut actions);
            return Err(e);
        }
        let result = (|| -> io::Result<libc::pid_t> {
            use std::os::fd::AsRawFd;
            check(libc::posix_spawn_file_actions_addopen(&mut actions, 0, dev_null.as_ptr(), libc::O_RDONLY, 0))?;
            check(libc::posix_spawn_file_actions_adddup2(&mut actions, out_write.as_raw_fd(), 1))?;
            check(libc::posix_spawn_file_actions_adddup2(&mut actions, err_write.as_raw_fd(), 2))?;
            check(libc::posix_spawnattr_setflags(&mut attr, POSIX_SPAWN_CLOEXEC_DEFAULT))?;
            if disclaim {
                let symbol = libc::dlsym(libc::RTLD_DEFAULT, c"responsibility_spawnattrs_setdisclaim".as_ptr());
                // Absent (an old macOS): run it as before rather than not at all.
                if !symbol.is_null() {
                    let disclaim = std::mem::transmute::<*mut libc::c_void, Disclaim>(symbol);
                    check(disclaim(&mut attr, 1))?;
                }
            }
            let mut pid: libc::pid_t = 0;
            check(libc::posix_spawnp(
                &mut pid,
                program.as_ptr(),
                &actions,
                &attr,
                argv_ptrs.as_ptr(),
                envp_ptrs.as_ptr(),
            ))?;
            Ok(pid)
        })();
        libc::posix_spawnattr_destroy(&mut attr);
        libc::posix_spawn_file_actions_destroy(&mut actions);
        let pid = result?;
        drop((out_write, err_write));
        Ok(Child { pid, stdout: out_read, stderr: err_read })
    }
}

impl Child {
    pub(crate) fn wait_with_output(self) -> io::Result<Output> {
        let Child { pid, stdout, stderr } = self;
        let errors = std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = std::fs::File::from(stderr).read_to_end(&mut buf);
            buf
        });
        let mut out = Vec::new();
        let read = std::fs::File::from(stdout).read_to_end(&mut out);
        let err = errors.join().unwrap_or_default();
        let mut status = 0;
        loop {
            if unsafe { libc::waitpid(pid, &mut status, 0) } == pid {
                break;
            }
            let e = io::Error::last_os_error();
            if e.kind() != io::ErrorKind::Interrupted {
                return Err(e);
            }
        }
        read?;
        Ok(Output { status: std::process::ExitStatus::from_raw(status), stdout: out, stderr: err })
    }
}

/// The process macOS charges `pid`'s privacy decisions to (tests).
#[cfg(test)]
pub(crate) fn responsible_for(pid: libc::pid_t) -> Option<libc::pid_t> {
    type Responsible = unsafe extern "C" fn(libc::pid_t) -> libc::pid_t;
    let symbol = unsafe { libc::dlsym(libc::RTLD_DEFAULT, c"responsibility_get_pid_responsible_for_pid".as_ptr()) };
    (!symbol.is_null()).then(|| unsafe { std::mem::transmute::<*mut libc::c_void, Responsible>(symbol)(pid) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_disclaimed_program_is_its_own_responsible_process() {
        let Some(ours) = responsible_for(std::process::id() as libc::pid_t) else { return };
        let mut sleep = Command::new("/bin/sleep");
        sleep.arg("1");
        let disclaimed = spawn(&sleep, true).unwrap();
        assert_eq!(responsible_for(disclaimed.pid), Some(disclaimed.pid), "macOS charges it to itself");
        disclaimed.wait_with_output().unwrap();
        let inherited = spawn(&sleep, false).unwrap();
        assert_eq!(responsible_for(inherited.pid), Some(ours), "without disclaiming, to whoever runs us");
        inherited.wait_with_output().unwrap();
    }

    #[test]
    fn output_is_like_commands() {
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "printf out; printf err >&2; printf %s \"$DISCLAIM_TEST\"; read x; exit 3"]).env("DISCLAIM_TEST", "-env");
        let out = output(&cmd).unwrap();
        assert_eq!(out.status.code(), Some(3));
        assert_eq!(out.stdout, b"out-env");
        assert_eq!(out.stderr, b"err");
        let mut removed = Command::new("/bin/sh");
        removed.args(["-c", "printf %s \"${HOME-unset}\""]).env_remove("HOME");
        assert_eq!(output(&removed).unwrap().stdout, b"unset");
        assert!(output(&Command::new("/nonexistent/hc")).is_err());
    }
}
