//! QUOTERM: Settings → Accounts. Who each CLI is signed in to, its plan and
//! every limit window, from the limits mod's shared readings.
use super::*;

const CLAUDE_EMAIL: &str = "person@example.com";
const CODEX_EMAIL: &str = "codex-person@example.com";
const HELPERS: &str = "/fixture/app/mods/limits/helpers/";
// QUOTERM: the page's own script making and checking an added account's folder.
const FOLDER_SCRIPT: &str = "/fixture/app/frame/settings/accounts/account-folder.sh";

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

fn accounts_values() -> BTreeMap<String, Value> {
    let mut p = props();
    p["section"] = json!("accounts");
    fixture(true, p, updates("current", "current"))
}

fn report(status: &str, message: Option<&str>, plan: Option<&str>, observed: i64, windows: Value) -> Value {
    json!({"status":status, "message":message, "plan":plan, "observedAt":observed, "source":"fixture", "windows":windows})
}

fn window(id: &str, long: &str, percent: i64, resets_at: i64, duration: i64) -> Value {
    json!({"id":id, "short":id, "long":long, "percent":percent, "resetsAt":resets_at, "durationSec":duration})
}

fn claude_windows(now: i64) -> Value {
    json!([
        window("session", "5-hour", 34, now + 2 * 3600 + 10 * 60 + 30, 5 * 3600),
        window("weekly_all", "Weekly", 4, now + 6 * 86400 + 2 * 3600 + 30, 7 * 86400),
        window("weekly_scoped:Fable", "Weekly · Fable", 0, now + 6 * 86400 + 2 * 3600 + 30, 7 * 86400),
    ])
}

fn codex_windows(now: i64) -> Value {
    json!([window("codex:primary", "5-hour", 10, now + 3600 + 30, 300 * 60), window("codex:secondary", "Weekly", 93, now + 3 * 86400 + 30, 10080 * 60)])
}

fn agy_windows(now: i64) -> Value {
    json!([
        window("gemini-5h", "5-hour", 12, now + 4 * 3600 + 30, 5 * 3600),
        window("gemini-weekly", "Weekly", 60, now + 4 * 86400 + 30, 7 * 86400),
        window("3p-5h", "5-hour · others", 0, 0, 5 * 3600),
        // How the limits mod writes an unused window now: no reset, `notStarted`.
        json!({"id":"3p-weekly", "short":"3p-weekly", "long":"Weekly · others", "percent":0, "resetsAt":null, "durationSec":7 * 86400, "notStarted":true}),
    ])
}

fn good(report: Value) -> Value {
    json!({"report":report.clone(), "lastGood":report, "installed":true})
}

fn claude_file(signed_in: bool) -> Value {
    let account = json!({"emailAddress":CLAUDE_EMAIL, "displayName":"Pat Person", "organizationName":"Pat's Org", "accountUuid":"uuid-not-shown"});
    let mut file = json!({"numStartups": 3, "primaryApiKey": "sk-ant-not-shown", "projects": {}});
    if signed_in {
        file["oauthAccount"] = account;
    }
    json!(file.to_string())
}

fn codex_account(signed_in: bool) -> Value {
    let account = if signed_in { json!({"type":"chatgpt", "email":CODEX_EMAIL, "planType":"plus", "workspaceName":null}) } else { Value::Null };
    let line = json!({"id":3, "result":{"account":account, "userId":"user-not-shown", "requiresOpenaiAuth":true}});
    json!({"code":0, "stdout":format!("{line}\n"), "stderr":""})
}

const MISSING: fn() -> Value = || json!({"code":127, "stdout":"", "stderr":""});

struct Run {
    tree: String,
    shared: BTreeMap<String, Value>,
    helpers: Vec<String>,
    unexpected: Vec<String>,
    store: String,
}

/// Opens Settings on `values`, lets what it starts finish, then describes it.
/// `files` answers readTextFile; `execs` answers each limits helper by name,
/// or by its name and arguments ("codex-account.sh /dir") when given so.
fn opened(cx: &mut TestAppContext, staged: &Staged, mut values: BTreeMap<String, Value>, files: BTreeMap<String, Value>, execs: BTreeMap<&'static str, Value>) -> Run {
    let calls = Rc::new(RefCell::new(Calls::default()));
    if let Some(Value::Object(seed)) = values.remove("shared") {
        calls.borrow_mut().shared = seed.into_iter().collect();
    }
    let helpers = Rc::new(RefCell::new(Vec::<String>::new()));
    let unexpected = Rc::new(RefCell::new(Vec::<String>::new()));
    let (missed, log) = (unexpected.clone(), helpers.clone());
    let read = move |a: &herdr_shell::HostArguments| {
        let path = a.string(0)?;
        // No settings.json, and no accounts added (accounts.json) unless a test gives one.
        let reply = match files.get(path) {
            Some(v) => Some(v.clone()),
            None if path == "/fixture/app/settings.json" || path == "/fixture/app/accounts.json" => Some(Value::Null),
            None => None,
        };
        let result = reply.map(|v| to_host(&v)).ok_or_else(|| {
            missed.borrow_mut().push(format!("read {path}"));
            HostError::new(format!("unexpected read {path}"))
        });
        Ok(std::future::ready(result))
    };
    let missed = unexpected.clone();
    let exec = move |a: &herdr_shell::HostArguments| {
        let args = a.get(1).map(from_host).unwrap_or(Value::Null);
        let script = args.get(0).and_then(Value::as_str).unwrap_or("").to_owned();
        let name = script.strip_prefix(HELPERS).map(str::to_owned).or_else(|| (script == FOLDER_SCRIPT).then(|| "account-folder.sh".to_owned()));
        let rest: Vec<&str> = args.as_array().map(|a| a.iter().skip(1).filter_map(Value::as_str).collect()).unwrap_or_default();
        let reply = match (a.string(0)?, &name) {
            ("sh", Some(name)) => execs.get(format!("{name} {}", rest.join(" ")).as_str()).or_else(|| execs.get(name.as_str())).cloned(),
            _ => None,
        };
        if let Some(name) = &name {
            log.borrow_mut().push(name.clone());
        }
        let result = reply.map(|v| to_host(&v)).ok_or_else(|| {
            missed.borrow_mut().push(format!("exec {args}"));
            HostError::new(format!("unexpected exec {args}"))
        });
        Ok(std::future::ready(result))
    };
    let herdr = module(values, calls.clone()).async_function("readTextFile", read).async_function("exec", exec);
    let store = staged.0.join(format!("store-accounts-{}.json", now()));
    let policy = Policy::new()
        .with_storage_path(store.clone())
        .with_capabilities(Capabilities::new().storage(true).read_roots([staged.0.clone()]))
        .with_host_module(herdr)
        .unwrap();
    let window = cx.add_window(|_, _| Empty);
    let mut session = window
        .update(cx, |_, window, cx| DescriptionSession::load(ShellRuntime::new_isolated().unwrap(), staged.0.join("frame/settings"), policy, window, cx).unwrap())
        .unwrap();
    window.update(cx, |_, window, cx| session.describe(window, cx).unwrap()).unwrap();
    cx.run_until_parked();
    let tree = window.update(cx, |_, window, cx| session.describe(window, cx).unwrap()).unwrap();
    window.update(cx, |_, window, _| window.remove_window()).unwrap();
    cx.run_until_parked();
    let unexpected = [calls.borrow().unexpected.clone(), unexpected.borrow().clone()].concat();
    let shared = calls.borrow().shared.clone();
    let helpers = helpers.borrow().clone();
    Run { tree, shared, helpers, unexpected, store: std::fs::read_to_string(&store).unwrap_or_default() }
}

#[gpui::test]
fn accounts_is_a_settings_section(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    // Another section is shown: the page reads nothing until it opens.
    let tree = describe(cx, &staged, "frame/settings", true, props(), updates("current", "current"), None).unwrap();
    assert!(tree.contains("st-s-accounts") && tree.contains("frame/settings/users.svg"), "{tree}");
    assert!(!tree.contains("st-acc-refresh"), "{tree}");
    // Opened by app.settings {section:"accounts"}, before any reading.
    let tree = describe_with_values(cx, &staged, "frame/settings", accounts_values(), None).unwrap();
    for id in ["st-s-accounts", "st-acc-refresh", "st-acc-group-claude", "st-acc-group-codex", "st-acc-group-agy", "st-acc-claude", "st-acc-codex", "st-acc-agy"] {
        assert!(tree.contains(id), "{id}: {tree}");
    }
    assert!(crate::commands::find("app.settings").unwrap().about.contains("accounts"));
}

#[gpui::test]
fn accounts_show_readings_straight_from_shared_state(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": good(report("ok", None, Some("max"), now, claude_windows(now))),
        "codex": good(report("ok", None, Some("plus"), now, codex_windows(now))),
        "agy": good(report("ok", None, None, now, agy_windows(now))),
    }}));
    let tree = describe_with_values(cx, &staged, "frame/settings", values, None).unwrap();
    for text in ["Max", "Plus", "5-hour", "Weekly · Fable", "34%", "93%", "resets in 2h 10m", "resets in 6d 2h", "Weekly · others", "Updated just now", "st-acc-fill-claude-session", "st-acc-fill-codex-codex:secondary", "st-acc-fill-agy-gemini-weekly"] {
        assert!(tree.contains(text), "{text}: {tree}");
    }
    // agy's unused windows, both as older readings (reset at the epoch) and
    // as the mod writes them now (`notStarted`, no reset).
    assert_eq!(tree.matches("not started").count(), 2, "{tree}");
    // The fills grow in from empty, as on the bar.
    let fill = tree.lines().find(|l| l.contains("st-acc-fill-claude-session")).unwrap();
    assert!(fill.contains("transition") && fill.contains("from"), "{fill}");
}

#[gpui::test]
fn accounts_show_each_cli_signed_in_with_its_readings(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": good(report("ok", None, Some("max"), now, claude_windows(now))),
        "codex": good(report("ok", None, Some("plus"), now, codex_windows(now))),
        "agy": good(report("ok", None, None, now, agy_windows(now))),
    }}));
    let run = opened(cx, &staged, values, BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true))]), BTreeMap::from([("codex-account.sh", codex_account(true))]));
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert_eq!(run.helpers, ["codex-account.sh"], "fresh readings are not read again on open");
    for text in [CLAUDE_EMAIL, "Pat Person · Pat's Org", CODEX_EMAIL, "ChatGPT", "Signed in", "Max", "Plus", "34%", "resets in 2h 10m", "Weekly · Fable", "not started"] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }
    for id in ["st-acc-default-claude", "st-acc-default-codex", "st-acc-default-agy"] {
        assert!(run.tree.contains(id), "{id}: {}", run.tree);
    }
    assert!(!run.tree.contains("sk-ant") && !run.tree.contains("uuid-not-shown"), "{}", run.tree);
}

#[gpui::test]
fn accounts_say_when_a_cli_is_missing(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let missing = json!({"report":null, "lastGood":null, "installed":false});
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {"claude": missing, "codex": missing, "agy": missing}}));
    let execs = BTreeMap::from([("claude-usage.sh", MISSING()), ("codex-limits.sh", MISSING()), ("agy-limits.sh", MISSING()), ("codex-account.sh", MISSING())]);
    let run = opened(cx, &staged, values, BTreeMap::from([("/fixture/.claude.json".into(), Value::Null)]), execs);
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    for text in ["Claude Code isn't installed", "the Codex CLI isn't installed", "agy isn't installed", "Install Claude Code (claude), then refresh."] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }
    assert!(!run.tree.contains("st-acc-default-"), "{}", run.tree);
    let st = &run.shared["quoterm.limits.state"];
    for id in ["claude", "codex", "agy"] {
        assert_eq!(st[id]["installed"], json!(false), "{st}");
    }
}

#[gpui::test]
fn accounts_say_when_a_cli_is_signed_out(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let failed = |message: &str| json!({"report":report("error", Some(message), None, now, json!([])), "lastGood":null, "installed":true});
    let mut agy = report("unavailable", Some("Sign in to agy to see its limits"), None, now, json!([]));
    agy["problem"] = json!("signed-out");
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": failed("Not logged in"),
        "codex": failed("Codex app-server didn't answer"),
        "agy": {"report":agy, "lastGood":null, "installed":true},
    }}));
    let run = opened(cx, &staged, values, BTreeMap::from([("/fixture/.claude.json".into(), claude_file(false))]), BTreeMap::from([("codex-account.sh", codex_account(false))]));
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert_eq!(run.tree.matches("Not signed in").count(), 3, "{}", run.tree);
    for text in ["sign in with /login", "Run codex login", "Run agy in a terminal to sign in"] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }
    assert!(!run.tree.contains("st-acc-default-"), "{}", run.tree);
}

#[gpui::test]
fn accounts_show_errors_beside_the_last_reading(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let failing = |message: &str, plan: Option<&str>, windows: Value| {
        json!({"report":report("error", Some(message), None, now, json!([])), "lastGood":report("ok", None, plan, now - 2 * 3600, windows), "installed":true})
    };
    let mut agy = failing("agy couldn't reach Antigravity", None, agy_windows(now));
    agy["report"]["problem"] = json!("unreachable");
    let mut old = report("unavailable", Some("Needs agy 1.1.11 or newer"), None, now, json!([]));
    old["problem"] = json!("old-version");
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": failing("claude CLI could not read usage", Some("max"), claude_windows(now)),
        "codex": failing("Codex app-server didn't answer", Some("plus"), codex_windows(now)),
        "agy": agy,
    }}));
    let files = BTreeMap::from([("/fixture/.claude.json".to_owned(), claude_file(true))]);
    let run = opened(cx, &staged, values, files.clone(), BTreeMap::from([("codex-account.sh", codex_account(true))]));
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    for text in ["claude CLI could not read usage", "Codex app-server didn't answer", "agy couldn't reach Antigravity", CLAUDE_EMAIL, "Max", "34%"] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }
    assert_eq!(run.tree.matches("Last reading 2 h ago").count(), 3, "{}", run.tree);

    // An agy too old to report its usage.
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {"agy": {"report":old, "lastGood":null, "installed":true},
        "claude": good(report("ok", None, Some("max"), now, claude_windows(now))), "codex": good(report("ok", None, Some("plus"), now, codex_windows(now)))}}));
    let run = opened(cx, &staged, values, files, BTreeMap::from([("codex-account.sh", codex_account(true))]));
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.tree.contains("Needs agy 1.1.11 or newer") && run.tree.contains("agy update"), "{}", run.tree);
}

/// Without the limits mod in the layout, the page reads each CLI itself, once,
/// into the mod's own state; who is signed in never reaches shared state.
#[gpui::test]
fn accounts_read_the_clis_themselves_and_keep_emails_on_the_page(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let fixture = |name: &str| {
        let text = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mods/limits/fixtures").join(name)).unwrap();
        serde_json::from_str::<Value>(&text).unwrap().to_string()
    };
    let ok = |stdout: String| json!({"code":0, "stdout":format!("{stdout}\n"), "stderr":""});
    let execs = BTreeMap::from([
        ("claude-usage.sh", ok(fixture("claude-get-usage.max.json"))),
        ("codex-limits.sh", ok(fixture("codex-app-server.plus.json"))),
        ("agy-limits.sh", ok(fixture("agy-usage.json"))),
        ("codex-account.sh", codex_account(true)),
    ]);
    let run = opened(cx, &staged, accounts_values(), BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true))]), execs);
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    let mut helpers = run.helpers.clone();
    helpers.sort();
    assert_eq!(helpers, ["agy-limits.sh", "claude-usage.sh", "codex-account.sh", "codex-limits.sh"]);
    assert!(run.tree.contains(CLAUDE_EMAIL) && run.tree.contains(CODEX_EMAIL), "{}", run.tree);
    let st = &run.shared["quoterm.limits.state"];
    for id in ["claude", "codex", "agy"] {
        assert_eq!(st[id]["report"]["status"], json!("ok"), "{id}: {st}");
    }
    let saved = serde_json::to_string(&run.shared).unwrap();
    for secret in [CLAUDE_EMAIL, CODEX_EMAIL, "Pat Person", "Pat's Org", "uuid-not-shown", "sk-ant", "user-not-shown", "00000000-0000-0000-0000-000000000000", "accountId", "token"] {
        assert!(!saved.contains(secret), "{secret} in shared state: {saved}");
        assert!(!run.store.contains(secret), "{secret} in storage: {}", run.store);
    }
    assert!(!run.shared.contains_key("quoterm.limits.refresh"), "nobody else reads: {saved}");
}

/// With the limits mod in the layout, opening asks it for a new reading
/// through its refresh key; the page runs only what the mod doesn't read.
#[gpui::test]
fn accounts_ask_the_limits_mod_when_it_is_in_the_layout(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    // The shipped mod, and the copy Herdr makes of it when the person edited it.
    for name in ["limits", "limits-edited"] {
        let old = now() - 3600;
        let mut values = accounts_values();
        values.insert("layout".into(), json!({"children":[{"id":"status","type":"block","content":{"mod":name,"props":{"border":false}}}]}));
        values.insert("shared".into(), json!({
            "quoterm.limits.state": {
                "claude": good(report("ok", None, Some("max"), old, claude_windows(old))),
                "codex": good(report("ok", None, Some("plus"), old, codex_windows(old))),
                "agy": good(report("ok", None, None, old, agy_windows(old))),
            },
            "quoterm.limits.prefs": {"hidden":["agy"], "panelHidden":["agy"]},
        }));
        let execs = BTreeMap::from([("codex-account.sh", codex_account(true)), ("agy-limits.sh", MISSING())]);
        let run = opened(cx, &staged, values, BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true))]), execs);
        assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
        let mut helpers = run.helpers.clone();
        helpers.sort();
        assert_eq!(helpers, ["agy-limits.sh", "codex-account.sh"], "{name} reads Claude and Codex");
        assert!(run.shared.get("quoterm.limits.refresh").and_then(Value::as_f64).is_some(), "{name}: {:?}", run.shared);
        assert_eq!(run.shared["quoterm.limits.state"]["agy"]["installed"], json!(false));
    }
}

const WORK_DIR: &str = "/fixture/.local/share/quoterm/accounts/claude/work";

fn registry(default: Option<&str>) -> Value {
    let defaults = default.map(|id| json!({"claude": id})).unwrap_or_else(|| json!({}));
    json!({"version":1, "accounts":[{"id":"claude-work", "provider":"claude", "name":"Work", "configDir":WORK_DIR, "hidden":false}], "defaults":defaults})
}

/// Two Claude accounts from accounts.json: the CLI's own login signed in, the
/// added one not yet. Each can start Claude; the added one signs in or hides;
/// the page says history stays apart, and mirrors the registry (no emails) for
/// the bar and the New menu.
#[gpui::test]
fn accounts_list_each_claude_account_with_what_it_can_do(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": good(report("ok", None, Some("max"), now, claude_windows(now))),
        "claude-work": {"report":report("error", Some("Not logged in"), None, now, json!([])), "lastGood":null, "installed":true},
        "codex": good(report("ok", None, Some("plus"), now, codex_windows(now))),
        "agy": good(report("ok", None, None, now, agy_windows(now))),
    }}));
    let files = BTreeMap::from([
        ("/fixture/.claude.json".into(), claude_file(true)),
        (format!("{WORK_DIR}/.claude.json"), Value::Null),
        ("/fixture/app/accounts.json".into(), json!(registry(None).to_string())),
    ]);
    let run = opened(cx, &staged, values, files, BTreeMap::from([("codex-account.sh", codex_account(true)), ("account-folder.sh", linked())]));
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    for id in [
        "st-acc-claude", "st-acc-claude-work", "st-acc-default-claude", "st-acc-start-claude", "st-acc-start-claude-work",
        "st-acc-make-default-claude-work", "st-acc-signin-claude-work", "st-acc-hide-claude-work", "st-acc-add-claude", "st-acc-sharing-claude",
    ] {
        assert!(run.tree.contains(id), "{id}: {}", run.tree);
    }
    // The CLI's own login is the default; it can be neither hidden nor signed in from here.
    for id in ["st-acc-make-default-claude\"", "st-acc-hide-claude\"", "st-acc-signin-claude\"", "st-acc-default-claude-work"] {
        assert!(!run.tree.contains(id), "{id}: {}", run.tree);
    }
    assert!(run.tree.contains("Sign in opens a tab running claude auth login"), "{}", run.tree);
    assert!(run.tree.contains("keeps its own history"), "{}", run.tree);
    assert_eq!(run.shared["quoterm.accounts"], registry(None));
    let saved = serde_json::to_string(&run.shared).unwrap();
    for secret in [CLAUDE_EMAIL, CODEX_EMAIL, "Pat Person", "uuid-not-shown", "sk-ant", "token"] {
        assert!(!saved.contains(secret), "{secret} in shared state: {saved}");
        assert!(!run.store.contains(secret), "{secret} in storage: {}", run.store);
    }

    // With the added account the default, the badge moves to it.
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {}}));
    let files = BTreeMap::from([
        ("/fixture/.claude.json".into(), claude_file(true)),
        (format!("{WORK_DIR}/.claude.json"), claude_file(true)),
        ("/fixture/app/accounts.json".into(), json!(registry(Some("claude-work")).to_string())),
    ]);
    let execs = BTreeMap::from([("codex-account.sh", codex_account(true)), ("claude-usage.sh", MISSING()), ("codex-limits.sh", MISSING()), ("agy-limits.sh", MISSING()), ("account-folder.sh", linked())]);
    let run = opened(cx, &staged, values, files, execs);
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.tree.contains("st-acc-default-claude-work") && run.tree.contains("st-acc-make-default-claude\""), "{}", run.tree);
}

/// account-folder.sh check: every shared setting linked.
fn linked() -> Value {
    json!({"code":0, "stdout":"", "stderr":""})
}

const CODEX_WORK_DIR: &str = "/fixture/.local/share/quoterm/accounts/codex/work";

fn codex_registry(default: Option<&str>) -> Value {
    let defaults = default.map(|id| json!({"codex": id})).unwrap_or_else(|| json!({}));
    json!({"version":1, "accounts":[{"id":"codex-work", "provider":"codex", "name":"Work", "configDir":CODEX_WORK_DIR, "hidden":false}], "defaults":defaults})
}

/// Two Codex accounts from accounts.json: Codex's own login signed in, the
/// added one not yet (its own CODEX_HOME asked). Each can start Codex; the
/// added one signs in with codex login, becomes the default or hides; the page
/// says history stays apart; nothing read from Codex lands in shared state.
#[gpui::test]
fn accounts_list_each_codex_account_with_what_it_can_do(cx: &mut TestAppContext) {
    cx.update(herdr_shell::init);
    let staged = Staged::new();
    let now = now();
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {
        "claude": good(report("ok", None, Some("max"), now, claude_windows(now))),
        "codex": good(report("ok", None, Some("plus"), now, codex_windows(now))),
        "agy": good(report("ok", None, None, now, agy_windows(now))),
    }}));
    let files = BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true)), ("/fixture/app/accounts.json".into(), json!(codex_registry(None).to_string()))]);
    let not_logged_in = json!({"code":0, "stdout":format!("{}\n", json!({"id":2, "error":{"message":"Not logged in"}})), "stderr":""});
    let execs = BTreeMap::from([
        ("codex-account.sh", codex_account(true)),
        ("codex-account.sh /fixture/.local/share/quoterm/accounts/codex/work", codex_account(false)),
        ("codex-limits.sh /fixture/.local/share/quoterm/accounts/codex/work", not_logged_in),
        ("account-folder.sh", linked()),
    ]);
    let run = opened(cx, &staged, values, files, execs.clone());
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.helpers.contains(&"codex-limits.sh".to_owned()), "the added account's limits are read: {:?}", run.helpers);
    for id in [
        "st-acc-codex\"", "st-acc-codex-work", "st-acc-default-codex\"", "st-acc-start-codex\"", "st-acc-start-codex-work", "st-acc-make-default-codex-work",
        "st-acc-signin-codex-work", "st-acc-hide-codex-work", "st-acc-add-codex", "st-acc-sharing-codex", "st-acc-add-claude",
    ] {
        assert!(run.tree.contains(id), "{id}: {}", run.tree);
    }
    for id in ["st-acc-make-default-codex\"", "st-acc-hide-codex\"", "st-acc-signin-codex\"", "st-acc-default-codex-work", "st-acc-links-codex-work"] {
        assert!(!run.tree.contains(id), "{id}: {}", run.tree);
    }
    for text in ["Start Codex", "Sign in opens a tab running codex login", "codex resume lists only the sessions started on it", "Not signed in", CODEX_EMAIL] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }
    assert_eq!(run.shared["quoterm.accounts"], codex_registry(None));
    let saved = serde_json::to_string(&run.shared).unwrap();
    for secret in [CLAUDE_EMAIL, CODEX_EMAIL, "Pat Person", "user-not-shown", "token"] {
        assert!(!saved.contains(secret), "{secret} in shared state: {saved}");
        assert!(!run.store.contains(secret), "{secret} in storage: {}", run.store);
    }

    // The added account the default, and its config.toml its own copy: said, with Link again.
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {}}));
    let files = BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true)), ("/fixture/app/accounts.json".into(), json!(codex_registry(Some("codex-work")).to_string()))]);
    let mut execs = execs;
    execs.extend([
        ("account-folder.sh", json!({"code":0, "stdout":"copy config.toml\nmissing prompts\n", "stderr":""})),
        ("claude-usage.sh", MISSING()),
        ("codex-limits.sh", MISSING()),
        ("agy-limits.sh", MISSING()),
    ]);
    let run = opened(cx, &staged, values, files.clone(), execs.clone());
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.tree.contains("st-acc-default-codex-work") && run.tree.contains("st-acc-make-default-codex\""), "{}", run.tree);
    for text in ["st-acc-relink-codex-work", "Not shared with ~/.codex: config.toml (its own copy), prompts (not linked)."] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }

    // Only what Link again can't fix (a folder, a taken .own): no button that does
    // nothing, but what to do by hand.
    let files = BTreeMap::from([("/fixture/.claude.json".into(), claude_file(true)), ("/fixture/app/accounts.json".into(), json!(codex_registry(None).to_string()))]);
    execs.insert("account-folder.sh", json!({"code":0, "stdout":"folder skills\ntaken AGENTS.md\n", "stderr":""}));
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {}}));
    let run = opened(cx, &staged, values, files.clone(), execs.clone());
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.tree.contains("st-acc-links-codex-work") && !run.tree.contains("st-acc-relink-codex-work"), "{}", run.tree);
    for text in [
        "Not shared with ~/.codex: skills (its own folder), AGENTS.md (its own copy).",
        "move /fixture/.local/share/quoterm/accounts/codex/work/skills somewhere else by hand, then Link again.",
        "move /fixture/.local/share/quoterm/accounts/codex/work/AGENTS.md.own away by hand, then Link again.",
    ] {
        assert!(run.tree.contains(text), "{text}: {}", run.tree);
    }

    // A folder that is ~/.codex itself (accounts.json edited by hand): said, no button.
    execs.insert("account-folder.sh", json!({"code":2, "stdout":"", "stderr":"account-folder: /fixture/.codex is /fixture/.codex or inside it: give the account a folder of its own\n"}));
    let mut values = accounts_values();
    values.insert("shared".into(), json!({"quoterm.limits.state": {}}));
    let run = opened(cx, &staged, values, files, execs);
    assert!(run.unexpected.is_empty(), "{:?}", run.unexpected);
    assert!(run.tree.contains("give the account a folder of its own") && !run.tree.contains("st-acc-relink-codex-work"), "{}", run.tree);
}

/// The page can't import the limits mod (a mod imports only its own files), so
/// it ships exact copies of the files it uses. Copy them again when this fails.
#[test]
fn accounts_copies_of_the_limits_mod_match_it() {
    const COPIES: &str = "settings/accounts/limits/";
    let copies: Vec<_> = FRAME_MODS.iter().filter(|(p, _)| p.starts_with(COPIES)).collect();
    assert!(copies.len() >= 10, "{:?}", copies.iter().map(|(p, _)| p).collect::<Vec<_>>());
    for (path, bytes) in copies {
        let original = format!("limits/{}", &path[COPIES.len()..]);
        let (_, shipped) = DEFAULT_MODS.iter().find(|(p, _)| *p == original).unwrap_or_else(|| panic!("{path} copies no {original}"));
        assert!(shipped == bytes, "defaults/frame/{path} differs from defaults/mods/{original}: copy it again");
    }
}

/// QUOTERM: the accounts registry is the app's: defaults/accounts/registry.js
/// is the canonical file, and every mod or page that reads the registry (the
/// New menu, the bots, the limits bar, Settings → Accounts) ships an exact copy,
/// since a mod imports only its own files. The copies are these paths, not any
/// file named registry.js; one elsewhere that is the registry must join them.
#[test]
fn every_copy_of_the_accounts_registry_is_the_apps() {
    const CANON: &[u8] = include_bytes!("../../../defaults/accounts/registry.js");
    const COPIES: &[&str] = &[
        "mods/new-menu/registry.js",
        "mods/bots/lib/registry.js",
        "mods/bots/avatar/registry.js",
        "mods/limits/lib/registry.js",
        "frame/settings/accounts/limits/lib/registry.js",
    ];
    let shipped: Vec<(String, &[u8])> = DEFAULT_MODS
        .iter()
        .map(|(p, b)| (format!("mods/{p}"), *b))
        .chain(FRAME_MODS.iter().map(|(p, b)| (format!("frame/{p}"), *b)))
        .collect();
    for copy in COPIES {
        let (_, bytes) = shipped.iter().find(|(p, _)| p == copy).unwrap_or_else(|| panic!("{copy} is gone"));
        assert!(*bytes == CANON, "defaults/{copy} differs from defaults/accounts/registry.js: copy the canonical file over it");
    }
    let marker = br#"REGISTRY_FILE = "accounts.json""#;
    let stray: Vec<&String> = shipped
        .iter()
        .filter(|(p, b)| p.ends_with(".js") && !COPIES.contains(&p.as_str()) && b.windows(marker.len()).any(|w| w == marker))
        .map(|(p, _)| p)
        .collect();
    assert!(stray.is_empty(), "copies of the registry outside COPIES: {stray:?}");
}
