//! Launch defaults: what the person's settings.json adds to every program the
//! app starts (Settings → Agents). Each agent gets the flags of its permission
//! mode (programs.json's `permissions`, the recipes Orca uses), its own
//! arguments and environment (`agents.<key>`), and any command its arguments
//! (`commands.<name>`):
//!
//! ```json
//! "agents": { "permissions": "full-access", "claude": { "permissions": "ask", "args": "--verbose", "env": { "K": "V" } } },
//! "commands": { "gemini": "--yolo" }
//! ```
//!
//! Without `agents.permissions`, agents start with full access (the owner's
//! choice, 2026-12-02). `own` adds no permission flag: the agent's own config
//! decides. Flags go right after the program (`claude <added> <given>`);
//! environment through `env` in front of it, which an account's `env
//! CLAUDE_CONFIG_DIR=...` already uses. A command that already names one of
//! its agent's permission flags keeps it and gets no other.

use serde_json::Value;
use std::collections::BTreeMap;

/// The permission modes, in the order Settings shows them (Orca's).
pub const MODES: [&str; 5] = ["own", "ask", "accept-edits", "auto", "full-access"];
/// What agents use when settings.json says nothing.
pub const DEFAULT_MODE: &str = "full-access";

/// The `agents` and `commands` parts of settings.json.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Defaults {
    /// All agents' mode, unless an agent has its own.
    pub permissions: Option<String>,
    pub agents: BTreeMap<String, Agent>,
    /// Any command (by name): its arguments, leading `NAME=value` words its environment.
    pub commands: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Agent {
    pub permissions: Option<String>,
    pub args: String,
    pub env: BTreeMap<String, String>,
}

fn mode(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str).filter(|m| MODES.contains(m)).map(str::to_owned)
}

impl Defaults {
    /// From settings.json's whole value; wrong parts are left out.
    pub fn from_settings(v: &Value) -> Defaults {
        let mut d = Defaults::default();
        if let Some(agents) = v.get("agents").and_then(Value::as_object) {
            d.permissions = mode(agents.get("permissions"));
            for (key, a) in agents {
                let Some(a) = a.as_object() else { continue };
                let env = a.get("env").and_then(Value::as_object).map(|e| {
                    e.iter().filter(|(k, _)| is_name(k)).filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_owned()))).collect()
                });
                d.agents.insert(key.clone(), Agent {
                    permissions: mode(a.get("permissions")),
                    args: a.get("args").and_then(Value::as_str).unwrap_or_default().to_owned(),
                    env: env.unwrap_or_default(),
                });
            }
        }
        if let Some(commands) = v.get("commands").and_then(Value::as_object) {
            for (name, args) in commands {
                if let Some(args) = args.as_str() {
                    d.commands.insert(name.clone(), args.to_owned());
                }
            }
        }
        d
    }

    /// settings.json as it is now (read on every launch, so changes apply at once).
    pub fn load() -> Defaults {
        std::fs::read_to_string(crate::settings::path())
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .map(|v| Defaults::from_settings(&v))
            .unwrap_or_default()
    }

    /// The mode an agent starts with: `forced` (a bot's own), else its own, else all agents'.
    pub fn mode_of(&self, agent: &str, forced: Option<&str>) -> String {
        forced
            .filter(|m| MODES.contains(m))
            .map(str::to_owned)
            .or_else(|| self.agents.get(agent).and_then(|a| a.permissions.clone()))
            .or_else(|| self.permissions.clone())
            .unwrap_or_else(|| DEFAULT_MODE.into())
    }
}

fn is_name(s: &str) -> bool {
    let mut c = s.chars();
    c.next().is_some_and(|f| f.is_ascii_alphabetic() || f == '_') && c.all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

/// Words as sh splits them: blanks between, '…' literal, "…" with \\ escapes, \\ outside
/// quotes takes the next character. None for an unclosed quote.
fn split(text: &str) -> Option<Vec<String>> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            c if c.is_whitespace() => words.extend(word.take()),
            '\'' => {
                let w = word.get_or_insert_with(String::new);
                loop {
                    match chars.next()? {
                        '\'' => break,
                        ch => w.push(ch),
                    }
                }
            }
            '"' => {
                let w = word.get_or_insert_with(String::new);
                loop {
                    match chars.next()? {
                        '"' => break,
                        '\\' => match chars.next()? {
                            ch @ ('"' | '\\' | '$' | '`') => w.push(ch),
                            '\n' => {}
                            ch => {
                                w.push('\\');
                                w.push(ch);
                            }
                        },
                        ch => w.push(ch),
                    }
                }
            }
            '\\' => {
                if let Some(ch) = chars.next()
                    && ch != '\n'
                {
                    word.get_or_insert_with(String::new).push(ch);
                }
            }
            ch => word.get_or_insert_with(String::new).push(ch),
        }
    }
    words.extend(word);
    Some(words)
}

/// Words of `text` as a shell splits them; leading `NAME=value` words are environment.
pub fn words(text: &str) -> (Vec<(String, String)>, Vec<String>) {
    let all = split(text).unwrap_or_else(|| text.split_whitespace().map(str::to_owned).collect());
    let mut env = Vec::new();
    let mut rest = all.into_iter().peekable();
    while let Some(w) = rest.peek() {
        match w.split_once('=') {
            Some((k, v)) if is_name(k) => {
                env.push((k.to_owned(), v.to_owned()));
                rest.next();
            }
            _ => break,
        }
    }
    (env, rest.collect())
}

/// Where the program is in `argv`: after `env NAME=value ...`, else first.
fn program_at(argv: &[String]) -> Option<usize> {
    let first = argv.first()?;
    if base(first) != "env" {
        return Some(0);
    }
    let mut i = 1;
    while argv.get(i).is_some_and(|w| !w.starts_with('-') && w.split_once('=').is_some_and(|(k, _)| is_name(k))) {
        i += 1;
    }
    // `env -i ...` and other options: not ours to read.
    (i < argv.len() && !argv[i].starts_with('-')).then_some(i)
}

fn base(s: &str) -> &str {
    let s = s.rsplit(['/', '\\']).next().unwrap_or(s);
    s.strip_suffix(".exe").unwrap_or(s)
}

/// The flags that say a permission for this agent: each recipe's first flag and its long ones.
fn permission_flags(recipes: &BTreeMap<String, String>) -> Vec<String> {
    let mut flags = Vec::new();
    for recipe in recipes.values() {
        let (_, args) = words(recipe);
        for (i, w) in args.iter().enumerate() {
            if (i == 0 && w.starts_with('-')) || w.starts_with("--") {
                let flag = w.split('=').next().unwrap_or(w).to_owned();
                if !flags.contains(&flag) {
                    flags.push(flag);
                }
            }
        }
    }
    flags
}

fn names_flag(given: &[String], flags: &[String]) -> bool {
    given.iter().any(|w| flags.iter().any(|f| w == f || w.starts_with(&format!("{f}="))))
}

/// `argv` with the launch defaults added. `recipes` finds a command's agent and
/// its modes (programs.json); `forced` is a mode that wins over the settings (a bot's own).
pub fn apply_with(
    argv: Vec<String>,
    d: &Defaults,
    forced: Option<&str>,
    recipes: impl Fn(&str) -> Option<(String, BTreeMap<String, String>)>,
) -> Vec<String> {
    let Some(at) = program_at(&argv) else { return argv };
    let program = base(&argv[at]).to_owned();
    let mut env: Vec<(String, String)> = Vec::new();
    let mut args: Vec<String> = Vec::new();
    if let Some((agent, modes)) = recipes(&argv[at]) {
        let mode = d.mode_of(&agent, forced);
        if !names_flag(&argv[at + 1..], &permission_flags(&modes))
            && let Some(recipe) = modes.get(&mode)
        {
            let (e, a) = words(recipe);
            env.extend(e);
            args.extend(a);
        }
        if let Some(own) = d.agents.get(&agent) {
            env.extend(own.env.iter().map(|(k, v)| (k.clone(), v.clone())));
            let (e, a) = words(&own.args);
            env.extend(e);
            args.extend(a);
        }
    }
    if let Some(line) = d.commands.get(&program) {
        let (e, a) = words(line);
        env.extend(e);
        args.extend(a);
    }
    // No `env` program on Windows; there the arguments still apply.
    if cfg!(windows) {
        env.clear();
    }
    if env.is_empty() && args.is_empty() {
        return argv;
    }
    let mut out: Vec<String> = Vec::with_capacity(argv.len() + args.len() + env.len() + 1);
    if at == 0 && !env.is_empty() {
        out.push("env".into());
    }
    out.extend(argv[..at].iter().cloned());
    out.extend(env.into_iter().map(|(k, v)| format!("{k}={v}")));
    out.push(argv[at].clone());
    out.extend(args);
    out.extend(argv[at + 1..].iter().cloned());
    out
}

/// `argv` with the person's launch defaults, as every terminal the app starts gets them.
pub fn apply(argv: Vec<String>) -> Vec<String> {
    apply_forced(argv, None)
}

/// As `apply`, with a mode of its own (a bot's) over the settings.
pub fn apply_forced(argv: Vec<String>, forced: Option<&str>) -> Vec<String> {
    apply_with(argv, &Defaults::load(), forced, crate::programs::permission_recipes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const TABLE: &str = include_str!("../defaults/programs.json");

    fn shipped(command: &str) -> Option<(String, BTreeMap<String, String>)> {
        crate::programs::shipped_recipes(command)
    }

    fn run(settings: Value, argv: &[&str]) -> Vec<String> {
        let d = Defaults::from_settings(&settings);
        apply_with(argv.iter().map(|s| s.to_string()).collect(), &d, None, shipped)
    }

    fn line(v: Vec<String>) -> String {
        v.join(" ")
    }

    #[test]
    fn every_agent_and_mode_builds_its_flags() {
        let cases: &[(&str, &str, &str)] = &[
            ("claude", "ask", "claude --permission-mode manual"),
            ("claude", "accept-edits", "claude --permission-mode acceptEdits"),
            ("claude", "auto", "claude --permission-mode auto"),
            ("claude", "full-access", "claude --dangerously-skip-permissions"),
            ("claude", "own", "claude"),
            ("codex", "ask", "codex -a on-request -s read-only --no-daemon"),
            ("codex", "accept-edits", "codex --no-daemon"),
            ("codex", "auto", "codex -a on-request -s workspace-write --no-daemon"),
            ("codex", "full-access", "codex --dangerously-bypass-approvals-and-sandbox --no-daemon"),
            ("codex", "own", "codex --no-daemon"),
            ("agy", "ask", "agy"),
            ("agy", "auto", "agy --mode auto"),
            ("agy", "full-access", "agy --dangerously-skip-permissions"),
            ("agent", "auto", "agent --auto-review"),
            ("agent", "full-access", "agent --yolo"),
            ("copilot", "full-access", "copilot --yolo"),
            ("amp", "full-access", "amp --dangerously-allow-all"),
            ("grok", "ask", "grok --permission-mode default"),
            ("grok", "full-access", "grok --permission-mode bypassPermissions"),
            ("goose", "full-access", "env GOOSE_MODE=auto goose"),
            ("goose", "ask", "goose"),
            ("kimi", "full-access", "kimi --auto"),
            ("kiro-cli", "full-access", "kiro-cli --trust-all-tools"),
            ("hermes", "full-access", "hermes --yolo"),
            ("qodercli", "full-access", "qodercli --dangerously-skip-permissions"),
            ("crush", "full-access", "crush --yolo"),
            ("pi", "full-access", "pi"),
        ];
        for (cmd, mode, want) in cases {
            let mut argv = vec![*cmd];
            if *cmd == "codex" {
                argv.push("--no-daemon");
            }
            assert_eq!(line(run(json!({"agents": {"permissions": mode}}), &argv)), *want, "{cmd} {mode}");
        }
    }

    #[test]
    fn full_access_is_the_default_and_ask_takes_it_away() {
        assert_eq!(line(run(json!({}), &["claude"])), "claude --dangerously-skip-permissions");
        assert_eq!(line(run(json!({"zoom": 1}), &["codex", "--no-daemon"])), "codex --dangerously-bypass-approvals-and-sandbox --no-daemon");
        let ask = line(run(json!({"agents": {"permissions": "ask"}}), &["claude"]));
        assert!(!ask.contains("dangerously"), "{ask}");
        // A mode Quoterm doesn't know is ignored: the default stays.
        assert_eq!(line(run(json!({"agents": {"permissions": "yolo"}}), &["claude"])), "claude --dangerously-skip-permissions");
    }

    #[test]
    fn an_agents_own_mode_wins_over_all_agents_and_a_forced_mode_over_both() {
        let s = json!({"agents": {"permissions": "ask", "claude": {"permissions": "full-access"}}});
        assert_eq!(line(run(s.clone(), &["claude"])), "claude --dangerously-skip-permissions");
        assert_eq!(line(run(s.clone(), &["agy"])), "agy", "agy has no ask flag: nothing added");
        let d = Defaults::from_settings(&s);
        let bot = apply_with(vec!["claude".into()], &d, Some("auto"), shipped);
        assert_eq!(line(bot), "claude --permission-mode auto");
    }

    #[test]
    fn agent_args_env_and_any_command() {
        let s = json!({
            "agents": {"permissions": "full-access", "claude": {"args": "--model haiku --append-system-prompt 'be brief'", "env": {"DEBUG": "1", "bad name": "x"}}},
            "commands": {"gemini": "--yolo", "npm": "NODE_OPTIONS=--trace-warnings --silent", "claude": "--verbose"}
        });
        assert_eq!(
            run(s.clone(), &["claude", "fix the bug"]),
            ["env", "DEBUG=1", "claude", "--dangerously-skip-permissions", "--model", "haiku", "--append-system-prompt", "be brief", "--verbose", "fix the bug"]
        );
        assert_eq!(line(run(s.clone(), &["gemini"])), "gemini --yolo");
        assert_eq!(line(run(s.clone(), &["/usr/local/bin/npm", "test"])), "env NODE_OPTIONS=--trace-warnings /usr/local/bin/npm --silent test");
        assert_eq!(line(run(s, &["vim", "x"])), "vim x", "a command nobody named is left alone");
    }

    #[test]
    fn an_account_env_prefix_is_kept_and_extended() {
        let s = json!({"agents": {"claude": {"env": {"K": "V"}}}});
        assert_eq!(
            line(run(s, &["env", "CLAUDE_CONFIG_DIR=/h/work", "claude", "--model", "x"])),
            "env CLAUDE_CONFIG_DIR=/h/work K=V claude --dangerously-skip-permissions --model x"
        );
        assert_eq!(line(run(json!({}), &["env", "-i", "claude"])), "env -i claude", "env with options: not read");
    }

    #[test]
    fn a_command_that_names_its_permission_keeps_it_alone() {
        for argv in [
            &["claude", "--permission-mode", "plan"][..],
            &["claude", "--dangerously-skip-permissions"],
            &["claude", "--permission-mode=acceptEdits"],
        ] {
            assert_eq!(run(json!({}), argv), argv.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        }
        assert_eq!(line(run(json!({}), &["codex", "-a", "never"])), "codex -a never");
        // Other settings still apply.
        assert_eq!(line(run(json!({"commands": {"claude": "--verbose"}}), &["claude", "--permission-mode", "plan"])), "claude --verbose --permission-mode plan");
    }

    #[test]
    fn words_split_like_a_shell_and_peel_environment() {
        assert_eq!(words("A=1 B='x y' --f 'a b' C=2"), (vec![("A".into(), "1".into()), ("B".into(), "x y".into())], vec!["--f".into(), "a b".into(), "C=2".into()]));
        assert_eq!(words(""), (vec![], vec![]));
        assert_eq!(words("--unclosed 'quote").1, vec!["--unclosed", "'quote"]);
        assert_eq!(words(r#"-p "say \"hi\" \$x" a\ b '' c"#).1, vec!["-p", r#"say "hi" $x"#, "a b", "", "c"]);
    }

    #[test]
    fn every_shipped_recipe_names_a_known_mode() {
        let t: Value = serde_json::from_str(TABLE).unwrap();
        for (key, e) in t["programs"].as_object().unwrap() {
            for mode in e.get("permissions").and_then(Value::as_object).into_iter().flat_map(|m| m.keys()) {
                assert!(MODES.contains(&mode.as_str()) && mode != "own", "{key}: {mode}");
            }
        }
    }
}
