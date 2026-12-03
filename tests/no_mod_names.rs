//! QUOTERM: the app's own code names no mod that sits on top of it. A mod
//! reaches the app only through what any mod has (mod.json, documented
//! commands, shared state, layout slots), and the app asks nothing of a mod by
//! its name: not in Rust (src/, tests aside) and not in the app's own windows
//! (defaults/frame/). Comments may name them; code may not.

use std::path::{Path, PathBuf};

/// Mods and layouts that sit on top of the app.
const ON_TOP: &[&str] = &["win98"];

fn files(dir: &Path, ext: &str, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            files(&path, ext, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some(ext) {
            out.push(path);
        }
    }
}

/// The code of a file: line comments gone, and in Rust its test modules too.
fn code(path: &Path) -> String {
    let text = std::fs::read_to_string(path).unwrap();
    let rust = path.extension().and_then(|e| e.to_str()) == Some("rs");
    let mut out = String::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        if rust && line.trim() == "#[cfg(test)]" {
            // `#[cfg(test)] mod tests { .. }` or one test-only item: skip it whole.
            let mut depth = 0i32;
            let mut opened = false;
            while let Some(l) = lines.next() {
                depth += l.matches('{').count() as i32 - l.matches('}').count() as i32;
                opened |= l.contains('{');
                if (opened && depth <= 0) || (!opened && l.trim_end().ends_with(';')) {
                    break;
                }
            }
            continue;
        }
        out.push_str(line.split("//").next().unwrap_or(""));
        out.push('\n');
    }
    out
}

fn names_in(code: &str) -> Vec<&'static str> {
    ON_TOP
        .iter()
        .copied()
        .filter(|name| {
            code.match_indices(name).any(|(i, _)| {
                let before = code[..i].chars().next_back().is_none_or(|c| !(c.is_alphanumeric() || c == '_' || c == '-'));
                let after = code[i + name.len()..].chars().next().is_none_or(|c| !(c.is_alphanumeric() || c == '_' || c == '-'));
                before && after
            })
        })
        .collect()
}

#[test]
fn the_app_names_no_mod_on_top_of_it() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut sources = Vec::new();
    files(&root.join("src"), "rs", &mut sources);
    files(&root.join("defaults/frame"), "js", &mut sources);
    let mut found = Vec::new();
    for path in &sources {
        let rel = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
        // Whole files of tests.
        if rel.contains("tests") {
            continue;
        }
        let names = names_in(&code(path));
        if !names.is_empty() {
            found.push(format!("{rel}: {}", names.join(", ")));
        }
    }
    assert!(sources.len() > 50, "{}", sources.len());
    assert!(found.is_empty(), "the app's code names mods on top of it:\n{}", found.join("\n"));
}

#[test]
fn the_check_finds_a_name_in_code_and_not_in_a_comment() {
    assert_eq!(names_in("let x = \"win98\";"), ["win98"]);
    assert_eq!(names_in("mods/win98/x.svg"), ["win98"]);
    assert!(names_in("my-win98-copy win98x").is_empty());
    let dir = std::env::temp_dir().join(format!("no-mod-names-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("a.rs");
    std::fs::write(&file, "// win98 in a comment\nfn a() {}\n#[cfg(test)]\nmod tests {\n    fn b() { \"win98\"; }\n}\n").unwrap();
    assert!(names_in(&code(&file)).is_empty(), "{}", code(&file));
    std::fs::remove_dir_all(dir).unwrap();
}
