//! Embeds the default mods (defaults/mods/**), the program icons
//! (defaults/icons/*), the frame's mods (defaults/frame/**), the qc skill kit
//! (defaults/qc-skill/**), the layouts (defaults/layouts/*) and the themes
//! (defaults/themes/*) so Quoterm can install them.
//!
//! Worktrees may share one target dir, and with it this script and its output.
//! So nothing here names this checkout: paths are relative to the package and
//! the generated code includes files through the compiling crate's
//! `CARGO_MANIFEST_DIR`.

use std::path::Path;

/// Editor helpers the mod runtime writes beside a mod's scripts when it loads one.
fn generated(p: &Path) -> bool {
    matches!(p.file_name().and_then(|n| n.to_str()), Some("gpui-kit.d.ts" | "jsconfig.json"))
}

fn walk(dir: &Path, base: &Path, root: &Path, out: &mut Vec<String>) {
    let mut entries: Vec<_> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            walk(&p, base, root, out);
        } else if generated(&p) {
            // Left by a local `herdr-app check` or dev run: never shipped.
            continue;
        } else {
            let path = p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
            println!("cargo:rerun-if-changed={path}");
            let rel = p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            out.push(format!("    ({rel:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{path}\"))),"));
        }
    }
}

fn embed(base: &Path, folder: &str, name: &str, file: &str) {
    println!("cargo:rerun-if-changed={folder}");
    let mut lines = Vec::new();
    let root = base.join(folder);
    walk(&root, base, &root, &mut lines);
    let code = format!("pub const {name}: &[(&str, &[u8])] = &[\n{}\n];\n", lines.join("\n"));
    std::fs::write(Path::new(&std::env::var("OUT_DIR").unwrap()).join(file), code).unwrap();
}

/// Text files directly in `folder` ending in `.{ext}`, as `(name, include_str!(..))`
/// sorted by name with `first` ahead: `name` is the file's stem, or with `whole`
/// its full file name. The app names none of them itself.
fn texts(base: &Path, folder: &str, ext: &str, whole: bool, first: Option<&str>) -> Vec<(String, String)> {
    println!("cargo:rerun-if-changed={folder}");
    let mut files: Vec<_> = std::fs::read_dir(base.join(folder)).unwrap().flatten().map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().and_then(|e| e.to_str()) == Some(ext)).collect();
    files.sort();
    let mut out: Vec<(String, String)> = files.iter().map(|p| {
        let name = if whole { p.file_name() } else { p.file_stem() }.unwrap().to_string_lossy().into_owned();
        let path = p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
        println!("cargo:rerun-if-changed={path}");
        (name.clone(), format!("    ({name:?}, include_str!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{path}\"))),"))
    }).collect();
    if let Some(first) = first {
        let i = out.iter().position(|(n, _)| n == first).unwrap_or_else(|| panic!("no {first}.{ext} in {folder}"));
        let f = out.remove(i);
        out.insert(0, f);
    }
    out
}

fn write(file: &str, code: String) {
    std::fs::write(Path::new(&std::env::var("OUT_DIR").unwrap()).join(file), code).unwrap();
}

fn list(name: &str, items: &[(String, String)]) -> String {
    format!("pub const {name}: &[(&str, &str)] = &[\n{}\n];\n", items.iter().map(|(_, l)| l.as_str()).collect::<Vec<_>>().join("\n"))
}

fn main() {
    let base = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    // The shipped layouts and themes: the app ships whatever the folders hold.
    let layouts = texts(&base, "defaults/layouts", "json", false, Some("main"));
    let previews = texts(&base, "defaults/layouts", "svg", true, None);
    write("shipped_layouts.rs", format!("{}{}", list("LAYOUTS", &layouts), list("LAYOUT_PREVIEWS", &previews)));
    let themes = texts(&base, "defaults/themes", "json", false, None);
    let names = themes.iter().map(|(n, _)| format!("{n:?}")).collect::<Vec<_>>().join(", ");
    write("shipped_themes.rs", format!("{}pub const SHIPPED_THEMES: &[&str] = &[{names}];\n", list("THEMES", &themes)));
    write("previous_themes.rs", list("PREVIOUS_THEMES", &texts(&base, "src/themes/previous", "json", false, None)));
    embed(&base, "defaults/mods", "DEFAULT_MODS", "default_mods.rs");
    embed(&base, "defaults/icons", "DEFAULT_ICONS", "default_icons.rs");
    embed(&base, "defaults/frame", "FRAME_MODS", "frame_mods.rs");
    embed(&base, "defaults/qc-skill", "QC_SKILL", "qc_skill.rs");

    // Windows takes the window, taskbar and Start menu icon from the program file.
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=assets/icons/herdr-app.ico");
        // Explorer, Task Manager and the taskbar show these, not the file name.
        winresource::WindowsResource::new()
            .set_icon("assets/icons/herdr-app.ico")
            .set("ProductName", "Quoterm")
            .set("FileDescription", "Quoterm")
            .compile()
            .expect("cannot embed the icon");
    }
}
