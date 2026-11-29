//! Where Quoterm keeps the person's files, and the one-time copy of Herdr's.
//!
//! Quoterm used to share Herdr's home (`~/.config/herdr-app`): next to a
//! Herdr.app, both rewrote each other's frame mods, layouts and control
//! socket. Its own home is `~/.config/quoterm`. The first start without one
//! copies the person's files from Herdr's home; Herdr's folder is only read,
//! so Herdr.app keeps working with it. A copy that fails leaves a home marked
//! as not copied yet: the window says why, and the next start tries again.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The home's folder name under the config root.
const NAME: &str = "quoterm";
/// Herdr's, which Quoterm used before it had its own.
const HERDR_NAME: &str = "herdr-app";

/// Entries at the top of Herdr's home that are not copied: the app writes
/// them again on every start (the frame's mods, the agent guide, the API
/// types), they belong to that one window (its socket), or they identify
/// Herdr's install (anonymous usage data). Anything else is the person's.
const NOT_COPIED: &[&str] = &["frame", "AGENTS.md", "herdr.d.ts", "gpui-kit.d.ts", "herdr-app.sock", "telemetry"];
/// The CLAUDE.md the app itself used to write (`mods::write_workspace`
/// removes it); any other CLAUDE.md is the person's and is copied.
const WRITTEN_CLAUDE_MD: &str = "@AGENTS.md\n";
/// In a home whose copy from Herdr failed: the error. The home is not ready
/// while it's there; the next start copies again and replaces the home.
const PENDING: &str = ".herdr-copy-pending";

/// Why the copy failed this start, for the window to show once.
static WARNING: Mutex<Option<String>> = Mutex::new(None);

fn env(key: &str) -> Option<PathBuf> {
    std::env::var_os(key).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// The config root: `$XDG_CONFIG_HOME`, else `~/.config`, on every OS.
fn config_root(get: &impl Fn(&str) -> Option<PathBuf>, home: &Path) -> PathBuf {
    get("XDG_CONFIG_HOME").unwrap_or_else(|| home.join(".config"))
}

/// The app's home: `$QUOTERM_HOME`, else `$HERDR_APP_HOME` (what tests and
/// scripts set), else `$XDG_CONFIG_HOME/quoterm`, else `~/.config/quoterm`.
fn resolve(get: impl Fn(&str) -> Option<PathBuf>, home: &Path) -> PathBuf {
    get("QUOTERM_HOME")
        .or_else(|| get("HERDR_APP_HOME"))
        .unwrap_or_else(|| config_root(&get, home).join(NAME))
}

pub fn app_dir() -> PathBuf {
    resolve(env, &crate::mods::home())
}

/// Herdr's home to copy from, when the home is the default one (a home picked
/// with `QUOTERM_HOME` or `HERDR_APP_HOME` starts as it is).
fn herdr_home(get: impl Fn(&str) -> Option<PathBuf>, home: &Path) -> Option<PathBuf> {
    if get("QUOTERM_HOME").is_some() || get("HERDR_APP_HOME").is_some() {
        return None;
    }
    Some(config_root(&get, home).join(HERDR_NAME))
}

/// On the window's start: copies the person's files from Herdr's home when
/// Quoterm has no home yet, or its last copy failed. A failure is logged and
/// kept for the window ([`take_warning`]); Herdr's home stays as it was.
pub fn migrate_on_first_start() {
    let Some(from) = herdr_home(env, &crate::mods::home()) else { return };
    let to = app_dir();
    if let Some(parent) = to.parent() {
        remove_stale_copies(parent, NAME);
    }
    match copy_home(&from, &to) {
        Ok(true) => tracing::info!("copied the files from {} to {}", from.display(), to.display()),
        Ok(false) => {}
        Err(e) => {
            tracing::warn!("cannot copy {} to {}: {e}", from.display(), to.display());
            eprintln!("herdr-app: cannot copy {} to {}: {e}", from.display(), to.display());
            *WARNING.lock().unwrap() = Some(format!(
                "Quoterm couldn't copy your Herdr settings from {}: {e}. It starts without them and tries again on the next start; until then, changes made in Quoterm are replaced by that copy.",
                from.display()
            ));
        }
    }
}

/// Why this start couldn't copy Herdr's files, once, for a toast.
pub fn take_warning() -> Option<String> {
    WARNING.lock().unwrap().take()
}

/// Copies `from` (Herdr's home) to `to`: when `to` doesn't exist, or its
/// last copy failed (it holds [`PENDING`]), and `from` is a folder. The copy
/// is made in a hidden folder beside `to` and renamed into place, so it never
/// leaves a half home. A failure leaves `to` marked as pending, with the
/// error, so the next start tries again. `from` is never written. True when
/// it copied.
fn copy_home(from: &Path, to: &Path) -> io::Result<bool> {
    let pending = to.join(PENDING);
    let retry = pending.is_file();
    if std::fs::symlink_metadata(to).is_ok() && !retry {
        return Ok(false);
    }
    if !from.is_dir() {
        // Herdr's home went away: nothing left to copy.
        if retry {
            std::fs::remove_file(&pending)?;
        }
        return Ok(false);
    }
    let parent = to.parent().ok_or_else(|| io::Error::other("the home has no parent folder"))?;
    std::fs::create_dir_all(parent)?;
    let name = to.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let staging = parent.join(format!(".{name}.copying-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&staging);
    let result = (|| {
        std::fs::create_dir(&staging).map_err(|e| at(&staging, e))?;
        for entry in std::fs::read_dir(from).map_err(|e| at(from, e))? {
            let entry = entry.map_err(|e| at(from, e))?;
            let file_name = entry.file_name();
            if NOT_COPIED.iter().any(|n| file_name == *n) {
                continue;
            }
            if file_name == "CLAUDE.md" && std::fs::read_to_string(entry.path()).is_ok_and(|s| s == WRITTEN_CLAUDE_MD) {
                continue;
            }
            copy_entry(&entry.path(), &staging.join(&file_name))?;
        }
        if retry {
            // The home this replaces was the app's own, started without the copy.
            let old = parent.join(format!(".{name}.replaced-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&old);
            std::fs::rename(to, &old).map_err(|e| at(to, e))?;
            if let Err(e) = std::fs::rename(&staging, to) {
                let _ = std::fs::rename(&old, to);
                return Err(at(to, e));
            }
            let _ = std::fs::remove_dir_all(&old);
            return Ok(true);
        }
        // Another Quoterm starting at the same time may have made the home first.
        if std::fs::symlink_metadata(to).is_ok() {
            return Ok(false);
        }
        std::fs::rename(&staging, to).map_err(|e| at(to, e))?;
        Ok(true)
    })();
    if !matches!(result, Ok(true)) {
        let _ = std::fs::remove_dir_all(&staging);
    }
    if let Err(e) = &result {
        // The app makes this home now; it isn't ready until a copy works.
        let _ = std::fs::create_dir_all(to);
        let _ = std::fs::write(&pending, format!("{e}\n"));
    }
    result
}

/// An error that names the file it is about.
fn at(path: &Path, e: io::Error) -> io::Error {
    io::Error::new(e.kind(), format!("{}: {e}", path.display()))
}

/// Folders a copy left beside the home when its process was killed
/// (`.quoterm.copying-<pid>`, `.quoterm.replaced-<pid>`): removed once that
/// process is gone.
fn remove_stale_copies(parent: &Path, name: &str) {
    let Ok(entries) = std::fs::read_dir(parent) else { return };
    let prefixes = [format!(".{name}.copying-"), format!(".{name}.replaced-")];
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(file_name) = file_name.to_str() else { continue };
        let Some(pid) = prefixes.iter().find_map(|p| file_name.strip_prefix(p.as_str())).and_then(|pid| pid.parse::<u32>().ok()) else { continue };
        if !alive(pid) && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(unix)]
fn alive(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else { return false };
    // Signal 0 only asks; EPERM means it exists but belongs to someone else.
    let found = unsafe { libc::kill(pid, 0) } == 0;
    found || io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        return false;
    }
    let mut code = 0u32;
    let running = unsafe { GetExitCodeProcess(handle, &mut code) } != 0 && code == STILL_ACTIVE as u32;
    unsafe { CloseHandle(handle) };
    running
}

/// Copies a file, folder or link. Links stay links on Unix, so a mods folder
/// linked to dotfiles stays linked; sockets, pipes and devices are left out.
fn copy_entry(from: &Path, to: &Path) -> io::Result<()> {
    let meta = std::fs::symlink_metadata(from).map_err(|e| at(from, e))?;
    let kind = meta.file_type();
    if kind.is_symlink() {
        return copy_link(from, to).map_err(|e| at(from, e));
    }
    if kind.is_dir() {
        std::fs::create_dir(to).map_err(|e| at(to, e))?;
        for entry in std::fs::read_dir(from).map_err(|e| at(from, e))? {
            let entry = entry.map_err(|e| at(from, e))?;
            copy_entry(&entry.path(), &to.join(entry.file_name()))?;
        }
        return Ok(());
    }
    if kind.is_file() {
        std::fs::copy(from, to).map_err(|e| at(from, e))?;
    }
    Ok(())
}

#[cfg(unix)]
fn copy_link(from: &Path, to: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(std::fs::read_link(from)?, to)
}

/// Windows: making a link needs a privilege most people don't have, so what
/// it points at is copied instead (a broken link is left out).
#[cfg(windows)]
fn copy_link(from: &Path, to: &Path) -> io::Result<()> {
    let Ok(meta) = std::fs::metadata(from) else { return Ok(()) };
    if meta.is_dir() {
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_entry(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn vars(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<PathBuf> {
        let map: BTreeMap<String, PathBuf> = pairs.iter().map(|(k, v)| (k.to_string(), PathBuf::from(v))).collect();
        move |k| map.get(k).cloned()
    }

    #[test]
    fn home_order_is_quoterm_then_herdr_app_then_xdg_then_dot_config() {
        let home = Path::new("/home/u");
        let all = [("QUOTERM_HOME", "/q"), ("HERDR_APP_HOME", "/h"), ("XDG_CONFIG_HOME", "/x")];
        assert_eq!(resolve(vars(&all), home), PathBuf::from("/q"));
        assert_eq!(resolve(vars(&all[1..]), home), PathBuf::from("/h"));
        assert_eq!(resolve(vars(&all[2..]), home), PathBuf::from("/x/quoterm"));
        assert_eq!(resolve(vars(&[]), home), PathBuf::from("/home/u/.config/quoterm"));
    }

    #[test]
    fn copies_from_herdr_only_for_the_default_home() {
        let home = Path::new("/home/u");
        assert_eq!(herdr_home(vars(&[]), home), Some(PathBuf::from("/home/u/.config/herdr-app")));
        assert_eq!(herdr_home(vars(&[("XDG_CONFIG_HOME", "/x")]), home), Some(PathBuf::from("/x/herdr-app")));
        assert_eq!(herdr_home(vars(&[("QUOTERM_HOME", "/q")]), home), None);
        assert_eq!(herdr_home(vars(&[("HERDR_APP_HOME", "/h")]), home), None);
    }

    fn scratch(test: &str) -> PathBuf {
        let root = crate::test_tmp().join(format!("herdr-app-home-{test}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    /// Every file under `dir` with its bytes (links as `-> target`).
    fn snapshot(dir: &Path) -> BTreeMap<String, String> {
        fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<String, String>) {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                let key = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
                let meta = std::fs::symlink_metadata(&path).unwrap();
                if meta.file_type().is_symlink() {
                    out.insert(key, format!("-> {}", std::fs::read_link(&path).unwrap().display()));
                } else if meta.is_dir() {
                    out.insert(format!("{key}/"), String::new());
                    walk(root, &path, out);
                } else if meta.is_file() {
                    out.insert(key, std::fs::read_to_string(&path).unwrap_or_else(|_| "<binary>".into()));
                } else {
                    out.insert(key, "<special>".into());
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(dir, dir, &mut out);
        out
    }

    fn herdr_home_with_files(root: &Path) -> PathBuf {
        let old = root.join("herdr-app");
        for (path, text) in [
            ("settings.json", r#"{"theme":"mine"}"#),
            ("keys.json", "{}"),
            ("shared.json", "{}"),
            ("view.json", "{}"),
            ("seen.json", "{}"),
            ("installed.json", "{}"),
            ("layouts/my-main.json", r#"{"mine":true}"#),
            ("mods/mine/main.js", "export default {}"),
            ("themes/dusk.json", "{}"),
            ("data/usage-limits/state.json", "{}"),
            ("frame/welcome/main.js", "frame"),
            ("AGENTS.md", "guide"),
            ("herdr.d.ts", "types"),
            ("gpui-kit.d.ts", "types"),
            ("telemetry/id", "herdr's id"),
            ("CLAUDE.md", "@AGENTS.md\n"),
        ] {
            let file = old.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        old
    }

    #[test]
    fn first_start_copies_the_persons_files_and_leaves_herdrs_home_alone() {
        let root = scratch("copy");
        let old = herdr_home_with_files(&root);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("../dotfiles/mod", old.join("mods/linked")).unwrap();
            std::os::unix::net::UnixListener::bind(old.join("herdr-app.sock")).unwrap();
        }
        let before = snapshot(&old);
        let new = root.join("quoterm");

        assert!(copy_home(&old, &new).unwrap());
        assert_eq!(snapshot(&old), before, "Herdr's home is only read");
        let copied = snapshot(&new);
        for path in [
            "settings.json", "keys.json", "shared.json", "view.json", "seen.json", "installed.json",
            "layouts/my-main.json", "mods/mine/main.js", "themes/dusk.json", "data/usage-limits/state.json",
        ] {
            assert_eq!(copied.get(path), before.get(path), "{path} is copied");
        }
        for path in ["frame/", "AGENTS.md", "CLAUDE.md", "herdr.d.ts", "gpui-kit.d.ts", "herdr-app.sock", "telemetry/"] {
            assert!(!copied.contains_key(path), "{path} is not copied");
        }
        #[cfg(unix)]
        assert_eq!(copied.get("mods/linked").map(String::as_str), Some("-> ../dotfiles/mod"), "links stay links");
        // Nothing is left beside the new home.
        let mut names: Vec<_> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name()).collect();
        names.sort();
        assert_eq!(names, ["herdr-app", "quoterm"]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_second_start_copies_nothing() {
        let root = scratch("again");
        let old = herdr_home_with_files(&root);
        let new = root.join("quoterm");
        assert!(copy_home(&old, &new).unwrap());
        std::fs::write(new.join("settings.json"), r#"{"theme":"changed in quoterm"}"#).unwrap();
        std::fs::write(old.join("layouts/later.json"), "{}").unwrap();

        assert!(!copy_home(&old, &new).unwrap());
        assert_eq!(std::fs::read_to_string(new.join("settings.json")).unwrap(), r#"{"theme":"changed in quoterm"}"#);
        assert!(!new.join("layouts/later.json").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn nothing_to_copy_without_herdrs_home() {
        let root = scratch("none");
        let new = root.join("quoterm");
        assert!(!copy_home(&root.join("herdr-app"), &new).unwrap());
        assert!(!new.exists(), "the app makes its home itself");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_persons_claude_md_is_copied() {
        let root = scratch("claude");
        let old = herdr_home_with_files(&root);
        std::fs::write(old.join("CLAUDE.md"), "my own notes\n").unwrap();
        let new = root.join("quoterm");
        assert!(copy_home(&old, &new).unwrap());
        assert_eq!(std::fs::read_to_string(new.join("CLAUDE.md")).unwrap(), "my own notes\n");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_copy_is_tried_again_on_the_next_start() {
        use std::os::unix::fs::PermissionsExt;
        let root = scratch("fail");
        let old = herdr_home_with_files(&root);
        // A file that can't be read stops the copy part way.
        let locked = old.join("mods/mine/secret.js");
        std::fs::write(&locked, "x").unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        if std::fs::read(&locked).is_ok() {
            // Root reads anything; nothing to test here.
            let _ = std::fs::remove_dir_all(&root);
            return;
        }
        let before = snapshot(&old);
        let new = root.join("quoterm");

        let error = copy_home(&old, &new).unwrap_err().to_string();
        assert!(error.contains("secret.js"), "the error names the file: {error}");
        // No half home: only the mark that the copy is still to do.
        assert_eq!(snapshot(&new).into_keys().collect::<Vec<_>>(), [PENDING]);
        let mut names: Vec<_> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name()).collect();
        names.sort();
        assert_eq!(names, ["herdr-app", "quoterm"], "the staging folder is gone");
        assert_eq!(snapshot(&old), before);

        // The app starts on that home and writes its own files there.
        std::fs::write(new.join("settings.json"), "{}").unwrap();
        // Still unreadable: tried again, still pending.
        assert!(copy_home(&old, &new).is_err());
        assert!(new.join(PENDING).is_file());

        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(copy_home(&old, &new).unwrap(), "the next start copies");
        let copied = snapshot(&new);
        assert_eq!(copied.get("settings.json"), before.get("settings.json"), "the copy replaces the provisional home");
        assert_eq!(copied.get("mods/mine/secret.js").map(String::as_str), Some("x"));
        assert!(!copied.contains_key(PENDING));
        assert!(!copy_home(&old, &new).unwrap(), "and only once");
        let mut names: Vec<_> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name()).collect();
        names.sort();
        assert_eq!(names, ["herdr-app", "quoterm"], "the replaced home is gone");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_pending_home_without_herdrs_is_left_ready() {
        let root = scratch("pending-gone");
        let new = root.join("quoterm");
        std::fs::create_dir_all(&new).unwrap();
        std::fs::write(new.join(PENDING), "earlier error").unwrap();
        std::fs::write(new.join("settings.json"), "{}").unwrap();
        assert!(!copy_home(&root.join("herdr-app"), &new).unwrap());
        assert!(!new.join(PENDING).exists());
        assert!(new.join("settings.json").is_file());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn copies_left_by_a_killed_start_are_removed() {
        let root = scratch("stale");
        // A process that has ended, so its id is free.
        let mut child = if cfg!(windows) {
            std::process::Command::new("cmd").args(["/C", "exit"]).spawn().unwrap()
        } else {
            std::process::Command::new("true").spawn().unwrap()
        };
        let dead = child.id();
        child.wait().unwrap();
        let live = std::process::id();
        for name in [
            format!(".quoterm.copying-{dead}"),
            format!(".quoterm.replaced-{dead}"),
            format!(".quoterm.copying-{live}"),
            ".quoterm.copying-abc".into(),
            ".other.copying-1".into(),
        ] {
            std::fs::create_dir_all(root.join(&name).join("layouts")).unwrap();
        }
        remove_stale_copies(&root, "quoterm");
        let mut names: Vec<String> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        let mut kept = vec![format!(".quoterm.copying-{live}"), ".quoterm.copying-abc".into(), ".other.copying-1".into()];
        kept.sort();
        assert_eq!(names, kept);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn an_existing_home_is_never_replaced() {
        let root = scratch("exists");
        let old = herdr_home_with_files(&root);
        let new = root.join("quoterm");
        std::fs::create_dir_all(&new).unwrap();
        assert!(!copy_home(&old, &new).unwrap());
        assert_eq!(std::fs::read_dir(&new).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&root);
    }
}
