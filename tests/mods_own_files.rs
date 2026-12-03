//! A shipped mod draws with its own files and the app's shared ones
//! (`icons/ui/`, `icons/<program>.svg`), never with another mod's: a mod can be
//! turned off, cloned or replaced, and what it ships goes with it. The app's
//! own screens (`defaults/frame/`) take no mod's files either.

use std::path::{Path, PathBuf};

fn files(dir: &Path, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).unwrap().flatten() {
        let p = e.path();
        if p.is_dir() {
            files(&p, out);
        } else if p.extension().is_some_and(|x| x == "js" || x == "mjs" || x == "json") {
            out.push(p);
        }
    }
}

/// The literal mod names in `mods/<name>/` paths of `text` (a `${…}` name is the mod's own constant).
fn named_mods(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find("mods/") {
        let before = rest[..at].chars().next_back();
        rest = &rest[at + 5..];
        if before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '-') {
            continue;
        }
        let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
        if !name.is_empty() && rest[name.len()..].starts_with('/') {
            out.push(name);
        }
    }
    out
}

#[test]
fn a_mod_draws_with_its_own_files_and_the_apps() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("defaults");
    let mut wrong = Vec::new();
    let mut seen = 0;
    for (dir, owner) in std::fs::read_dir(root.join("mods")).unwrap().flatten().map(|e| {
        let name = e.file_name().to_string_lossy().into_owned();
        (e.path(), Some(name))
    }).chain([(root.join("frame"), None)]) {
        if !dir.is_dir() {
            continue;
        }
        let mut list = Vec::new();
        files(&dir, &mut list);
        for f in list {
            let text = std::fs::read_to_string(&f).unwrap_or_default();
            for (n, line) in text.lines().enumerate() {
                for m in named_mods(line) {
                    seen += 1;
                    if owner.as_deref() != Some(m.as_str()) {
                        wrong.push(format!("{}:{}: mods/{m}/", f.strip_prefix(&root).unwrap().display(), n + 1));
                    }
                }
            }
        }
    }
    assert!(seen > 0, "no mods/<name>/ paths at all: the scan is broken");
    assert!(wrong.is_empty(), "another mod's files (use icons/ui/ or the mod's own copy):\n{}", wrong.join("\n"));
}

#[test]
fn the_scan_finds_mod_paths() {
    assert_eq!(named_mods(r#"svg("mods/pane/close.svg"), "icons/ui/x.svg", `mods/${MOD}/a.svg`, "../mods/x/y", "submods/y/z", "mods/end""#), ["pane", "x"]);
}
