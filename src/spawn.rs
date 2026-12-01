//! Starting programs. The app has no console on Windows, so each console
//! program it starts (git, qc, curl) would open a window of its own.

use std::ffi::OsStr;
use std::process::Command;

pub fn command(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Shells can open /dev/tty even with stdin redirected. Keep captured
/// commands from stopping the app's process group when it is a background job.
pub fn detached_command(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = command(program);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: setsid is async-signal-safe and runs only in the new child.
        unsafe {
            cmd.pre_exec(|| {
                if libc::setsid() == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
    }
    cmd
}

/// `cmd.output()` with stdin from /dev/null. On macOS the program is its own
/// responsible process (src/disclaim.rs): the core updating itself must not
/// need Quoterm to have the App Management permission.
pub fn own_output(cmd: &mut Command) -> std::io::Result<std::process::Output> {
    #[cfg(target_os = "macos")]
    {
        crate::disclaim::output(cmd)
    }
    #[cfg(not(target_os = "macos"))]
    {
        cmd.stdin(std::process::Stdio::null()).output()
    }
}
