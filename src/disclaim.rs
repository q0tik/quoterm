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
    /// Holds the child's stdout and stderr files; removed once read.
    dir: std::path::PathBuf,
}

fn cstring(s: &OsStr) -> io::Result<CString> {
    CString::new(s.as_bytes()).map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a NUL byte in a command"))
}

fn check(code: libc::c_int) -> io::Result<()> {
    if code == 0 { Ok(()) } else { Err(io::Error::from_raw_os_error(code)) }
}

/// A new folder only this user reads (mkdtemp: atomic, 0700) for the
/// child's output: opened in the child by the spawn's file actions, so this
/// process never holds a descriptor another thread's spawn could inherit
/// (macOS has no pipe2 to make one close-on-exec atomically).
fn output_dir() -> io::Result<std::path::PathBuf> {
    let template = std::env::temp_dir().join("quoterm-spawn-XXXXXX");
    let mut bytes = cstring(template.as_os_str())?.into_bytes_with_nul();
    if unsafe { libc::mkdtemp(bytes.as_mut_ptr().cast()) }.is_null() {
        return Err(io::Error::last_os_error());
    }
    bytes.pop();
    Ok(std::path::PathBuf::from(OsString::from(std::ffi::OsStr::from_bytes(&bytes))))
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

    let dir = output_dir()?;
    let out_path = cstring(dir.join("stdout").as_os_str())?;
    let err_path = cstring(dir.join("stderr").as_os_str())?;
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
            // Not O_EXCL: posix_spawnp runs these again for each PATH entry it tries.
            let create = libc::O_WRONLY | libc::O_CREAT | libc::O_TRUNC;
            check(libc::posix_spawn_file_actions_addopen(&mut actions, 0, dev_null.as_ptr(), libc::O_RDONLY, 0))?;
            check(libc::posix_spawn_file_actions_addopen(&mut actions, 1, out_path.as_ptr(), create, 0o600))?;
            check(libc::posix_spawn_file_actions_addopen(&mut actions, 2, err_path.as_ptr(), create, 0o600))?;
            // As Command does: no signal blocked, SIGPIPE back to its default
            // (Rust ignores it in this process); and no other descriptor inherited.
            let mut none: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut none);
            check(libc::posix_spawnattr_setsigmask(&mut attr, &none))?;
            let mut pipe: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut pipe);
            libc::sigaddset(&mut pipe, libc::SIGPIPE);
            check(libc::posix_spawnattr_setsigdefault(&mut attr, &pipe))?;
            let flags = libc::POSIX_SPAWN_SETSIGMASK | libc::POSIX_SPAWN_SETSIGDEF;
            check(libc::posix_spawnattr_setflags(&mut attr, flags as libc::c_short | POSIX_SPAWN_CLOEXEC_DEFAULT))?;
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
        match result {
            Ok(pid) => Ok(Child { pid, dir }),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&dir);
                Err(e)
            }
        }
    }
}

impl Child {
    /// Waits for the child (not for anything it left running), then reads
    /// what it wrote.
    pub(crate) fn wait_with_output(self) -> io::Result<Output> {
        let Child { pid, dir } = self;
        let mut status = 0;
        let waited = loop {
            if unsafe { libc::waitpid(pid, &mut status, 0) } == pid {
                break Ok(());
            }
            let e = io::Error::last_os_error();
            if e.kind() != io::ErrorKind::Interrupted {
                break Err(e);
            }
        };
        let read = |name: &str| {
            let mut buf = Vec::new();
            let _ = std::fs::File::open(dir.join(name)).and_then(|mut f| f.read_to_end(&mut buf));
            buf
        };
        let (stdout, stderr) = (read("stdout"), read("stderr"));
        let _ = std::fs::remove_dir_all(&dir);
        waited?;
        Ok(Output { status: std::process::ExitStatus::from_raw(status), stdout, stderr })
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

    /// posix_spawnp tries each PATH entry, the file actions again each time.
    #[test]
    fn a_program_found_on_path_runs() {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "echo hi"]).env("PATH", "/nonexistent:/usr/sbin:/bin");
        assert_eq!(output(&cmd).unwrap().stdout, b"hi\n");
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

    /// What the child gets besides its arguments: nothing of ours. Not a
    /// descriptor (even one without close-on-exec), not a blocked signal, not
    /// Rust's ignored SIGPIPE; and the output is back when the child exits,
    /// whatever it left running.
    #[test]
    fn the_child_starts_clean() {
        // F_DUPFD: a high copy without close-on-exec, unlike ls's own (3, 4).
        let leaked = unsafe { libc::fcntl(0, libc::F_DUPFD, 50) };
        assert!(leaked >= 50);
        let blocked = unsafe {
            let mut set: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut set);
            libc::sigaddset(&mut set, libc::SIGUSR1);
            let mut old: libc::sigset_t = std::mem::zeroed();
            libc::pthread_sigmask(libc::SIG_BLOCK, &set, &mut old);
            libc::signal(libc::SIGPIPE, libc::SIG_IGN);
            old
        };
        let mut cmd = Command::new("/bin/sh");
        // yes: killed by SIGPIPE at its default, "Broken pipe" when it's ignored.
        cmd.args(["-c", "ls /dev/fd | tr '\\n' ' '; echo; ps -o sigmask= -p $$; yes | head -c 1 >/dev/null"]);
        let out = output(&cmd);
        let mut slow = Command::new("/bin/sh");
        slow.args(["-c", "sleep 5 & echo left"]);
        let started = std::time::Instant::now();
        let slow = output(&slow);
        let took = started.elapsed();
        unsafe {
            libc::pthread_sigmask(libc::SIG_SETMASK, &blocked, std::ptr::null_mut());
            libc::close(leaked);
        }
        let out = out.unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stderr), "", "SIGPIPE is back to its default");
        let out = String::from_utf8(out.stdout).unwrap();
        let mut lines = out.lines();
        let fds: Vec<i32> = lines.next().unwrap().split_whitespace().map(|fd| fd.parse().unwrap()).collect();
        assert!(!fds.contains(&leaked), "inherited our descriptor {leaked}: {fds:?}");
        assert!(fds.iter().all(|&fd| fd <= 4), "only stdin, out, err and ls's own: {fds:?}");
        let blocked = u64::from_str_radix(lines.next().unwrap().trim(), 16).unwrap();
        assert_eq!(blocked & (1 << (libc::SIGUSR1 - 1)), 0, "no signal stays blocked");
        assert_eq!(slow.unwrap().stdout, b"left\n");
        assert!(took < std::time::Duration::from_secs(3), "waited {took:?} for what the child left running");
    }
}
