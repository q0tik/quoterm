//! The qc skill: what tells an agent Quoterm starts that `qc` is there (start,
//! message, wait for and read other agents) and where its manual is. Only
//! agents Quoterm or its core starts get it, never through the person's own
//! agent config: each agent's `skill` in programs.json says what to add to its
//! command (launch.rs), with `{skill}` for the kit folder this module writes
//! (`<app home>/qc-skill`, from `defaults/qc-skill`):
//!
//! - Claude Code: `CLAUDE_CODE_PLUGIN_DIRS` names a plugin whose skill inlines
//!   `qc --skill` when the agent loads it. Every terminal the app starts here
//!   has it too, so a `claude` typed in its shell gets it as well.
//! - Codex: `-c developer_instructions=...`, a pointer to `qc --skill` (Codex
//!   takes no skill folder for one session).
//! - Antigravity: `--add-dir` of a folder whose `.agents/skills/qc` it loads.
//!
//! The text of the manual is never copied: the skills read it from the
//! installed `qc --skill`, so a core update updates them. An agent whose
//! `skill_needs` names a flag gets its skill only once its `--help` showed that
//! flag (asked in the background, through the shell agents start in): an older
//! CLI starts as it did before.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

include!(concat!(env!("OUT_DIR"), "/qc_skill.rs"));

/// Where a `skill` recipe names the kit folder.
pub const PLACEHOLDER: &str = "{skill}";

/// The kit folder: `<app home>/qc-skill`.
pub fn dir() -> PathBuf {
    crate::mods::app_dir().join("qc-skill")
}

/// Writes the shipped kit into the app home (each file only when it differs, so
/// an agent reading it meanwhile never finds it missing). Nobody edits it.
pub fn install() -> std::io::Result<()> {
    write_kit(&dir(), QC_SKILL)
}

fn write_kit(dir: &Path, files: &[(&str, &[u8])]) -> std::io::Result<()> {
    for (path, bytes) in files {
        let file = dir.join(path);
        if std::fs::read(&file).ok().as_deref() == Some(*bytes) {
            continue;
        }
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent)?;
        }
        crate::persist::write_atomic(&file, bytes)?;
    }
    Ok(())
}

/// What launch.rs needs to add skills: the kit folder and the agents (programs.json
/// keys) whose CLI showed the flag their `skill_needs` names.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Kit {
    pub dir: String,
    pub ready: BTreeSet<String>,
}

/// The kit as it is now; None before it is written (then nobody gets a skill).
pub fn current() -> Option<Kit> {
    let dir = dir();
    dir.is_dir().then(|| Kit {
        dir: dir.to_string_lossy().into_owned(),
        ready: PROBED.lock().unwrap().iter().filter(|(_, ok)| **ok).map(|(k, _)| k.clone()).collect(),
    })
}

/// One agent to ask: its programs.json key, its command and the flag its skill needs.
#[derive(Clone, Debug, PartialEq)]
pub struct Probe {
    pub key: String,
    pub command: String,
    pub needs: String,
}

static PROBED: Mutex<BTreeMap<String, bool>> = Mutex::new(BTreeMap::new());
/// Counts finished probe rounds: the window rewrites the core's launch.json after one.
static ROUND: AtomicU64 = AtomicU64::new(0);

pub fn round() -> u64 {
    ROUND.load(Ordering::Relaxed)
}

/// Asks each agent's CLI (in the background) whether it has the flag its skill
/// needs. Until the answer, and when the CLI is missing or older, it gets no skill.
pub fn probe(list: Vec<Probe>) {
    // Tests never run the person's agents.
    if list.is_empty() || cfg!(windows) || cfg!(test) {
        return;
    }
    std::thread::spawn(move || {
        let shell = crate::window::shell();
        let found: Vec<(String, bool)> = list.iter().map(|p| (p.key.clone(), has_flag(&shell, &p.command, &p.needs))).collect();
        PROBED.lock().unwrap().extend(found);
        ROUND.fetch_add(1, Ordering::Relaxed);
    });
}

/// Whether `command --help`, run by `shell` as agents start (login and
/// interactive on macOS, so it finds what the person's terminal finds), names `flag`.
fn has_flag(shell: &str, command: &str, flag: &str) -> bool {
    let mode = if cfg!(target_os = "macos") { "-lic" } else { "-ic" };
    let quoted = format!("'{}'", command.replace('\'', "'\\''"));
    let line = format!("{quoted} --help 2>&1");
    let limit = std::time::Duration::from_secs(30);
    let ran = crate::mods::run_blocking(shell, &[mode.into(), line.clone()], None, limit)
        // A shell that can't run it (nushell): sh, with the app's PATH.
        .or_else(|_| crate::mods::run_blocking("/bin/sh", &["-c".into(), line], None, limit));
    ran.is_ok_and(|(_, out, err)| names(&out, flag) || names(&err, flag))
}

/// Whether help text names `flag` as an option (not inside a longer one).
fn names(help: &str, flag: &str) -> bool {
    help.match_indices(flag).any(|(i, _)| {
        let before = help[..i].chars().next_back();
        let after = help[i + flag.len()..].chars().next();
        before.is_none_or(|c| !(c.is_alphanumeric() || c == '-' || c == '_'))
            && after.is_none_or(|c| !(c.is_alphanumeric() || c == '-' || c == '_'))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn help_names_a_flag_only_as_itself() {
        assert!(names("  --add-dir                       Add a directory", "--add-dir"));
        assert!(names("usage: x [--add-dir=<d>]", "--add-dir"));
        assert!(!names("  --add-dirs  More", "--add-dir"));
        assert!(!names("  --no-add-dir", "--add-dir"));
        assert!(!names("", "--add-dir"));
    }

    #[cfg(unix)]
    #[test]
    fn an_older_cli_without_the_flag_is_not_ready() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("quoterm-skill-probe-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cli = |name: &str, help: &str| {
            let p = dir.join(name);
            std::fs::write(&p, format!("#!/bin/sh\necho 'Usage of agy:'\necho '{help}' >&2\n")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            p.display().to_string()
        };
        let new = cli("agy-new", "  --add-dir   Add a directory to the workspace");
        let old = cli("agy-old", "  --model   Model for the session");
        assert!(has_flag("/bin/sh", &new, "--add-dir"));
        assert!(!has_flag("/bin/sh", &old, "--add-dir"), "an older CLI: no skill");
        assert!(!has_flag("/bin/sh", &dir.join("missing").display().to_string(), "--add-dir"), "not installed");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_kit_is_written_and_kept() {
        let dir = std::env::temp_dir().join(format!("quoterm-skill-kit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        write_kit(&dir, QC_SKILL).unwrap();
        for (path, bytes) in QC_SKILL {
            assert_eq!(std::fs::read(dir.join(path)).unwrap(), *bytes, "{path}");
        }
        std::fs::write(dir.join("claude/skills/qc/SKILL.md"), "edited").unwrap();
        write_kit(&dir, QC_SKILL).unwrap();
        assert_ne!(std::fs::read_to_string(dir.join("claude/skills/qc/SKILL.md")).unwrap(), "edited", "the shipped kit comes back");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_shipped_kit_reads_the_manual_from_qc_and_never_copies_it() {
        let file = |p: &str| QC_SKILL.iter().find(|(path, _)| *path == p).map(|(_, b)| String::from_utf8_lossy(b).into_owned()).unwrap();
        assert!(QC_SKILL.iter().any(|(p, _)| *p == "claude/.claude-plugin/plugin.json"));
        let claude = file("claude/skills/qc/SKILL.md");
        assert!(claude.contains("\n!`qc --skill`\n"), "Claude inlines the installed manual");
        assert!(claude.contains("allowed-tools: Bash(qc --skill)"), "in every permission mode");
        let agy = file("agy/.agents/skills/qc/SKILL.md");
        assert!(agy.contains("run `qc --skill`"));
        for text in [claude, agy] {
            assert!(text.starts_with("---\nname: qc\ndescription: "), "{text}");
            assert!(!text.contains("qc run --bg"), "no copy of the manual that would go stale");
        }
    }
}
