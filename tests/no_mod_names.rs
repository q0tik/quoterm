//! QUOTERM: the app's own code names no mod that sits on top of it. A mod
//! reaches the app only through what any mod has (mod.json, documented
//! commands, shared state, layout slots), and the app asks nothing of a mod by
//! its name: not in Rust (src/, tests aside) and not in the app's own windows
//! (defaults/frame/: .js, .mjs, .json). Comments may name them, and so may code
//! where the word means something else (a JS `items` list, the `pane.*`
//! commands): what counts is a name in a string, which is how code reaches a
//! mod. A name glued with `-`, `.` or `/` counts (`bots-panel`, `bots.card-x`,
//! `mods/office/x.svg`); one inside a longer word doesn't (`win98x`).
//! Strings built by joining pieces aren't caught: that is left to review.

use std::path::{Path, PathBuf};

/// Mods and layouts that sit on top of the app. The app's own dialogs and
/// panels it ships as itself (`prompt`, `confirm`, `help`, `toast`, `menu`,
/// `picker`, `peek`, `machine-add`, the welcome's Files and Changes, the
/// `pane.*`/`tab.*`/`space.*` commands) aren't here: they are the app.
const ON_TOP: &[&str] = &[
    "win98", "office", "bots", "limits", "mail", "items", "workspace-chrome", "workspace-status", "terminals-pane",
    "terminals-bar", "new-menu", "worktree",
];

/// Strings that use a word of ON_TOP without reaching that mod: text for
/// people (a mod's subject as a plain word) or a name of the app's own (an
/// element id). Each is (file, a piece of the string, why). The check skips a
/// string in that file containing the piece, and fails when the piece is no
/// longer there, so the list can't go stale. Code that reaches a mod never
/// belongs here; rewrite it instead.
const NOT_A_MOD: &[(&str, &str, &str)] = &[
    (
        "defaults/frame/settings/agents.js",
        "and bots set to Settings with their routines",
        "text for people: Settings → Agents says which agents its permission mode reaches; \"bots\" is the word for them, and src/launch.rs applies the mode to whatever starts them",
    ),
    ("defaults/frame/settings/release-notes.js", "release-items-", "an element id of the release notes: their list of items, not the items mod"),
    ("defaults/frame/whatsnew/release-notes.js", "release-items-", "an element id of the release notes: their list of items, not the items mod"),
];

fn files(dir: &Path, exts: &[&str], out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            files(&path, exts, out);
        } else if path.extension().and_then(|e| e.to_str()).is_some_and(|e| exts.contains(&e)) {
            out.push(path);
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Lang {
    Rust,
    Js,
    Json,
}

impl Lang {
    fn of(path: &Path) -> Lang {
        match path.extension().and_then(|e| e.to_str()) {
            Some("rs") => Lang::Rust,
            Some("json") => Lang::Json,
            _ => Lang::Js,
        }
    }
}

/// One string literal: where it starts in the text, and what it says.
struct Literal {
    at: usize,
    text: String,
}

/// Reads `text` once: its string literals, and the code around them with
/// comments gone and each literal's inside blanked (its quotes kept), so that
/// braces and `//` inside a string count for nothing. Strings: `"…"`; in Rust
/// raw `r"…"`/`r#"…"#` and byte strings (a `'x'` char literal is blanked, a
/// lifetime kept); in JS also `'…'` and `` `…` ``. A JS regex literal isn't
/// told apart from a division: a quote inside one may start a string.
fn scan(text: &str, lang: Lang) -> (Vec<(usize, char)>, Vec<Literal>) {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let at = |i: usize| chars.get(i).map(|&(_, c)| c);
    let mut code: Vec<(usize, char)> = Vec::new();
    let mut literals = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let (pos, c) = chars[i];
        let comments = lang != Lang::Json;
        if comments && c == '/' && at(i + 1) == Some('/') {
            while i < chars.len() && chars[i].1 != '\n' {
                i += 1;
            }
            continue;
        }
        if comments && c == '/' && at(i + 1) == Some('*') {
            i += 2;
            while i < chars.len() && !(chars[i].1 == '*' && at(i + 1) == Some('/')) {
                i += 1;
            }
            i += 2;
            code.push((pos, ' '));
            continue;
        }
        // Rust raw strings: r"…", r#"…"#, br#"…"#; no escapes inside.
        if lang == Lang::Rust && (c == 'r' || (c == 'b' && at(i + 1) == Some('r'))) && !prev_is_ident(&chars, i) {
            let mut j = i + if c == 'b' { 2 } else { 1 };
            let mut hashes = 0;
            while at(j) == Some('#') {
                hashes += 1;
                j += 1;
            }
            if at(j) == Some('"') {
                let start = j + 1;
                let mut k = start;
                let mut found = None;
                while k < chars.len() {
                    if chars[k].1 == '"' && (0..hashes).all(|h| at(k + 1 + h) == Some('#')) {
                        found = Some(k);
                        break;
                    }
                    k += 1;
                }
                let end = found.unwrap_or(chars.len());
                literals.push(Literal { at: pos, text: chars[start..end].iter().map(|&(_, c)| c).collect() });
                code.push((pos, '"'));
                code.push((pos, '"'));
                i = (end + 1 + hashes).min(chars.len());
                continue;
            }
        }
        if lang == Lang::Rust && c == '\'' {
            // A char literal ('x', '\n', '\u{7b}'), else a lifetime.
            let close = if at(i + 1) == Some('\\') { (i + 3..(i + 12).min(chars.len())).find(|&k| chars[k].1 == '\'') } else { (at(i + 2) == Some('\'')).then_some(i + 2) };
            if let Some(k) = close {
                code.push((pos, '\''));
                code.push((pos, '\''));
                i = k + 1;
                continue;
            }
            code.push((pos, c));
            i += 1;
            continue;
        }
        let quote = c == '"' || (lang == Lang::Js && (c == '\'' || c == '`'));
        if quote {
            let mut k = i + 1;
            let mut inside = String::new();
            while k < chars.len() {
                let ch = chars[k].1;
                if ch == '\\' {
                    k += 2;
                    continue;
                }
                if ch == c || (ch == '\n' && c != '`' && lang != Lang::Rust) {
                    break;
                }
                inside.push(ch);
                k += 1;
            }
            literals.push(Literal { at: pos, text: inside });
            code.push((pos, c));
            code.push((pos, c));
            i = k + 1;
            continue;
        }
        code.push((pos, c));
        i += 1;
    }
    (code, literals)
}

fn prev_is_ident(chars: &[(usize, char)], i: usize) -> bool {
    i > 0 && (chars[i - 1].1.is_alphanumeric() || chars[i - 1].1 == '_')
}

/// The string literals of a file that count: in Rust, none from a
/// `#[cfg(test)]` item (a `mod tests { .. }` or one test-only item), found by
/// braces in the code with strings blanked.
fn literals(text: &str, lang: Lang) -> Vec<String> {
    let (code, all) = scan(text, lang);
    if lang != Lang::Rust {
        return all.into_iter().map(|l| l.text).collect();
    }
    // Byte ranges of test-only items, found in the code (outside strings and comments).
    let flat: String = code.iter().map(|&(_, c)| c).collect();
    let index: Vec<usize> = flat.char_indices().map(|(i, _)| i).collect();
    let mut skip: Vec<(usize, usize)> = Vec::new();
    let mut from = 0;
    while let Some(found) = flat[from..].find("#[cfg(test)]") {
        let start_byte = from + found;
        let first = index.binary_search(&start_byte).unwrap();
        let mut depth = 0i32;
        let mut opened = false;
        let mut last = code.len() - 1;
        for (k, &(_, ch)) in code.iter().enumerate().skip(first + "#[cfg(test)]".len()) {
            match ch {
                '{' => {
                    depth += 1;
                    opened = true;
                }
                '}' => depth -= 1,
                ';' if !opened => {
                    last = k;
                    break;
                }
                _ => {}
            }
            if opened && depth == 0 {
                last = k;
                break;
            }
        }
        skip.push((code[first].0, code[last].0 + 1));
        from = index.get(last + 1).copied().unwrap_or(flat.len());
    }
    all.into_iter().filter(|l| !skip.iter().any(|&(a, b)| l.at >= a && l.at < b)).map(|l| l.text).collect()
}

fn names_in(text: &str) -> Vec<&'static str> {
    ON_TOP
        .iter()
        .copied()
        .filter(|name| {
            text.match_indices(name).any(|(i, _)| {
                let word = |c: char| c.is_alphanumeric() || c == '_';
                let before = text[..i].chars().next_back().is_none_or(|c| !word(c));
                let after = text[i + name.len()..].chars().next().is_none_or(|c| !word(c));
                before && after
            })
        })
        .collect()
}

/// The ON_TOP names in a file's strings, but for those NOT_A_MOD allows in
/// it; and the NOT_A_MOD pieces of this file that were found.
fn named(rel: &str, text: &str, lang: Lang) -> (Vec<&'static str>, Vec<&'static str>) {
    let allowed: Vec<&str> = NOT_A_MOD.iter().filter(|(f, _, _)| *f == rel).map(|(_, piece, _)| *piece).collect();
    let mut used = Vec::new();
    let mut names = Vec::new();
    for s in literals(text, lang) {
        if let Some(piece) = allowed.iter().find(|p| s.contains(**p)) {
            used.push(*piece);
            continue;
        }
        for n in names_in(&s) {
            if !names.contains(&n) {
                names.push(n);
            }
        }
    }
    (names, used)
}

#[test]
fn the_app_names_no_mod_on_top_of_it() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut sources = Vec::new();
    files(&root.join("src"), &["rs"], &mut sources);
    files(&root.join("defaults/frame"), &["js", "mjs", "json"], &mut sources);
    let mut found = Vec::new();
    let mut used = Vec::new();
    for path in &sources {
        let rel = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
        // Whole files of tests.
        if rel.contains("tests") {
            continue;
        }
        let (names, pieces) = named(&rel, &std::fs::read_to_string(path).unwrap(), Lang::of(path));
        used.extend(pieces.into_iter().map(|p| (rel.clone(), p)));
        if !names.is_empty() {
            found.push(format!("{rel}: {}", names.join(", ")));
        }
    }
    assert!(sources.len() > 50, "{}", sources.len());
    assert!(found.is_empty(), "the app's code names mods on top of it:\n{}", found.join("\n"));
    for (file, piece, _) in NOT_A_MOD {
        assert!(used.iter().any(|(f, p)| f == file && p == piece), "NOT_A_MOD lists {piece:?} in {file}, which no string there says any more: remove it");
    }
}

fn names(text: &str, lang: Lang) -> Vec<&'static str> {
    named("x", text, lang).0
}

#[test]
fn the_check_finds_a_name_in_code_and_not_in_a_comment() {
    assert_eq!(names("let x = \"win98\"; let items = 1;", Lang::Rust), ["win98"]);
    assert_eq!(names("run('bots.card-x'); note.items.map(); `mods/${m}/office.svg`", Lang::Js), ["bots", "office"]);
    assert!(names("a.mail(); \"pane.zoom\"", Lang::Js).is_empty());
    assert_eq!(names_in("mods/win98/x.svg"), ["win98"]);
    assert!(names_in("win98x xwin98 win98_2").is_empty());
    // Glued with a dash: still the name.
    assert_eq!(names_in("bots-panel"), ["bots"]);
    assert_eq!(names_in("office-panel"), ["office"]);
    assert_eq!(names_in("usage-limits"), ["limits"]);
    // A URL's `//` in a string doesn't hide the rest of the line.
    assert_eq!(names("let u = \"https://x.dev\"; let m = \"office\";", Lang::Rust), ["office"]);
    assert_eq!(names("const u = 'https://x.dev', m = 'bots'; // win98", Lang::Js), ["bots"]);
    // Block comments may name mods.
    assert!(names("/* \"win98\" */ let a = 1;", Lang::Rust).is_empty());
    // Raw strings, with quotes inside.
    assert_eq!(names("let j = r#\"{\"mod\":\"office\"}\"#;", Lang::Rust), ["office"]);
    // JSON: every string counts.
    assert_eq!(names("{ \"settings\": { \"title\": \"x\" }, \"after\": \"mail\" }", Lang::Json), ["mail"]);
}

#[test]
fn a_test_only_item_is_skipped_by_its_braces_not_by_those_in_its_strings() {
    let rust = "// win98 in a comment\nfn a() {}\n#[cfg(test)]\nmod tests {\n    fn b() { \"win98\"; let c = '{'; let s = \"{{\"; }\n}\nfn after() { \"bots\"; }\n";
    assert_eq!(names(rust, Lang::Rust), ["bots"], "the item ends at its own brace; the rest of the file counts");
    let one = "#[cfg(test)]\nconst T: &str = \"win98 {\";\nfn x() { \"mail\"; }\n";
    assert_eq!(names(one, Lang::Rust), ["mail"], "a test-only item without a body ends at its `;`");
    assert!(names("#[cfg(test)]\nmod tests {\n  fn b() { \"win98\"; }\n}\n", Lang::Rust).is_empty());
}

#[test]
fn a_listed_string_is_allowed_only_in_its_file() {
    let (file, piece, why) = NOT_A_MOD[0];
    assert!(!why.is_empty());
    let text = format!("const a = \"{piece}\";\nconst b = \"bots\";\n");
    assert_eq!(named(file, &text, Lang::Js).0, ["bots"], "only the listed string is skipped");
    assert_eq!(named(file, &text, Lang::Js).1, [piece]);
    assert_eq!(named("defaults/frame/other.js", &format!("const a = \"{piece}\";"), Lang::Js).0, ["bots"], "only in its file");
}
