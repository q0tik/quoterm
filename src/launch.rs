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
//! CLAUDE_CONFIG_DIR=...` already uses (a variable the command sets there
//! keeps its value). A command that already names one of its agent's
//! permission flags keeps it and gets no other.
//!
//! Last comes the agent's qc skill (programs.json's `skill`, see skill.rs): what
//! makes an agent Quoterm starts know `qc`. Only commands Quoterm starts get it.

use crate::programs::Launchable;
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
    /// The qc skill kit (skill.rs); None: no skills (tests, and before it is written).
    pub kit: Option<crate::skill::Kit>,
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

    /// settings.json as it is now (read on every launch, so changes apply at once),
    /// with the qc skill kit.
    pub fn load() -> Defaults {
        let mut d = std::fs::read_to_string(crate::settings::path())
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .map(|v| Defaults::from_settings(&v))
            .unwrap_or_default();
        d.kit = crate::skill::current();
        d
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

/// Whether `given` names one of `flags`: `--flag` or `--flag=value`; an entry
/// `"-c key="` (a keyed option, see `options`) only that key: `-c key=...`, `-c=key=...`.
fn names_flag<'a>(given: &[String], flags: impl IntoIterator<Item = &'a String> + Clone) -> bool {
    given.iter().enumerate().any(|(i, w)| {
        flags.clone().into_iter().any(|f| match f.split_once(' ') {
            Some((flag, key)) => {
                (w == flag && given.get(i + 1).is_some_and(|v| v.starts_with(key))) || w.starts_with(&format!("{flag}={key}"))
            }
            None => w == f || w.strip_prefix(f.as_str()).is_some_and(|r| r.starts_with('=')),
        })
    })
}

/// Options people give more than once: Settings' ones are added beside the command's.
const REPEATABLE: &[&str] = &["--add-dir", "--mcp-config", "-e", "--env"];
/// Repeatable options whose values are `key=value`: one of the command's wins over
/// Settings' for the same key only (`-c model_reasoning_effort=high`), others are added.
const KEYED: &[&str] = &["-c", "--config"];

/// What the defaults add for one program, in order. A group is left out when the
/// command already names one of its `unless` flags.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Group {
    pub env: Vec<(String, String)>,
    pub args: Vec<String>,
    pub unless: Vec<String>,
}

/// Arguments from Settings as groups, one per option and its values: a one-value
/// option the command already gives (a bot's `--model`) wins over the setting's;
/// a repeatable one is added beside it (`--add-dir`), a keyed one unless the
/// command sets the same key (`-c key=...`).
fn options(env: Vec<(String, String)>, args: Vec<String>) -> Vec<Group> {
    let mut out = vec![Group { env, ..Group::default() }];
    let mut open = false; // the last group is an option that takes the next words
    for w in args {
        if w.starts_with('-') && w != "-" {
            let flag = w.split('=').next().unwrap_or(&w).to_owned();
            let inline_key = w.strip_prefix(&format!("{flag}=")).and_then(|v| v.split_once('=')).map(|(k, _)| k.to_owned());
            let unless = match (REPEATABLE.contains(&flag.as_str()), KEYED.contains(&flag.as_str()), inline_key) {
                (_, true, Some(key)) => KEYED.iter().map(|k| format!("{k} {key}=")).collect(),
                (true, _, _) | (_, true, None) => vec![],
                _ => vec![flag],
            };
            out.push(Group { args: vec![w], unless, ..Group::default() });
            open = true;
        } else if let Some(last) = out.last_mut().filter(|_| open) {
            if last.args.len() == 1 && KEYED.contains(&last.args[0].as_str()) {
                if let Some((key, _)) = w.split_once('=') {
                    last.unless = KEYED.iter().map(|k| format!("{k} {key}=")).collect();
                }
            }
            last.args.push(w);
        } else {
            out.push(Group { args: vec![w], ..Group::default() });
        }
    }
    out
}

/// The groups `program` (a command's first word) gets: its agent's permission mode
/// (unless the command or the settings name a permission flag of its own), its
/// agent's arguments and environment, the command's arguments.
pub fn groups(
    program: &str,
    d: &Defaults,
    forced: Option<&str>,
    agent_of: impl Fn(&str) -> Option<Launchable>,
) -> Vec<Group> {
    let agent = agent_of(program);
    let mut settings = Vec::new();
    if let Some(own) = agent.as_ref().and_then(|a| d.agents.get(&a.key)) {
        let (env, args) = words(&own.args);
        settings.extend(options(own.env.iter().map(|(k, v)| (k.clone(), v.clone())).chain(env).collect(), args));
    }
    if let Some(line) = d.commands.get(base(program)) {
        let (env, args) = words(line);
        settings.extend(options(env, args));
    }
    let mut out = Vec::new();
    if let Some(a) = &agent {
        let named = settings.iter().any(|g| names_flag(&g.args, a.flags.keys()));
        if let Some(recipe) = a.modes.get(&d.mode_of(&a.key, forced)).filter(|_| !named) {
            let (env, args) = words(recipe);
            out.push(Group { env, args, unless: a.flags.keys().cloned().collect() });
        }
    }
    out.extend(settings);
    if let Some(skill) = agent.as_ref().and_then(|a| skill_group(a, d.kit.as_ref()?)) {
        out.push(skill);
    }
    out.retain(|g| !g.env.is_empty() || !g.args.is_empty());
    // Every spelling of a flag skips its group: Settings' `--model` loses to the
    // command's `-m` (and the core reads the same lists from launch.json).
    if let Some(a) = &agent {
        for g in &mut out {
            let mut more = Vec::new();
            for u in &g.unless {
                let (flag, key) = u.split_once(' ').map_or((u.as_str(), None), |(f, k)| (f, Some(k)));
                for alias in a.aliases.get(flag).into_iter().flatten() {
                    let spelled = key.map_or_else(|| alias.clone(), |k| format!("{alias} {k}"));
                    if !g.unless.contains(&spelled) && !more.contains(&spelled) {
                        more.push(spelled);
                    }
                }
            }
            g.unless.extend(more);
        }
    }
    out
}

/// The group an agent's qc skill adds (programs.json's `skill`, `{skill}` filled
/// with the kit's folder), unless it needs a flag its CLI hasn't shown. It is
/// skipped when the command already gives the same option: a keyed one's key
/// (`-c developer_instructions=`), else the option with the same value (the kit's
/// `--add-dir`), so a command that has it never gets it twice.
fn skill_group(a: &Launchable, kit: &crate::skill::Kit) -> Option<Group> {
    let recipe = a.skill.as_deref()?;
    if a.skill_needs.is_some() && !kit.ready.contains(&a.key) {
        return None;
    }
    let fill = |w: String| w.replace(crate::skill::PLACEHOLDER, &kit.dir);
    let (env, args) = words(recipe);
    let env: Vec<(String, String)> = env.into_iter().map(|(k, v)| (k, fill(v))).collect();
    let args: Vec<String> = args.into_iter().map(fill).collect();
    let mut unless = Vec::new();
    for g in options(vec![], args.clone()) {
        let Some(flag) = g.args.first().filter(|w| w.starts_with('-')) else { continue };
        unless.extend(g.unless);
        if let ([_, value], false) = (&g.args[..], KEYED.contains(&flag.as_str())) {
            unless.push(format!("{flag} {value}"));
        }
    }
    Some(Group { env, args, unless })
}

/// `argv` with the launch defaults added. `agent_of` finds a command's agent
/// (programs.json); `forced` is a mode that wins over the settings (a bot's own).
pub fn apply_with(
    argv: Vec<String>,
    d: &Defaults,
    forced: Option<&str>,
    agent_of: impl Fn(&str) -> Option<Launchable>,
) -> Vec<String> {
    let Some(at) = program_at(&argv) else { return argv };
    let groups = groups(&argv[at], d, forced, agent_of);
    add(argv, at, groups)
}

/// `argv` (its program at `at`) with `groups` added, each unless the command (or a
/// group before it) names one of its `unless`. A variable the command's `env`
/// prefix sets keeps the command's value.
fn add(argv: Vec<String>, at: usize, groups: Vec<Group>) -> Vec<String> {
    let set: Vec<String> = argv[..at].iter().filter_map(|w| w.split_once('=').map(|(k, _)| k.to_owned())).collect();
    let mut seen: Vec<String> = argv[at + 1..].to_vec();
    let mut env: Vec<(String, String)> = Vec::new();
    let mut args: Vec<String> = Vec::new();
    for g in groups {
        if names_flag(&seen, &g.unless) {
            continue;
        }
        seen.extend(g.args.iter().cloned());
        env.extend(g.env.into_iter().filter(|(k, _)| !set.contains(k)));
        args.extend(g.args);
    }
    put(argv, at, env, args)
}

/// `argv` with its agent's qc skill added when it hasn't got it; nothing else changes.
pub fn with_skill_with(argv: Vec<String>, d: &Defaults, agent_of: impl Fn(&str) -> Option<Launchable>) -> Vec<String> {
    let Some(at) = program_at(&argv) else { return argv };
    let Some(skill) = agent_of(&argv[at]).and_then(|a| skill_group(&a, d.kit.as_ref()?)) else { return argv };
    add(argv, at, vec![skill])
}

/// `argv` without its agent's qc skill: for another machine, where the kit's
/// folder isn't. The skill's environment words and its arguments (where they
/// stand together) go; everything else stays.
pub fn without_skill_with(argv: Vec<String>, d: &Defaults, agent_of: impl Fn(&str) -> Option<Launchable>) -> Vec<String> {
    let Some(at) = program_at(&argv) else { return argv };
    let Some(agent) = agent_of(&argv[at]) else { return argv };
    let Some(kit) = d.kit.as_ref() else { return argv };
    // Whatever the probe says now: a skill added earlier still goes.
    let kit = crate::skill::Kit { dir: kit.dir.clone(), ready: [agent.key.clone()].into() };
    let Some(skill) = skill_group(&agent, &kit) else { return argv };
    let drop: Vec<String> = skill.env.iter().map(|(k, v)| format!("{k}={v}")).collect();
    let mut prefix: Vec<String> = argv[..at].iter().filter(|w| !drop.contains(w)).cloned().collect();
    if prefix.len() == 1 {
        prefix.clear(); // only `env` was left
    }
    let mut rest: Vec<String> = argv[at + 1..].to_vec();
    let n = skill.args.len();
    if let Some(i) = (n > 0).then(|| rest.windows(n).position(|w| w == skill.args.as_slice())).flatten() {
        rest.drain(i..i + n);
    }
    prefix.push(argv[at].clone());
    prefix.extend(rest);
    prefix
}

/// The environment every terminal the app starts on this machine gets from the
/// agents' skills (Claude Code's plugin folder), so an agent typed in its shell
/// knows `qc` too. Only skills that need no flag: environment can't wait for one.
pub fn skill_env_with(d: &Defaults, agents: &[Launchable]) -> Vec<(String, String)> {
    let Some(kit) = d.kit.as_ref() else { return vec![] };
    let mut env: Vec<(String, String)> = Vec::new();
    for a in agents.iter().filter(|a| a.skill_needs.is_none()) {
        for (k, v) in skill_group(a, kit).map(|g| g.env).unwrap_or_default() {
            if !env.iter().any(|(e, _)| *e == k) {
                env.push((k, v));
            }
        }
    }
    env
}

/// `argv` with `env` in front of its program (through `env`) and `args` right after it.
fn put(argv: Vec<String>, at: usize, mut env: Vec<(String, String)>, args: Vec<String>) -> Vec<String> {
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

/// `argv` with its agent's permission flags (and their values) swapped for the ones
/// its mode gives now; everything else stays as it is. A bot's command that follows
/// Settings → Agents changes this way.
pub fn repermit_with(
    argv: Vec<String>,
    d: &Defaults,
    forced: Option<&str>,
    agent_of: impl Fn(&str) -> Option<Launchable>,
) -> Vec<String> {
    let Some(at) = program_at(&argv) else { return argv };
    let Some(agent) = agent_of(&argv[at]) else { return argv };
    // Environment a recipe sets (goose's GOOSE_MODE) is a permission too.
    let recipe_env: Vec<String> = agent.modes.values().flat_map(|r| words(r).0.into_iter().map(|(k, _)| k)).collect();
    let mut prefix: Vec<String> = argv[..at]
        .iter()
        .filter(|w| !w.split_once('=').is_some_and(|(k, _)| recipe_env.iter().any(|e| e == k)))
        .cloned()
        .collect();
    if prefix.len() == 1 {
        prefix.clear(); // only `env` was left
    }
    let mut rest = Vec::new();
    let mut words_after = argv[at + 1..].iter();
    while let Some(w) = words_after.next() {
        let flag = w.split('=').next().unwrap_or(w);
        match agent.flags.get(flag) {
            Some(&takes_value) => {
                if takes_value && !w.contains('=') {
                    words_after.next();
                }
            }
            None => rest.push(w.clone()),
        }
    }
    let mut stripped = prefix;
    let new_at = stripped.len();
    stripped.push(argv[at].clone());
    stripped.extend(rest);
    let (env, args) = agent.modes.get(&d.mode_of(&agent.key, forced)).map(|r| words(r)).unwrap_or_default();
    put(stripped, new_at, env, args)
}

/// The core's `launch.json`: the same groups for every agent name and command the
/// settings name, so `qc run claude` in any terminal starts as the app would start it.
/// `{ "claude": [ { "args": [...], "env": {...}, "unless": [...] } ] }`; the core skips
/// a group when the command, or a group added before it, names one of its `unless`
/// (`"-c key="`: that key of a keyed option). A shared name (`agent`) gets nothing.
pub fn core_table(
    d: &Defaults,
    names: impl IntoIterator<Item = String>,
    agent_of: impl Fn(&str) -> Option<Launchable>,
) -> Value {
    let mut table = serde_json::Map::new();
    for name in names.into_iter().chain(d.commands.keys().cloned()) {
        if table.contains_key(&name) {
            continue;
        }
        let groups: Vec<Value> = groups(&name, d, None, &agent_of)
            .into_iter()
            .map(|g| {
                let mut v = serde_json::json!({ "args": g.args });
                if !g.env.is_empty() {
                    v["env"] = g.env.into_iter().map(|(k, v)| (k, Value::String(v))).collect::<serde_json::Map<_, _>>().into();
                }
                if !g.unless.is_empty() {
                    v["unless"] = g.unless.into();
                }
                v
            })
            .collect();
        if !groups.is_empty() {
            table.insert(name, groups.into());
        }
    }
    Value::Object(table)
}

/// The core's config folder (`~/.config/quoterm-core`, as qc finds it); None until it
/// exists: creating it would stop the core moving an older herdr-core folder there.
fn core_dir() -> Option<std::path::PathBuf> {
    // Tests never touch the person's core: only the folder a test names.
    if cfg!(test) {
        return std::env::var_os("HERDR_TEST_CORE_CONFIG").map(std::path::PathBuf::from).filter(|d| d.is_dir());
    }
    let get = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(std::path::PathBuf::from);
    core_dir_with(get, &crate::mods::home()).filter(|d| d.is_dir())
}

/// Where the core's config is for this environment. An app home picked with
/// `QUOTERM_HOME` / `HERDR_APP_HOME` (a test, a script, a second window) is an
/// isolated run: it writes only to a core of the same isolated environment (its own
/// `XDG_CONFIG_HOME`), never to the person's `~/.config/quoterm-core`.
fn core_dir_with(get: impl Fn(&str) -> Option<std::path::PathBuf>, home: &std::path::Path) -> Option<std::path::PathBuf> {
    let default = home.join(".config");
    let xdg = get("XDG_CONFIG_HOME");
    if get("QUOTERM_HOME").or_else(|| get("HERDR_APP_HOME")).is_some()
        // Windows: the core's folder is in %APPDATA%, which a run doesn't move.
        && (cfg!(windows) || xdg.as_ref().is_none_or(|x| *x == default))
    {
        return None;
    }
    let base = if cfg!(windows) { get("APPDATA")? } else { xdg.unwrap_or(default) };
    Some(base.join("quoterm-core"))
}

/// Writes `table` to `<dir>/launch.json` when it differs; says whether it wrote.
pub fn write_table_in(dir: &std::path::Path, table: &Value) -> std::io::Result<bool> {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let path = dir.join("launch.json");
    let text = serde_json::to_string_pretty(table).unwrap_or_default() + "\n";
    if std::fs::read_to_string(&path).is_ok_and(|old| old == text) {
        return Ok(false);
    }
    // Its own name: two windows (or two writes) never share a half-written file.
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dir.join(format!(".launch.json.{}.{n}.tmp", std::process::id()));
    if let Err(e) = std::fs::write(&tmp, text).and_then(|()| std::fs::rename(&tmp, &path)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(true)
}

/// Keeps the core's launch.json in step with settings.json (called when it changes).
pub fn write_core_table() {
    let Some(dir) = core_dir() else { return };
    let table = core_table(&Defaults::load(), crate::programs::agent_commands(), |c| crate::programs::launchable(c, None));
    if let Err(e) = write_table_in(&dir, &table) {
        eprintln!("launch.json: {e}");
    }
}

/// `argv` with the person's launch defaults, as every terminal the app starts gets them.
/// `agent`: the programs.json key the app starts it as (the New menu's), so a name other
/// programs share (`agent` for Cursor) still counts as that agent; None for any command.
pub fn apply(argv: Vec<String>, agent: Option<&str>) -> Vec<String> {
    apply_forced(argv, None, agent)
}

/// As `apply`, with a mode of its own (a bot's) over the settings.
pub fn apply_forced(argv: Vec<String>, forced: Option<&str>, agent: Option<&str>) -> Vec<String> {
    apply_with(argv, &Defaults::load(), forced, |c| crate::programs::launchable(c, agent))
}

/// As `repermit_with`, with the person's settings.
pub fn repermit(argv: Vec<String>, forced: Option<&str>, agent: Option<&str>) -> Vec<String> {
    repermit_with(argv, &Defaults::load(), forced, |c| crate::programs::launchable(c, agent))
}

/// As `with_skill_with`, with the kit as it is now.
pub fn with_skill(argv: Vec<String>, agent: Option<&str>) -> Vec<String> {
    with_skill_with(argv, &Defaults::load(), |c| crate::programs::launchable(c, agent))
}

/// As `without_skill_with`, with the kit as it is now.
pub fn without_skill(argv: Vec<String>) -> Vec<String> {
    without_skill_with(argv, &Defaults::load(), |c| crate::programs::launchable(c, None))
}

/// As `skill_env_with`, with the kit and the programs table as they are now.
pub fn skill_env() -> Vec<(String, String)> {
    skill_env_with(&Defaults::load(), &crate::programs::launchables())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const TABLE: &str = include_str!("../defaults/programs.json");

    fn shipped(command: &str) -> Option<Launchable> {
        crate::programs::shipped_launchable(command, None)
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
            ("cursor-agent", "auto", "cursor-agent --auto-review"),
            ("cursor-agent", "full-access", "cursor-agent --yolo"),
            ("copilot", "full-access", "copilot --yolo"),
            ("amp", "full-access", "amp --dangerously-allow-all"),
            ("grok", "ask", "grok --permission-mode default"),
            ("grok", "full-access", "grok --permission-mode bypassPermissions"),
            ("goose", "full-access", "env GOOSE_MODE=auto goose"),
            ("goose", "ask", "goose"),
            ("kimi", "full-access", "kimi --auto"),
            ("kiro-cli", "full-access", "kiro-cli --trust-all-tools"),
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
    fn any_permission_flag_of_the_agent_in_the_command_or_the_settings_keeps_ours_out() {
        for given in [
            &["codex", "--yolo"][..],
            &["codex", "--ask-for-approval", "never"],
            &["codex", "--approve-for-me"],
            &["codex", "-s", "workspace-write"],
            &["codex", "--sandbox=read-only"],
            &["codex", "--full-auto"],
            &["claude", "--allow-dangerously-skip-permissions"],
            &["agy", "--yolo"],
            &["agy", "--mode", "plan"],
        ] {
            assert_eq!(run(json!({}), given), given.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{given:?}");
        }
        let ask = json!({"agents": {"permissions": "ask"}});
        assert_eq!(line(run(ask, &["codex", "-s", "danger-full-access"])), "codex -s danger-full-access", "no second -s");
        // Settings that say a permission themselves: theirs, not the mode's.
        let s = json!({"agents": {"codex": {"args": "-a never"}}, "commands": {"claude": "--yolo-ish --permission-mode plan"}});
        assert_eq!(line(run(s.clone(), &["codex", "--no-daemon"])), "codex -a never --no-daemon");
        assert_eq!(line(run(s, &["claude"])), "claude --yolo-ish --permission-mode plan");
        assert_eq!(line(run(json!({"commands": {"codex": "--yolo"}}), &["codex"])), "codex --yolo");
    }

    #[test]
    fn an_option_the_command_gives_wins_over_the_settings_one() {
        let s = json!({"agents": {"codex": {"args": "-m gpt-5 --search"}, "claude": {"args": "--model haiku --verbose"}}});
        assert_eq!(line(run(s.clone(), &["codex", "--no-daemon", "-m", "o3"])), "codex --dangerously-bypass-approvals-and-sandbox --search --no-daemon -m o3");
        assert_eq!(line(run(s.clone(), &["claude", "--model=opus"])), "claude --dangerously-skip-permissions --verbose --model=opus");
        assert_eq!(line(run(s, &["claude"])), "claude --dangerously-skip-permissions --model haiku --verbose");
    }

    #[test]
    fn repeatable_options_are_added_and_a_keyed_one_loses_only_its_key() {
        // A Codex bot with effort, and Settings' own -c: both -c (review #46 round 2).
        let s = json!({"agents": {"codex": {"args": "-c foo=1 -c model_reasoning_effort=low --config=bar=2 --add-dir /x -m gpt-5"}}});
        let bot = ["codex", "--no-daemon", "-m", "o3", "-c", "model_reasoning_effort=high", "--add-dir", "/y"];
        assert_eq!(
            line(run(s.clone(), &bot)),
            "codex --dangerously-bypass-approvals-and-sandbox -c foo=1 --config=bar=2 --add-dir /x --no-daemon -m o3 -c model_reasoning_effort=high --add-dir /y"
        );
        assert_eq!(line(run(s.clone(), &["codex", "--config=bar=9"])), "codex --dangerously-bypass-approvals-and-sandbox -c foo=1 -c model_reasoning_effort=low --add-dir /x -m gpt-5 --config=bar=9");
        let mcp = json!({"commands": {"claude": "--mcp-config /a.json -e X=1"}});
        assert_eq!(line(run(mcp, &["claude", "--mcp-config", "/b.json", "-e", "Y=2"])), "claude --dangerously-skip-permissions --mcp-config /a.json -e X=1 --mcp-config /b.json -e Y=2");
    }

    #[test]
    fn a_shared_name_is_its_agent_only_when_the_app_starts_it_as_that_agent() {
        let cursor = |c: &str| crate::programs::shipped_launchable(c, Some("cursor"));
        let d = Defaults::default();
        assert_eq!(line(apply_with(vec!["agent".into()], &d, None, cursor)), "agent --yolo", "the New menu's Cursor");
        assert_eq!(line(apply_with(vec!["agent".into()], &d, None, shipped)), "agent", "`agent` typed as a command");
        let other = |c: &str| crate::programs::shipped_launchable(c, Some("claude"));
        assert_eq!(line(apply_with(vec!["agent".into()], &d, None, other)), "agent", "said to be another agent: not Cursor's");
    }

    #[test]
    fn every_agent_gets_its_arguments_and_only_its_own_names_get_anything() {
        let s = json!({"agents": {"pi": {"args": "--thinking high", "env": {"K": "V"}}, "gemini": {"args": "--debug"}, "cursor": {"args": "--x"}}});
        assert_eq!(line(run(s.clone(), &["pi"])), "env K=V pi --thinking high");
        assert_eq!(line(run(s.clone(), &["gemini", "hi"])), "gemini --debug hi");
        // `agent` and `hermes` are other programs' names too: nothing from Settings → Agents.
        assert_eq!(line(run(s.clone(), &["agent"])), "agent");
        assert_eq!(line(run(s.clone(), &["hermes"])), "hermes");
        assert_eq!(line(run(s, &["cursor-agent"])), "cursor-agent --yolo --x");
        assert_eq!(line(run(json!({"commands": {"agent": "--yolo"}}), &["agent"])), "agent --yolo", "named in commands: as asked");
    }

    #[test]
    fn repermit_swaps_only_the_permission_flags() {
        let re = |settings: Value, argv: &[&str]| {
            line(repermit_with(argv.iter().map(|s| s.to_string()).collect(), &Defaults::from_settings(&settings), None, shipped))
        };
        let bot = ["claude", "--dangerously-skip-permissions", "--mcp-config", "/x", "--append-system-prompt-file", "soul.md"];
        assert_eq!(re(json!({"agents": {"permissions": "ask"}}), &bot), "claude --permission-mode manual --mcp-config /x --append-system-prompt-file soul.md");
        assert_eq!(re(json!({}), &bot), bot.join(" "), "the same mode: as it was");
        assert_eq!(
            re(json!({}), &["env", "CODEX_HOME=/h/c", "codex", "-a", "on-request", "-s", "read-only", "--no-daemon", "-m", "o3"]),
            "env CODEX_HOME=/h/c codex --dangerously-bypass-approvals-and-sandbox --no-daemon -m o3"
        );
        assert_eq!(re(json!({"agents": {"permissions": "own"}}), &["claude", "--permission-mode=plan", "x"]), "claude x");
        assert_eq!(re(json!({"agents": {"permissions": "ask"}}), &["env", "GOOSE_MODE=auto", "goose"]), "goose");
        assert_eq!(re(json!({}), &["vim", "-a", "x"]), "vim -a x", "not an agent: untouched");
        let settings = json!({"agents": {"claude": {"args": "--model haiku"}}});
        assert_eq!(re(settings, &["claude", "--permission-mode", "manual"]), "claude --dangerously-skip-permissions", "only permissions: settings' arguments aren't added");
    }

    #[test]
    fn words_split_like_a_shell_and_peel_environment() {
        assert_eq!(words("A=1 B='x y' --f 'a b' C=2"), (vec![("A".into(), "1".into()), ("B".into(), "x y".into())], vec!["--f".into(), "a b".into(), "C=2".into()]));
        assert_eq!(words(""), (vec![], vec![]));
        assert_eq!(words("--unclosed 'quote").1, vec!["--unclosed", "'quote"]);
        assert_eq!(words(r#"-p "say \"hi\" \$x" a\ b '' c"#).1, vec!["-p", r#"say "hi" $x"#, "a b", "", "c"]);
    }

    #[test]
    fn the_core_table_holds_what_the_app_adds_with_what_skips_it() {
        let s = json!({"agents": {"claude": {"args": "--model haiku --add-dir /x", "env": {"DEBUG": "1"}}, "codex": {"args": "-c foo=1"}}, "commands": {"gemini": "--yolo"}});
        let d = Defaults::from_settings(&s);
        let names = ["claude", "agy", "codex", "agent", "pi"].map(String::from);
        let t = core_table(&d, names, shipped);
        let claude_flags: Vec<String> = shipped("claude").unwrap().flags.keys().cloned().collect();
        let agy_flags: Vec<String> = shipped("agy").unwrap().flags.keys().cloned().collect();
        let codex_flags: Vec<String> = shipped("codex").unwrap().flags.keys().cloned().collect();
        assert_eq!(
            t,
            json!({
                "claude": [
                    {"args": ["--dangerously-skip-permissions"], "unless": claude_flags},
                    {"args": [], "env": {"DEBUG": "1"}},
                    {"args": ["--model", "haiku"], "unless": ["--model"]},
                    {"args": ["--add-dir", "/x"]}
                ],
                "agy": [{"args": ["--dangerously-skip-permissions"], "unless": agy_flags}],
                "codex": [
                    {"args": ["--dangerously-bypass-approvals-and-sandbox"], "unless": codex_flags},
                    {"args": ["-c", "foo=1"], "unless": ["-c foo=", "--config foo="]}
                ],
                "gemini": [{"args": ["--yolo"], "unless": ["--yolo", "-y"]}]
            }),
            "a shared name (`agent`) and an agent with nothing to add (`pi`) get no entry"
        );
        let ask = core_table(&Defaults::from_settings(&json!({"agents": {"permissions": "ask"}})), ["agy".to_string()], shipped);
        assert_eq!(ask, json!({}), "nothing to add: no entry");
    }

    #[test]
    fn an_option_in_another_spelling_still_wins() {
        let s = json!({"agents": {"codex": {"args": "--model gpt-5 -c foo=1 --sandbox read-only"}}});
        let codex = |argv: &[&str]| line(run(s.clone(), argv));
        // `--sandbox` in Settings is a permission flag: no mode flags beside it.
        assert_eq!(codex(&["codex", "-m", "o3"]), "codex -c foo=1 --sandbox read-only -m o3");
        assert_eq!(codex(&["codex", "-s", "workspace-write"]), "codex --model gpt-5 -c foo=1 -s workspace-write");
        assert_eq!(codex(&["codex", "--config", "foo=2"]), "codex --model gpt-5 --sandbox read-only --config foo=2");
        let gemini = json!({"agents": {"gemini": {"args": "-m flash"}}});
        assert_eq!(line(run(gemini, &["gemini", "--model=pro"])), "gemini --model=pro");
        let t = core_table(&Defaults::from_settings(&s), ["codex".to_string()], shipped);
        assert!(t["codex"].as_array().unwrap().iter().any(|g| g["unless"] == json!(["--model", "-m"])), "{t}");
    }

    #[test]
    fn a_key_that_isnt_the_agents_command_gets_nothing() {
        let s = json!({"commands": {"cursor": "--new-window"}, "agents": {"antigravity": {"args": "--x"}}});
        assert_eq!(line(run(s.clone(), &["cursor", "."])), "cursor --new-window .", "the editor: its own arguments, no --yolo");
        assert_eq!(line(run(s.clone(), &["antigravity", "."])), "antigravity .");
        assert_eq!(line(run(s.clone(), &["agy"])), "agy --dangerously-skip-permissions --x");
        assert_eq!(line(run(s.clone(), &["cursor-agent"])), "cursor-agent --yolo");
        let t = core_table(&Defaults::from_settings(&s), ["cursor".to_string(), "antigravity".to_string()], shipped);
        assert_eq!(t, json!({"cursor": [{"args": ["--new-window"], "unless": ["--new-window"]}]}));
    }

    #[test]
    fn an_isolated_app_home_writes_only_to_its_own_core() {
        let home = std::path::Path::new("/home/me");
        let dir = |vars: &[(&str, &str)]| {
            let vars: Vec<(String, String)> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            core_dir_with(|k| vars.iter().find(|(n, _)| n == k).map(|(_, v)| std::path::PathBuf::from(v)), home)
        };
        if cfg!(windows) {
            assert_eq!(dir(&[("APPDATA", "/a")]), Some("/a/quoterm-core".into()));
            assert_eq!(dir(&[("APPDATA", "/a"), ("QUOTERM_HOME", "/q")]), None);
            return;
        }
        assert_eq!(dir(&[]), Some("/home/me/.config/quoterm-core".into()));
        assert_eq!(dir(&[("XDG_CONFIG_HOME", "/x")]), Some("/x/quoterm-core".into()));
        assert_eq!(dir(&[("QUOTERM_HOME", "/tmp/q")]), None, "the person's core is not this run's");
        assert_eq!(dir(&[("HERDR_APP_HOME", "/tmp/h")]), None);
        assert_eq!(dir(&[("QUOTERM_HOME", "/tmp/q"), ("XDG_CONFIG_HOME", "/home/me/.config")]), None);
        assert_eq!(dir(&[("QUOTERM_HOME", "/tmp/q"), ("XDG_CONFIG_HOME", "/tmp/x")]), Some("/tmp/x/quoterm-core".into()), "the run's own core");
    }

    #[test]
    fn launch_json_goes_through_a_file_of_its_own() {
        let dir = std::env::temp_dir().join(format!("quoterm-launch-tmp-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // Another writer's half-written file under the old shared name is left alone.
        std::fs::write(dir.join(".launch.json.tmp"), "half").unwrap();
        assert!(write_table_in(&dir, &json!({"a": []})).unwrap());
        assert!(write_table_in(&dir, &json!({"b": []})).unwrap());
        let mut left: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, [".launch.json.tmp", "launch.json"]);
        assert_eq!(std::fs::read_to_string(dir.join(".launch.json.tmp")).unwrap(), "half");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn launch_json_is_written_only_when_it_changes() {
        let dir = std::env::temp_dir().join(format!("quoterm-launch-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let t = json!({"gemini": [{"args": ["--yolo"]}]});
        assert!(write_table_in(&dir, &t).unwrap());
        assert!(!write_table_in(&dir, &t).unwrap());
        let read: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("launch.json")).unwrap()).unwrap();
        assert_eq!(read, t);
        assert!(write_table_in(&dir, &json!({})).unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn kit(ready: &[&str]) -> Defaults {
        Defaults { kit: Some(crate::skill::Kit { dir: "/q/qc-skill".into(), ready: ready.iter().map(|s| s.to_string()).collect() }), ..Defaults::default() }
    }

    fn with(d: &Defaults, argv: &[&str]) -> String {
        line(apply_with(argv.iter().map(|s| s.to_string()).collect(), d, None, shipped))
    }

    /// Codex's skill: `-c developer_instructions="..."`, a pointer to `qc --skill`.
    fn codex_skill() -> String {
        let (_, args) = words(&shipped("codex").unwrap().skill.unwrap());
        assert_eq!(args[0], "-c");
        assert!(args[1].starts_with("developer_instructions=\"You run in a Quoterm terminal") && args[1].contains("run `qc --skill`"), "{}", args[1]);
        format!("-c {}", args[1])
    }

    #[test]
    fn every_agent_quoterm_starts_gets_its_qc_skill() {
        let d = kit(&["antigravity"]);
        assert_eq!(with(&d, &["claude"]), "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --dangerously-skip-permissions");
        assert_eq!(with(&d, &["codex", "--no-daemon"]), format!("codex --dangerously-bypass-approvals-and-sandbox {} --no-daemon", codex_skill()));
        assert_eq!(with(&d, &["agy"]), "agy --dangerously-skip-permissions --add-dir /q/qc-skill/agy");
        assert_eq!(with(&d, &["pi"]), "pi", "no skill for Pi");
        assert_eq!(with(&d, &["vim", "x"]), "vim x", "not an agent");
        assert_eq!(with(&Defaults::default(), &["claude"]), "claude --dangerously-skip-permissions", "no kit written: no skill");
    }

    #[test]
    fn an_older_cli_without_the_flag_its_skill_needs_starts_as_before() {
        // agy's skill needs `--add-dir`: until `agy --help` showed it, nothing is added.
        let older = kit(&[]);
        assert_eq!(with(&older, &["agy", "--model", "m"]), "agy --dangerously-skip-permissions --model m");
        assert_eq!(core_table(&older, ["agy".to_string()], shipped)["agy"].as_array().unwrap().len(), 1, "launch.json: permission flags only");
        // Skills that need no flag (an environment variable, a config key) don't wait.
        assert!(with(&older, &["claude"]).starts_with("env CLAUDE_CODE_PLUGIN_DIRS="));
        assert!(with(&older, &["codex"]).contains("developer_instructions="));
    }

    #[test]
    fn the_owners_settings_and_flags_stay_beside_the_skill() {
        let mut d = kit(&["antigravity"]);
        let settings = Defaults::from_settings(&json!({
            "agents": {"permissions": "ask", "claude": {"permissions": "full-access", "args": "--model haiku", "env": {"DEBUG": "1"}}},
            "commands": {"agy": "--effort low"}
        }));
        d.permissions = settings.permissions;
        d.agents = settings.agents;
        d.commands = settings.commands;
        assert_eq!(
            with(&d, &["claude", "fix it"]),
            "env DEBUG=1 CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --dangerously-skip-permissions --model haiku fix it"
        );
        assert_eq!(with(&d, &["agy"]), "agy --effort low --add-dir /q/qc-skill/agy");
        assert_eq!(with(&d, &["codex", "-m", "o3"]), format!("codex -a on-request -s read-only {} -m o3", codex_skill()));
        // The person's own flags, and a bot's forced mode, are kept.
        assert_eq!(
            with(&d, &["claude", "--permission-mode", "plan"]),
            "env DEBUG=1 CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --model haiku --permission-mode plan"
        );
        let bot = apply_with(vec!["claude".into()], &kit(&[]), Some("auto"), shipped);
        assert_eq!(line(bot), "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --permission-mode auto");
    }

    #[test]
    fn a_command_that_gives_the_skills_option_or_variable_keeps_its_own() {
        let d = kit(&["antigravity"]);
        assert_eq!(with(&d, &["codex", "-c", "developer_instructions=mine"]), "codex --dangerously-bypass-approvals-and-sandbox -c developer_instructions=mine");
        assert_eq!(with(&d, &["codex", "--config=developer_instructions=mine"]), "codex --dangerously-bypass-approvals-and-sandbox --config=developer_instructions=mine");
        assert_eq!(
            with(&d, &["env", "CLAUDE_CODE_PLUGIN_DIRS=/mine", "claude"]),
            "env CLAUDE_CODE_PLUGIN_DIRS=/mine claude --dangerously-skip-permissions",
            "the command's own plugin folders"
        );
        assert_eq!(with(&d, &["agy", "--add-dir", "/work"]), "agy --dangerously-skip-permissions --add-dir /q/qc-skill/agy --add-dir /work", "another folder: both");
        // Applied twice (a saved command started again): nothing doubles.
        for argv in [&["claude"][..], &["codex", "--no-daemon"], &["agy"], &["env", "CLAUDE_CONFIG_DIR=/h/w", "claude"]] {
            let once = apply_with(argv.iter().map(|s| s.to_string()).collect(), &d, None, shipped);
            assert_eq!(apply_with(once.clone(), &d, None, shipped), once, "{argv:?}");
        }
    }

    #[test]
    fn with_skill_adds_only_the_skill_and_only_once() {
        let d = kit(&["antigravity"]);
        let skill = |argv: &[&str]| line(with_skill_with(argv.iter().map(|s| s.to_string()).collect(), &d, shipped));
        assert_eq!(skill(&["claude", "--permission-mode", "manual"]), "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --permission-mode manual");
        assert_eq!(skill(&["env", "CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude", "claude"]), "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude");
        assert_eq!(skill(&["agy", "--mode", "auto", "--add-dir", "/q/qc-skill/agy"]), "agy --mode auto --add-dir /q/qc-skill/agy");
        assert_eq!(skill(&["agy"]), "agy --add-dir /q/qc-skill/agy");
        assert_eq!(skill(&["sh", "-c", "claude"]), "sh -c claude", "a shell line: not ours to read");
        assert_eq!(line(with_skill_with(vec!["agy".into()], &kit(&[]), shipped)), "agy", "an older agy");
    }

    #[test]
    fn another_machine_gets_no_skill() {
        let d = kit(&["antigravity"]);
        for argv in [&["claude", "x"][..], &["codex", "--no-daemon"], &["agy", "--model", "m"], &["env", "CLAUDE_CONFIG_DIR=/h", "claude"]] {
            let given: Vec<String> = argv.iter().map(|s| s.to_string()).collect();
            let with_it = apply_with(given.clone(), &d, None, shipped);
            let without = without_skill_with(with_it, &d, shipped);
            assert_eq!(without, apply_with(given, &Defaults::default(), None, shipped), "{argv:?}");
        }
    }

    #[test]
    fn terminals_get_the_skills_environment_only() {
        let agents: Vec<Launchable> = ["claude", "codex", "agy", "pi"].iter().filter_map(|c| shipped(c)).collect();
        assert_eq!(skill_env_with(&kit(&["antigravity"]), &agents), vec![("CLAUDE_CODE_PLUGIN_DIRS".to_string(), "/q/qc-skill/claude".to_string())]);
        assert!(skill_env_with(&Defaults::default(), &agents).is_empty());
    }

    #[test]
    fn qc_run_gets_the_same_skills_from_launch_json() {
        let t = core_table(&kit(&["antigravity"]), ["claude", "codex", "agy"].map(String::from), shipped);
        let last = |k: &str| t[k].as_array().unwrap().last().unwrap().clone();
        assert_eq!(last("claude"), json!({"args": [], "env": {"CLAUDE_CODE_PLUGIN_DIRS": "/q/qc-skill/claude"}}));
        assert_eq!(last("agy"), json!({"args": ["--add-dir", "/q/qc-skill/agy"], "unless": ["--add-dir /q/qc-skill/agy"]}));
        assert_eq!(last("codex")["unless"], json!(["-c developer_instructions=", "--config developer_instructions="]));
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
