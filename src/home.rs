//! Where Quoterm keeps the person's files, and the one-time copy of Herdr's.
//!
//! Quoterm used to share Herdr's home (`~/.config/herdr-app`): next to a
//! Herdr.app, both rewrote each other's frame mods, layouts and control
//! socket. Its own home is `~/.config/quoterm`. The first start without one
//! copies the person's files from Herdr's home; Herdr's folder is only read,
//! so Herdr.app keeps working with it.

use std::io;
use std::path::{Path, PathBuf};

/// The home's folder name under the config root.
const NAME: &str = "quoterm";
/// Herdr's, which Quoterm used before it had its own.
const HERDR_NAME: &str = "herdr-app";

/// Entries at the top of Herdr's home that are not copied: the app writes
/// them again on every start (the frame's mods, the agent guide, the API
/// types), they belong to that one window (its socket), or they identify
/// Herdr's install (anonymous usage data). Anything else is the person's.
const NOT_COPIED: &[&str] = &["frame", "AGENTS.md", "CLAUDE.md", "herdr.d.ts", "gpui-kit.d.ts", "herdr-app.sock", "telemetry"];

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

/// On the window's first start: copies the person's files from Herdr's home
/// when Quoterm has no home yet. Errors are logged; the window then starts
/// with a new home and Herdr's stays as it was.
pub fn migrate_on_first_start() {
    let Some(from) = herdr_home(env, &crate::mods::home()) else { return };
    let to = app_dir();
    match copy_home(&from, &to) {
        Ok(true) => tracing::info!("copied the files from {} to {}", from.display(), to.display()),
        Ok(false) => {}
        Err(e) => {
            tracing::warn!("cannot copy {} to {}: {e}", from.display(), to.display());
            eprintln!("herdr-app: cannot copy {} to {}: {e}", from.display(), to.display());
        }
    }
}

/// Copies `from` (Herdr's home) to `to` once: only when `to` doesn't exist
/// and `from` is a folder. The copy is made in a hidden folder beside `to`
/// and renamed into place, so a failed copy leaves no half home. `from` is
/// never written. True when it copied.
fn copy_home(from: &Path, to: &Path) -> io::Result<bool> {
    if std::fs::symlink_metadata(to).is_ok() || !from.is_dir() {
        return Ok(false);
    }
    let parent = to.parent().ok_or_else(|| io::Error::other("the home has no parent folder"))?;
    std::fs::create_dir_all(parent)?;
    let name = to.file_name().unwrap_or_default().to_string_lossy();
    let staging = parent.join(format!(".{name}.copying-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&staging);
    let result = (|| {
        std::fs::create_dir(&staging)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            let file_name = entry.file_name();
            if NOT_COPIED.iter().any(|n| file_name == *n) {
                continue;
            }
            copy_entry(&entry.path(), &staging.join(&file_name))?;
        }
        // Another Quoterm starting at the same time may have made the home first.
        if std::fs::symlink_metadata(to).is_ok() {
            return Ok(false);
        }
        std::fs::rename(&staging, to)?;
        Ok(true)
    })();
    if !matches!(result, Ok(true)) {
        let _ = std::fs::remove_dir_all(&staging);
    }
    result
}

/// Copies a file, folder or link. Links stay links on Unix, so a mods folder
/// linked to dotfiles stays linked; sockets, pipes and devices are left out.
fn copy_entry(from: &Path, to: &Path) -> io::Result<()> {
    let meta = std::fs::symlink_metadata(from)?;
    let kind = meta.file_type();
    if kind.is_symlink() {
        return copy_link(from, to);
    }
    if kind.is_dir() {
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_entry(&entry.path(), &to.join(entry.file_name()))?;
        }
        return Ok(());
    }
    if kind.is_file() {
        std::fs::copy(from, to)?;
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
        for path in ["frame/", "AGENTS.md", "herdr.d.ts", "gpui-kit.d.ts", "herdr-app.sock", "telemetry/"] {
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

    #[cfg(unix)]
    #[test]
    fn a_failed_copy_leaves_no_half_home() {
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

        assert!(copy_home(&old, &new).is_err());
        assert!(!new.exists(), "no half home");
        let mut names: Vec<_> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().file_name()).collect();
        names.sort();
        assert_eq!(names, ["herdr-app"], "the staging folder is gone");
        assert_eq!(snapshot(&old), before);
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o644)).unwrap();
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
