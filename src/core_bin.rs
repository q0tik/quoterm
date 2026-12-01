//! Finding the core on this machine: Quoterm's own (`qc`, q0tik/quoterm-core)
//! or one from before its rename, `hc` (Quoterm core qt.6 and older, Herdr's
//! herdr-core). The app doesn't carry one: it uses the core people installed,
//! or installs the core's own release.
//!
//! Where it looks, in order: `core` in settings.json; this process's PATH;
//! the person's login shell's PATH (an app opened from the Dock or a
//! launcher doesn't get it); then the usual install places. In each folder
//! `qc` comes first, then the old names. A candidate counts only if
//! `--version` says `qc …` or `hc …`: some window managers ship an unrelated `hc`.

use std::path::{Path, PathBuf};
#[cfg(any(target_os = "macos", all(test, unix)))]
use std::process::Command;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

#[cfg(any(target_os = "macos", all(test, unix)))]
mod cli_link;

static BIN: Mutex<Option<PathBuf>> = Mutex::new(None);
/// What the core in [`BIN`] said to `--version` (`qc …` or `hc …`), once asked.
static NAME: Mutex<Option<String>> = Mutex::new(None);

/// Where Quoterm gets its core: the release list of q0tik/quoterm-core
/// (`core/latest.json`, `core/<v>/manifest.json`, `core/install.sh`; the
/// archives are its GitHub releases). Quoterm's core has the same address
/// built in, so `qc update` and installs on other machines use it too.
/// A macro so the setup screen can spell the install command at compile time.
macro_rules! core_feed {
    () => {
        "https://raw.githubusercontent.com/q0tik/quoterm-core/releases"
    };
}
pub(crate) use core_feed;

/// The core's releases: `QC_RELEASES_URL`, else `HERDR_RELEASES_URL` (its name before
/// the rename; tests, the prerelease channel), else [`core_feed`].
pub fn releases() -> String {
    releases_from(std::env::var("QC_RELEASES_URL").ok().filter(|u| !u.trim().is_empty()).or_else(|| std::env::var("HERDR_RELEASES_URL").ok()))
}

/// Sets an environment variable for a core command under its name and under its name
/// before the rename: a core or installer from before it reads only `HC_*` (and
/// `HERDR_RELEASES_URL`), Quoterm's renamed one `QC_*` first.
fn core_env(cmd: &mut std::process::Command, name: &str, value: impl AsRef<std::ffi::OsStr>) {
    let old = if name == "RELEASES_URL" { "HERDR_RELEASES_URL".to_owned() } else { format!("HC_{name}") };
    cmd.env(format!("QC_{name}"), value.as_ref()).env(old, value.as_ref());
}

/// The core's version without the name it gives (`qc 0.1.22-qt.7` → `0.1.22-qt.7`;
/// `hc …` from a core before the rename).
pub fn bare(version: &str) -> &str {
    let v = version.trim();
    v.strip_prefix("qc ").or_else(|| v.strip_prefix("hc ")).unwrap_or(v)
}

/// The core's command as people and agents type it: `qc`. Cores from before
/// the rename (`--version` says `hc …`) only answer to `hc`.
pub const CLI: &str = "qc";
/// The command's name before the rename.
pub const OLD_CLI: &str = "hc";

/// What a core that says `version` (its `--version`) is typed as: `hc` for a core from
/// before the rename, `qc` for every other (and when unknown: a new install is `qc`).
pub fn cli_of(version: Option<&str>) -> &'static str {
    if version.is_some_and(|v| v.trim().starts_with("hc ")) { OLD_CLI } else { CLI }
}

/// The core's command for the core the app runs, for texts people copy into a terminal.
pub fn cli() -> &'static str {
    cli_of(NAME.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_deref())
}

/// Whether `command` (a mod's `exec`, the app's own runs) means the core: `qc`, or `hc`.
pub fn is_core_command(command: &str) -> bool {
    command == CLI || command == OLD_CLI
}

fn releases_from(env: Option<String>) -> String {
    env.filter(|url| !url.trim().is_empty()).as_deref().unwrap_or(core_feed!()).trim_end_matches('/').to_owned()
}

/// Quoterm's own core releases are `X.Y.Z-qt.N`, N from 1 (the core takes
/// no `qt.0` either); anything else (Herdr's) is not.
pub fn is_quoterm_core(version: &str) -> bool {
    bare(version)
        .split_once("-qt.")
        .is_some_and(|(_, n)| !n.is_empty() && !n.starts_with('0') && n.bytes().all(|b| b.is_ascii_digit()))
}

/// What people see a core called: "Quoterm core" only for Quoterm's own
/// (`X.Y.Z-qt.N`), so Herdr's core is never passed off as Quoterm's.
pub fn core_name(version: &str) -> &'static str {
    if is_quoterm_core(version) { "Quoterm core" } else { "herdr-core" }
}

/// `qc update` for Quoterm's own core: `--version X` is at least X, and the
/// core itself checks the release's generation and that it isn't older.
fn update_args(target: Option<&str>) -> Vec<String> {
    let mut args = vec!["update".to_owned(), "--json".to_owned()];
    if let Some(target) = target {
        args.extend(["--version".to_owned(), target.to_owned()]);
    }
    args
}

/// Herdr's own core (no `-qt.N`) can't take a `-qt.N` release name and sorts
/// Quoterm's 0.1.22-qt.1 level with its 0.1.22, so it only moves to Quoterm's
/// core with `hc update --force`, which checks nothing and installs whatever
/// release list it reads. So the list it reads is one this app checked: the
/// release `want` names (else Quoterm's latest), read here once.
fn move_list(releases: &str, want: Option<&str>) -> String {
    match want.filter(|v| is_quoterm_core(v)) {
        Some(v) => format!("{releases}/core/{v}/manifest.json"),
        None => format!("{releases}/core/latest.json"),
    }
}

/// The release in `manifest` Herdr's core at `have` may move to: one of
/// Quoterm's, the one asked for, of this app's generation, never an older
/// X.Y.Z than the core runs, with a build for this machine. Its version.
fn check_move(have: &str, manifest: &serde_json::Value, want: Option<&str>, generation: u64, target: &str) -> Result<String, String> {
    let version = manifest["version"].as_str().ok_or("the release list names no version")?;
    if !is_quoterm_core(version) {
        return Err(format!("{version} is not a Quoterm core release"));
    }
    if let Some(want) = want.filter(|v| is_quoterm_core(v))
        && want != version
    {
        return Err(format!("asked for Quoterm core {want}, the list names {version}"));
    }
    let speaks = manifest["generation"].as_u64().unwrap_or(0);
    if speaks != generation {
        return Err(format!("Quoterm core {version} speaks protocol generation {speaks}; this Quoterm speaks {generation}"));
    }
    let have = bare(have);
    let numbers = crate::update::release_numbers;
    if numbers(version) < numbers(have) {
        return Err(format!("Quoterm core {version} is older than this herdr-core {have}; it stays"));
    }
    let build = &manifest["targets"][target];
    if build["url"].as_str().is_none() || build["sha256"].as_str().is_none() {
        return Err(format!("Quoterm core {version} has no build for {target}"));
    }
    Ok(version.to_owned())
}

/// A `file://` URL for a local folder, as curl reads it on every platform.
/// Every byte but unreserved ones, `/` and `:` (a drive) is percent-encoded:
/// curl refuses a raw space, `%` or `#` in a URL ("Malformed input").
fn file_url(dir: &Path) -> String {
    let path = dir.to_string_lossy().replace('\\', "/");
    let mut encoded = String::with_capacity(path.len());
    for b in path.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' | b':' => encoded.push(b as char),
            _ => encoded.push_str(&format!("%{b:02X}")),
        }
    }
    if encoded.starts_with('/') { format!("file://{encoded}") } else { format!("file:///{encoded}") }
}

/// A new folder only this user can read (0700 on Unix), made here and now:
/// never one that already existed, which someone else could have prepared.
fn private_dir(base: &Path, prefix: &str) -> std::io::Result<PathBuf> {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    for attempt in 0..100u32 {
        let dir = base.join(format!("{prefix}-{}-{nanos}-{attempt}", std::process::id()));
        let mut builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        match builder.create(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::other(format!("no free folder name for {prefix} in {}", base.display())))
}

#[cfg(target_os = "macos")]
pub fn install_cli_link() {
    if let Err(e) = std::thread::Builder::new().name("cli-link".into()).spawn(|| {
        let result = std::env::current_exe().and_then(|exe| cli_link::ensure(&crate::mods::home(), &exe));
        if let Err(e) = result {
            tracing::warn!("cannot install herdr-app CLI link: {e}");
        }
    }) {
        tracing::warn!("cannot start herdr-app CLI setup: {e}");
    }
}

/// The core the app runs (`qc` until one is found).
pub fn path() -> PathBuf {
    BIN.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone().unwrap_or_else(|| PathBuf::from(CLI))
}

/// Uses this core from now on, and puts its folder on PATH ahead of any
/// other `qc` or `hc`, so mods' `qc()` and anything the app runs find the same one.
pub fn use_core(bin: PathBuf) {
    let (bin, said) = prefer_qc(bin);
    *NAME.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = said;
    let path = std::env::var_os("PATH").unwrap_or_default();
    if let Some(joined) = path_for_core(&path, &bin, &hc_names()) {
        // SAFETY: set once at start, before other threads read the environment.
        unsafe { std::env::set_var("PATH", joined) };
    }
    *BIN.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(bin);
}

/// The renamed core answers to its old names too (`herdr-core` and `hc` are
/// links to `qc`, and say `hc …` for old updaters), so a core found by an old
/// name (settings.json, or the file `hc update` replaced) is used through the
/// `qc` beside it when that says the same version. With what the one used says.
fn prefer_qc(bin: PathBuf) -> (PathBuf, Option<String>) {
    let said = version(&bin);
    let exe = std::env::consts::EXE_SUFFIX;
    if bin.file_name().is_some_and(|n| n == format!("{CLI}{exe}").as_str()) {
        return (bin, said);
    }
    let Some(old) = said.as_deref().filter(|v| v.starts_with("hc ")) else { return (bin, said) };
    if let Some(qc) = bin.parent().map(|d| d.join(format!("{CLI}{exe}")))
        && let Some(new) = version(&qc).filter(|v| v.starts_with("qc ") && bare(v) == bare(old))
    {
        return (qc, Some(new));
    }
    (bin, said)
}

/// PATH where `qc` and `hc` find `bin`, or None if they already do. The folder goes
/// just before the first entry that may hold another `qc` or `hc`, so NixOS keeps
/// /run/wrappers/bin ahead of it.
fn path_for_core(path: &std::ffi::OsStr, bin: &Path, hc_names: &[String]) -> Option<std::ffi::OsString> {
    let dir = bin.parent()?;
    let dirs: Vec<PathBuf> = if path.is_empty() { Vec::new() } else { std::env::split_paths(path).collect() };
    // Relative entries (``, `.`) are another folder in each pane: assume an `hc` there.
    // Shells pick different names, so another folder is ours only if every `qc` and `hc` in it is the core.
    let hcs_in = |d: &Path| hc_names.iter().map(|name| d.join(name)).filter(|hc| hc.is_file()).collect::<Vec<_>>();
    let stop = dirs.iter().position(|d| d.is_relative() || !hcs_in(d).is_empty());
    if let Some(d) = stop.map(|i| &dirs[i])
        && d.is_absolute()
        && (d == dir || bin.canonicalize().is_ok_and(|core| hcs_in(d).iter().all(|hc| hc.canonicalize().is_ok_and(|hc| hc == core))))
    {
        return None;
    }
    let (before, after) = dirs.split_at(stop.unwrap_or(0));
    let others = |d: &&PathBuf| *d != dir;
    let dirs = before.iter().filter(others).map(PathBuf::as_path).chain([dir]).chain(after.iter().filter(others).map(PathBuf::as_path));
    std::env::join_paths(dirs).ok()
}

/// The file names a shell runs for `qc` and for `hc` (the core's name before the rename).
fn hc_names() -> Vec<String> {
    if cfg!(windows) { pathext_names(&std::env::var("PATHEXT").unwrap_or_default()) } else { vec![CLI.into(), OLD_CLI.into()] }
}

/// Windows shells try each PATHEXT extension, and PowerShell also runs
/// `.ps1` scripts, so an earlier `qc.cmd` or `hc.ps1` wins over our `qc.exe`.
fn pathext_names(pathext: &str) -> Vec<String> {
    let pathext = if pathext.trim().is_empty() { ".COM;.EXE;.BAT;.CMD" } else { pathext };
    let exts: Vec<String> = pathext.split(';').map(str::trim).filter(|ext| !ext.is_empty()).chain([".ps1"]).map(str::to_ascii_lowercase).collect();
    [CLI, OLD_CLI].iter().flat_map(|name| exts.iter().map(move |ext| format!("{name}{ext}"))).collect()
}

/// Finder and Dock launches don't inherit the person's shell PATH.
#[cfg(target_os = "macos")]
pub fn fill_path() {
    if std::os::unix::process::parent_id() != 1 {
        return;
    }
    let home = crate::mods::home();
    let current = std::env::var_os("PATH").unwrap_or_default();
    if let Some(path) = merged_path(login_shell_path().as_deref(), &usual_dirs(&home)[..3], &current) {
        // SAFETY: called at startup, before other threads read the environment.
        unsafe { std::env::set_var("PATH", path) };
    }
}

#[cfg(any(target_os = "macos", test))]
fn merged_path(login: Option<&std::ffi::OsStr>, usual: &[PathBuf], current: &std::ffi::OsStr) -> Option<std::ffi::OsString> {
    let mut dirs: Vec<PathBuf> = login.map(|path| dirs_on(path).collect()).unwrap_or_default();
    dirs.extend_from_slice(usual);
    dirs.extend(dirs_on(current));
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|dir| seen.insert(dir.clone()));
    std::env::join_paths(dirs).ok()
}

/// `qc X.Y.Z` (or `hc X.Y.Z` from a core before the rename) if this binary is the core and runs.
pub fn version(bin: &Path) -> Option<String> {
    let out = crate::spawn::command(bin).arg("--version").stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    (out.status.success() && (text.starts_with("qc ") || text.starts_with("hc "))).then_some(text)
}

/// The first core found, or None.
pub fn find(configured: Option<&str>) -> Option<PathBuf> {
    let home = crate::mods::home();
    let pick = |candidates: Vec<PathBuf>| candidates.into_iter().filter(|c| c.is_file()).find(|c| version(c).is_some());
    if let Some(found) = pick(configured.map(|c| vec![expand(c, &home)]).unwrap_or_default()) {
        return Some(found);
    }
    // Tests: QC_CORE_DIRS (HERDR_CORE_DIRS before the rename) replaces every place the app would look.
    if let Some(dirs) = std::env::var_os("QC_CORE_DIRS").or_else(|| std::env::var_os("HERDR_CORE_DIRS")) {
        return pick(std::env::split_paths(&dirs).flat_map(|d| names(&d)).collect());
    }
    // The quick places first; the login shell (slow) only if they have none.
    let path = std::env::var_os("PATH").unwrap_or_default();
    let quick: Vec<PathBuf> = dirs_on(&path).chain(usual_dirs(&home)).flat_map(|d| names(&d)).collect();
    pick(quick).or_else(|| pick(dirs_on(&login_shell_path()?).flat_map(|d| names(&d)).collect()))
}

fn expand(p: &str, home: &Path) -> PathBuf {
    match p.strip_prefix("~/") {
        Some(rest) => home.join(rest),
        None => PathBuf::from(p),
    }
}

/// The core's files in a folder, Quoterm's renamed core first: `qc`, then the
/// names from before the rename (`herdr-core`, its `hc` link).
fn names(dir: &Path) -> [PathBuf; 3] {
    let exe = std::env::consts::EXE_SUFFIX;
    [dir.join(format!("qc{exe}")), dir.join(format!("herdr-core{exe}")), dir.join(format!("hc{exe}"))]
}

fn dirs_on(path: &std::ffi::OsStr) -> impl Iterator<Item = PathBuf> + '_ {
    std::env::split_paths(path)
}

/// Where the core gets installed: its own installer and Herdr 1.x's
/// (~/.local/bin), Homebrew, mise, Nix, cargo.
fn usual_dirs(home: &Path) -> Vec<PathBuf> {
    if cfg!(windows) {
        let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| home.join("AppData/Local"));
        return vec![local.join("Programs/quoterm-core"), local.join("Programs/herdr-core"), home.join(".cargo/bin")];
    }
    let mut dirs = vec![
        home.join(".local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        home.join(".local/share/mise/shims"),
        home.join(".nix-profile/bin"),
        PathBuf::from("/run/current-system/sw/bin"),
        home.join(".cargo/bin"),
    ];
    if cfg!(target_os = "macos") {
        // Quoterm's core bundle (Quoterm Core.app), then the places from before the rename.
        dirs.push(home.join(".local/share/quoterm-core/current/Contents/MacOS"));
        dirs.push(home.join(".local/share/herdr-core/current/Contents/MacOS"));
        // Older installers placed the bundle directly in herdr-core.
        dirs.push(home.join(".local/share/herdr-core/Herdr Core.app/Contents/MacOS"));
    }
    dirs
}

/// The PATH the person's login shell sets up, or None if it doesn't answer quickly.
fn login_shell_path() -> Option<std::ffi::OsString> {
    if cfg!(windows) {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut child = crate::spawn::detached_command(shell)
        .args(["-lc", "printf 'herdr-path[%s]herdr-path' \"$PATH\""])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    // A slow or interactive shell profile must not hold up the app.
    let deadline = std::time::Instant::now() + Duration::from_secs(3);
    loop {
        if child.try_wait().ok()?.is_some() {
            break;
        }
        if std::time::Instant::now() > deadline {
            let _ = child.kill();
            return None;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let mut out = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take()?, &mut out).ok()?;
    login_path_answer(&out)
}

/// The PATH inside the probe's frame: a chatty profile prints around it, and a shell that
/// doesn't speak sh (nushell) answers an error, nothing, or `$PATH` literally.
fn login_path_answer(out: &str) -> Option<std::ffi::OsString> {
    let (_, rest) = out.split_once("herdr-path[")?;
    let (path, _) = rest.rsplit_once("]herdr-path")?;
    (!path.is_empty() && path != "$PATH").then(|| path.into())
}

/// Installs the core's latest release with its own installer (into
/// ~/.local/bin, or QC_INSTALL_DIR / HC_INSTALL_DIR), then finds it. Err: what went wrong.
pub fn install() -> Result<PathBuf, String> {
    let releases = releases();
    let mut cmd = if cfg!(windows) {
        let mut c = crate::spawn::command("powershell");
        c.args(["-NoProfile", "-Command", &format!("irm {releases}/core/install.ps1 | iex")]);
        c
    } else {
        let mut c = crate::spawn::command("sh");
        c.args(["-c", &format!("curl -fsSL {releases}/core/install.sh | sh")]);
        c
    };
    let out = crate::spawn::own_output(&mut cmd).map_err(|e| format!("cannot run the installer: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_owned();
        return Err(if err.is_empty() { "the installer failed".into() } else { err });
    }
    let home = crate::mods::home();
    let dir = std::env::var_os("QC_INSTALL_DIR").or_else(|| std::env::var_os("HC_INSTALL_DIR")).map(PathBuf::from).unwrap_or_else(|| {
        if cfg!(windows) {
            usual_dirs(&home).remove(0)
        } else {
            home.join(".local/bin")
        }
    });
    installed_in(&dir).ok_or_else(|| "installed, but the core doesn't run".into())
}

/// The core an installer just put in `dir`: `qc`, or `herdr-core` from an installer before the rename.
fn installed_in(dir: &Path) -> Option<PathBuf> {
    names(dir).into_iter().find(|bin| version(bin).is_some())
}

/// After an update the core may live under its new name only: a core before
/// the rename updated to Quoterm's renamed one keeps `herdr-core` and `hc`
/// as links to `qc`, but if they're gone, the app finds the core again
/// (`qc` beside the old file first). The version it says now, if any.
pub fn refind() -> Option<String> {
    let bin = path();
    let found = if version(&bin).is_some() { bin } else { bin.parent().filter(|d| d.is_absolute()).and_then(installed_in).or_else(|| find(None))? };
    // PATH stays: other threads read the environment by now, and `qc` is beside the old file.
    let (found, said) = prefer_qc(found);
    *NAME.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = said.clone();
    *BIN.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(found);
    said
}

/// Updates the core to its latest release (`qc update`: same generation only,
/// terminals kept). Ok: the version it runs now. Err: what it said, e.g.
/// "belongs to Homebrew: brew upgrade herdr-core".
pub fn update() -> Result<String, String> {
    update_to(None)
}

/// `qc update --version X`: at least X (a newer core stays). Cores before 0.1.5 lack it.
pub fn update_to(at_least: Option<&str>) -> Result<String, String> {
    let have = version(&path());
    update_from(have.as_deref(), at_least)
}

/// Brings the core at `have` to `target` (or its latest release) from
/// Quoterm's releases, whoever built the running core: Herdr's own core
/// moves to Quoterm's this way, the planned swap that keeps terminals.
pub fn update_from(have: Option<&str>, target: Option<&str>) -> Result<String, String> {
    let now = update_core_at(&path(), &releases(), have, target, &std::env::temp_dir())?;
    // A core before the rename that became Quoterm's `qc` is run as `qc` from now on.
    Ok(refind().unwrap_or(now))
}

/// The first Quoterm core that knows Quoterm's own signing certificate (it
/// checks its pin). Releases from it on are signed with that certificate on
/// macOS, which older cores refuse: Herdr's, and Quoterm's ad-hoc ones.
const FIRST_PINNED: &str = "0.1.22-qt.4";
/// The last ad-hoc Quoterm release. Herdr's own core takes it with
/// `hc update --force` and replaces its own bundle itself; nothing else may
/// replace that bundle once macOS protects it (App Management, Herdr's team).
const BRIDGE: &str = "0.1.22-qt.3";

/// One step of bringing the running core to a checked Quoterm release.
#[derive(Debug, PartialEq)]
enum Step {
    /// `hc update [--version X]`: a core that can check the release itself.
    Update(Option<String>),
    /// Herdr's core, `hc update --force` on a private list of exactly this release.
    Move(String),
    /// Quoterm's installer with `HC_VERSION` = exactly this release: the new
    /// binary checks its own signature, sha256 against the list; terminals kept.
    Install(String),
}

/// How a core at `have` gets to `target` (already checked: one of Quoterm's,
/// this generation, not older). `signed`: releases after [`BRIDGE`] are signed
/// with Quoterm's certificate (macOS), which a core before [`FIRST_PINNED`] refuses.
fn plan(have: &str, target: &str, signed: bool) -> Vec<Step> {
    let newer = crate::update::newer;
    let needs_pin = signed && newer(target, BRIDGE);
    if is_quoterm_core(have) {
        if needs_pin && newer(FIRST_PINNED, bare(have)) {
            return vec![Step::Install(target.into())];
        }
        return vec![Step::Update(Some(target.into()))];
    }
    if needs_pin { vec![Step::Move(BRIDGE.into()), Step::Install(target.into())] } else { vec![Step::Move(target.into())] }
}

/// `scratch`: where the private release list for a move is made.
fn update_core_at(hc: &Path, releases: &str, have: Option<&str>, target: Option<&str>, scratch: &Path) -> Result<String, String> {
    update_core_with(hc, releases, have, target, scratch, cfg!(target_os = "macos"))
}

fn update_core_with(
    hc: &Path,
    releases: &str,
    have: Option<&str>,
    target: Option<&str>,
    scratch: &Path,
    signed: bool,
) -> Result<String, String> {
    let Some(have) = have else { return run_update(hc, releases, &update_args(target)) };
    // Quoterm's own core that knows the pin checks releases itself.
    if is_quoterm_core(have) && !(signed && crate::update::newer(FIRST_PINNED, bare(have))) {
        return run_update(hc, releases, &update_args(target));
    }
    let (version, text) = checked_release(releases, have, target)?;
    let mut now = have.to_owned();
    for step in plan(have, &version, signed) {
        now = match step {
            Step::Update(v) => run_update(hc, releases, &update_args(v.as_deref()))?,
            Step::Move(v) if v == version => move_to_quoterm(hc, &text, &v, scratch)?,
            Step::Move(v) => {
                let (bridge, list) = checked_release(releases, &now, Some(&v))?;
                move_to_quoterm(hc, &list, &bridge, scratch)?
            }
            Step::Install(v) => install_release(hc, releases, &now, &v)?,
        };
    }
    if bare(&now) != version {
        return Err(format!("expected Quoterm core {version}, the core now says {now}"));
    }
    Ok(now)
}

/// The Quoterm release `want` names (else the latest), checked for a core at
/// `have`: its version and its list as read.
fn checked_release(releases: &str, have: &str, want: Option<&str>) -> Result<(String, String), String> {
    let list = move_list(releases, want);
    let text = crate::update::curl_text(&list)?;
    let manifest: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("{list}: {e}"))?;
    let version = check_move(have, &manifest, want, crate::hc::GENERATION, &crate::update::target())?;
    if crate::update::newer(bare(have), &version) {
        return Err(format!("Quoterm core {version} is older than this core {have}; it stays"));
    }
    Ok((version, text))
}

/// Herdr's core → exactly the Quoterm release checked here: its list is the
/// only release `hc update --force` can see (a private folder), the archive
/// is checked against the list's sha256 by hc, and the result must be it.
/// `text`: the release list exactly as [`checked_release`] read and checked it.
fn move_to_quoterm(hc: &Path, text: &str, version: &str, scratch: &Path) -> Result<String, String> {
    let pin = private_dir(scratch, "quoterm-core-move").map_err(|e| format!("{}: {e}", scratch.display()))?;
    let result = std::fs::create_dir(pin.join("core"))
        .and_then(|()| std::fs::write(pin.join("core/latest.json"), text))
        .map_err(|e| e.to_string())
        .and_then(|()| run_update(hc, &file_url(&pin), &["update".into(), "--json".into(), "--force".into()]));
    let _ = std::fs::remove_dir_all(&pin);
    let now = result?;
    if bare(&now) != version {
        return Err(format!("expected Quoterm core {version}, the core now says {now}"));
    }
    Ok(now)
}

/// A core that can't check Quoterm's signature (before [`FIRST_PINNED`]) gets
/// `version` from Quoterm's installer: `QC_VERSION` (`HC_VERSION`) pins the release list,
/// install.sh checks the archive's sha256, the new binary checks its own
/// signature and swaps it in the planned way (terminals kept).
fn install_release(hc: &Path, releases: &str, have: &str, version: &str) -> Result<String, String> {
    let mut cmd = crate::spawn::command("sh");
    cmd.args(["-c", "curl -fsSL \"$1/core/install.sh\" | sh", "sh", releases]);
    core_env(&mut cmd, "VERSION", version);
    core_env(&mut cmd, "RELEASES_URL", releases);
    // Where this core is: the installer updates it there.
    if let Some(dir) = hc.parent().filter(|d| d.is_absolute()) {
        core_env(&mut cmd, "INSTALL_DIR", dir);
    }
    let out = crate::spawn::own_output(&mut cmd).map_err(|e| format!("cannot run Quoterm's installer: {e}"))?;
    // The renamed core's installer puts `qc` beside the old file; the old name stays a link.
    let installed = self::version(hc).or_else(|| hc.parent().and_then(installed_in).and_then(|bin| self::version(&bin)));
    if !out.status.success() || installed.as_deref().map(bare) != Some(version) {
        let said = String::from_utf8_lossy(&out.stderr).trim().to_owned();
        return Err(format!(
            "this core ({have}) can't check Quoterm core {version}'s signature, and Quoterm's installer couldn't install it either{}",
            if said.is_empty() { String::new() } else { format!(": {said}") }
        ));
    }
    Ok(installed.unwrap_or_default())
}

fn run_update(hc: &Path, releases: &str, args: &[String]) -> Result<String, String> {
    let mut cmd = crate::spawn::command(hc);
    cmd.args(args);
    core_env(&mut cmd, "RELEASES_URL", releases);
    let out = crate::spawn::own_output(&mut cmd).map_err(|e| format!("cannot run {} update: {e}", cli()))?;
    let reply: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_default();
    if out.status.success() {
        let now = reply.get("now").and_then(|v| v.as_str()).unwrap_or("the latest").to_owned();
        #[cfg(target_os = "macos")]
        ensure_core_bundle(&now)?;
        return Ok(now);
    }
    let err: serde_json::Value = serde_json::from_slice(&out.stderr).unwrap_or_default();
    let message = err.pointer("/error/message").and_then(|v| v.as_str()).map(str::to_owned);
    let hint = err.pointer("/error/hint").and_then(|v| v.as_str()).map(|h| format!(" ({h})")).unwrap_or_default();
    Err(message.map(|m| m + &hint).unwrap_or_else(|| String::from_utf8_lossy(&out.stderr).trim().to_owned()))
}

#[cfg(any(target_os = "macos", all(test, unix)))]
const BUNDLE_INSTALL_SCRIPT: &str = "installer=$(curl -fsSL \"$1/core/install.sh\") && case \"$installer\" in *QC_BUNDLE_ONLY*|*HC_BUNDLE_ONLY*) printf '%s\\n' \"$installer\" | sh ;; *) exit 0 ;; esac";

#[cfg(any(target_os = "macos", all(test, unix)))]
fn bundle_completion_path(bin: &Path, home: &Path) -> bool {
    bin.starts_with(home)
        && !bin.ends_with("Contents/MacOS/herdr-core")
        && !bin.ends_with("Contents/MacOS/qc")
        && !["/Cellar/", "/nix/store/", "/mise/installs/"]
            .iter().any(|marker| bin.to_string_lossy().contains(marker))
}

#[cfg(any(target_os = "macos", all(test, unix)))]
fn bundle_completion_writable(bin: &Path) -> bool {
    bin.parent().is_some_and(|dir| {
        Command::new("/bin/sh").args(["-c", "test -w \"$1\"", "sh"]).arg(dir).status().is_ok_and(|status| status.success())
    })
}

/// Old core updaters copied only the bare executable. Finish that upgrade
/// with the current installer, which retains the complete signed app bundle.
#[cfg(target_os = "macos")]
fn ensure_core_bundle(version: &str) -> Result<(), String> {
    let bin = path();
    let resolved = bin.canonicalize().unwrap_or_else(|_| bin.clone());
    if !bundle_completion_path(&resolved, &crate::mods::home()) || !bundle_completion_writable(&resolved) {
        return Ok(());
    }
    // Never replace a contributor's build, package-manager core, or a host app.
    let official = crate::spawn::command("/usr/bin/codesign")
        .args(["--verify", "--strict", "-R", "=identifier \"dev.herdr.core\" and anchor apple generic and certificate leaf[subject.OU] = \"2W9652Q7QR\""])
        .arg(&bin).output().is_ok_and(|out| out.status.success());
    if !official {
        return Ok(());
    }
    let releases = releases();
    let mut cmd = crate::spawn::command("sh");
    cmd.args([
        "-c",
        BUNDLE_INSTALL_SCRIPT,
        "sh",
        &releases,
    ]);
    core_env(&mut cmd, "BUNDLE_ONLY", "1");
    if version.starts_with("qc ") || version.starts_with("hc ") {
        core_env(&mut cmd, "VERSION", bare(version));
    }
    if resolved.is_absolute()
        && let Some(dir) = resolved.parent()
    {
        core_env(&mut cmd, "INSTALL_DIR", dir);
    }
    let out = crate::spawn::own_output(&mut cmd).map_err(|e| format!("cannot finish core bundle installation: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_core_comes_from_quoterms_releases() {
        assert_eq!(releases_from(None), "https://raw.githubusercontent.com/q0tik/quoterm-core/releases");
        assert_eq!(releases_from(Some("".into())), core_feed!());
        assert_eq!(releases_from(Some("file:///tmp/rel/".into())), "file:///tmp/rel");
        assert!(!core_feed!().contains("herdr.dev"));
    }

    #[test]
    fn quoterm_cores_are_told_apart_by_version() {
        for ours in ["0.1.22-qt.1", "hc 0.1.22-qt.12"] {
            assert!(is_quoterm_core(ours), "{ours}");
        }
        for theirs in ["0.1.22", "hc 0.1.22", "0.1.22-rc.1", "0.1.22-qt.", "0.1.22-qt.x"] {
            assert!(!is_quoterm_core(theirs), "{theirs}");
        }
        for no_release in ["0.1.22-qt.0", "0.1.22-qt.01"] {
            assert!(!is_quoterm_core(no_release), "{no_release}: the core takes no qt.0");
        }
        assert_eq!(core_name("0.1.22-qt.2"), "Quoterm core");
        assert_eq!(core_name("0.1.22"), "herdr-core");
        assert_eq!(core_name(""), "herdr-core");
    }

    #[test]
    fn the_renamed_core_says_qc_and_one_from_before_says_hc() {
        assert_eq!(bare("qc 0.1.22-qt.7"), "0.1.22-qt.7");
        assert_eq!(bare("hc 0.1.22-qt.6\n"), "0.1.22-qt.6");
        assert_eq!(bare("0.1.22"), "0.1.22");
        assert!(is_quoterm_core("qc 0.1.22-qt.7"));
        assert_eq!(cli_of(Some("qc 0.1.22-qt.7")), "qc");
        assert_eq!(cli_of(Some("hc 0.1.22-qt.6")), "hc", "Quoterm core qt.6 and older only answer to hc");
        assert_eq!(cli_of(Some("hc 0.1.22")), "hc", "Herdr's own core");
        assert_eq!(cli_of(None), "qc", "nothing found yet: the core the app installs is qc");
        assert!(is_core_command("qc") && is_core_command("hc") && !is_core_command("herdr-core"));
    }

    /// The renamed core's installer and updater read `QC_*`; one from before the
    /// rename reads `HC_*` and `HERDR_RELEASES_URL`: the app sets both.
    #[test]
    fn core_commands_get_both_names_of_each_variable() {
        let mut cmd = std::process::Command::new("true");
        core_env(&mut cmd, "VERSION", "0.1.22-qt.7");
        core_env(&mut cmd, "RELEASES_URL", "file:///r");
        let envs: std::collections::BTreeMap<String, String> =
            cmd.get_envs().map(|(k, v)| (k.to_string_lossy().into_owned(), v.unwrap().to_string_lossy().into_owned())).collect();
        let want = [("HC_VERSION", "0.1.22-qt.7"), ("HERDR_RELEASES_URL", "file:///r"), ("QC_RELEASES_URL", "file:///r"), ("QC_VERSION", "0.1.22-qt.7")];
        assert_eq!(envs, want.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect());
        assert_eq!(releases_from(Some("file:///q/".into())), "file:///q");
    }

    #[test]
    fn quoterms_core_updates_by_release_name() {
        assert_eq!(update_args(Some("0.1.22-qt.2")).join(" "), "update --json --version 0.1.22-qt.2");
        assert_eq!(update_args(None).join(" "), "update --json");
    }

    #[test]
    fn herdrs_core_reads_the_release_it_was_offered_else_the_latest() {
        let r = "https://r.example";
        assert_eq!(move_list(r, Some("0.1.22-qt.3")), "https://r.example/core/0.1.22-qt.3/manifest.json");
        assert_eq!(move_list(r, None), "https://r.example/core/latest.json", "the setup screen asks for no version");
        assert_eq!(move_list(r, Some("0.1.20")), "https://r.example/core/latest.json", "a minimum pin is no Quoterm release");
    }

    #[test]
    fn herdrs_core_moves_only_to_a_checked_release() {
        let release = |version: &str, generation: u64| {
            serde_json::json!({"version": version, "generation": generation,
                "targets": {"linux-x86_64": {"url": "https://x/a.tar.gz", "sha256": "ab"}}})
        };
        let check = |have, m: &serde_json::Value, want| check_move(have, m, want, 1, "linux-x86_64");
        assert_eq!(check("hc 0.1.22", &release("0.1.22-qt.3", 1), None).as_deref(), Ok("0.1.22-qt.3"));
        assert_eq!(check("hc 0.1.21", &release("0.1.22-qt.3", 1), Some("0.1.22-qt.3")).as_deref(), Ok("0.1.22-qt.3"));
        assert!(check("hc 0.1.22", &release("0.1.22-qt.3", 2), None).is_err(), "another generation");
        assert!(check("hc 0.1.25", &release("0.1.22-qt.3", 1), None).is_err(), "an older X.Y.Z");
        assert!(check("hc 0.1.22", &release("0.1.22-qt.2", 1), Some("0.1.22-qt.3")).is_err(), "not the one offered");
        assert!(check("hc 0.1.22", &release("0.1.23", 1), None).is_err(), "Herdr's own release");
        assert!(check_move("hc 0.1.22", &release("0.1.22-qt.3", 1), None, 1, "macos-aarch64").is_err(), "no build here");
    }

    /// A stand-in hc: records how it was run and the release list it saw,
    /// and says it now runs that list's release (or the `--version` asked).
    #[cfg(unix)]
    fn fake_hc(dir: &Path) -> PathBuf {
        let hc = dir.join("hc");
        let script = format!(
            "#!/bin/sh\nlog='{log}'\nprintf '%s\\n' \"$*\" > \"$log/args\"\nprintf '%s\\n' \"$HERDR_RELEASES_URL\" > \"$log/url\"\n\
             case \"$HERDR_RELEASES_URL\" in file://*) curl -fsS \"$HERDR_RELEASES_URL/core/latest.json\" -o \"$log/list\" ;; esac\n\
             v=$(sed -n 's/.*\"version\": *\"\\([^\"]*\\)\".*/\\1/p' \"$log/list\" 2>/dev/null | head -1)\n\
             [ \"$3\" = --version ] && v=$4\n\
             if [ -f \"$log/pause\" ]; then echo $$ > \"$log/pid\"; sleep 2; fi\n\
             printf '{{\"now\":\"hc %s\"}}\\n' \"$v\"\n",
            log = dir.display()
        );
        std::fs::write(&hc, script).unwrap();
        std::fs::set_permissions(&hc, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        hc
    }

    /// App Management: macOS refuses an app's child the replacement of
    /// another team's core bundle, so `hc update` runs as its own
    /// responsible process, not Quoterm's (src/disclaim.rs).
    #[cfg(target_os = "macos")]
    #[test]
    fn hc_update_runs_as_its_own_responsible_process() {
        let dir = std::env::temp_dir().join(format!("quoterm-own-responsible-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let hc = fake_hc(&dir);
        std::fs::write(dir.join("pause"), "").unwrap();
        let releases = file_url(&dir);
        let run = std::thread::spawn(move || run_update(&hc, &releases, &["update".into(), "--json".into()]));
        let pid_file = dir.join("pid");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        while !pid_file.is_file() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let pid: libc::pid_t = std::fs::read_to_string(&pid_file).unwrap().trim().parse().unwrap();
        let responsible = crate::disclaim::responsible_for(pid);
        assert!(run.join().unwrap().is_ok());
        if let Some(responsible) = responsible {
            assert_eq!(responsible, pid, "hc update is charged to Quoterm (App Management would refuse it)");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn cores_that_cant_check_quoterms_certificate_get_it_from_the_installer() {
        let p = |have, target, signed| plan(have, target, signed);
        let install = |v: &str| Step::Install(v.into());
        assert_eq!(p("hc 0.1.22", "0.1.22-qt.4", true), vec![Step::Move(BRIDGE.into()), install("0.1.22-qt.4")]);
        assert_eq!(p("hc 0.1.22", "0.1.22-qt.3", true), vec![Step::Move("0.1.22-qt.3".into())], "ad-hoc: Herdr's core takes it");
        assert_eq!(p("hc 0.1.22-qt.3", "0.1.22-qt.4", true), vec![install("0.1.22-qt.4")]);
        assert_eq!(p("hc 0.1.22-qt.4", "0.1.22-qt.5", true), vec![Step::Update(Some("0.1.22-qt.5".into()))]);
        assert_eq!(p("hc 0.1.22", "0.1.22-qt.4", false), vec![Step::Move("0.1.22-qt.4".into())], "no signatures off macOS");
        assert_eq!(p("hc 0.1.22-qt.3", "0.1.22-qt.4", false), vec![Step::Update(Some("0.1.22-qt.4".into()))]);
    }

    /// A Herdr-like core that, as the real ones do, refuses a release signed
    /// with Quoterm's certificate unless it knows the pin (qt.4 on), and an
    /// installer whose new binary installs itself.
    #[cfg(unix)]
    fn signing_feed(dir: &Path) -> (PathBuf, String) {
        let generation = crate::hc::GENERATION;
        let target = crate::update::target();
        for (version, signed) in [("0.1.22-qt.3", false), ("0.1.22-qt.4", true), ("0.1.22-qt.5", true)] {
            let m = serde_json::json!({"version": version, "generation": generation, "signed": signed,
                "targets": {target.clone(): {"url": format!("https://x/{version}.tar.gz"), "sha256": "ab"}}});
            let file = dir.join(format!("releases/core/{version}/manifest.json"));
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, serde_json::to_string_pretty(&m).unwrap()).unwrap();
            if version == "0.1.22-qt.4" {
                std::fs::write(dir.join("releases/core/latest.json"), serde_json::to_string_pretty(&m).unwrap()).unwrap();
            }
        }
        let log = dir.display();
        std::fs::write(
            dir.join("releases/core/install.sh"),
            format!("echo \"install HC_VERSION=$HC_VERSION dir=$HC_INSTALL_DIR\" >> '{log}/calls'\n[ -f '{log}/installer-fails' ] && {{ echo 'hc: download failed' >&2; exit 1; }}\necho \"$HC_VERSION\" > '{log}/version'\n"),
        )
        .unwrap();
        let hc = dir.join("bin/hc");
        std::fs::create_dir_all(hc.parent().unwrap()).unwrap();
        std::fs::write(
            &hc,
            format!(
                r#"#!/bin/sh
log='{log}'
v=$(cat "$log/version")
[ "$1" = --version ] && {{ echo "hc $v"; exit 0; }}
echo "$*" >> "$log/calls"
case $v in *-qt.[4-9]|*-qt.[1-9][0-9]) pin=1 ;; *) pin=0 ;; esac
case "$*" in
  *--force*) list=$(curl -fsS "$HERDR_RELEASES_URL/core/latest.json") ;;
  *--version*) for last; do :; done; list=$(curl -fsS "$HERDR_RELEASES_URL/core/$last/manifest.json") ;;
esac
case $list in *'"signed": true'*) [ $pin = 1 ] || {{ echo '{{"error":{{"message":"invalid release signature: expected Herdr'"'"'s Developer ID signature"}}}}' >&2; exit 1; }} ;; esac
new=$(printf '%s' "$list" | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -1)
echo "$new" > "$log/version"
printf '{{"now":"hc %s"}}
' "$new"
"#
            ),
        )
        .unwrap();
        std::fs::set_permissions(&hc, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        (hc, file_url(&dir.join("releases")))
    }

    #[cfg(unix)]
    #[test]
    fn herdrs_core_and_quoterms_ad_hoc_ones_reach_a_signed_release() {
        let dir = std::env::temp_dir().join(format!("quoterm-signed-move-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (hc, releases) = signing_feed(&dir);
        let calls = || std::fs::read_to_string(dir.join("calls")).unwrap_or_default();
        let start = |v: &str| {
            std::fs::write(dir.join("version"), v).unwrap();
            let _ = std::fs::remove_file(dir.join("calls"));
        };
        let run = |have: &str, target| update_core_with(&hc, &releases, Some(have), target, &dir, true);

        // Herdr's core: it takes the ad-hoc bridge itself, the installer the signed release.
        start("0.1.22");
        assert_eq!(run("hc 0.1.22", None).as_deref(), Ok("hc 0.1.22-qt.4"), "{}", calls());
        let lines: Vec<String> = calls().lines().map(str::to_owned).collect();
        assert_eq!(lines[0], "update --json --force", "{lines:?}");
        assert!(lines[1].starts_with("install HC_VERSION=0.1.22-qt.4 dir="), "{lines:?}");

        // Quoterm's ad-hoc core: the installer, with exactly the offered release.
        start("0.1.22-qt.3");
        assert_eq!(run("hc 0.1.22-qt.3", Some("0.1.22-qt.5")).as_deref(), Ok("hc 0.1.22-qt.5"));
        assert!(calls().starts_with("install HC_VERSION=0.1.22-qt.5"), "{}", calls());

        // A core that knows the pin updates by name.
        start("0.1.22-qt.4");
        assert_eq!(run("hc 0.1.22-qt.4", Some("0.1.22-qt.5")).as_deref(), Ok("hc 0.1.22-qt.5"));
        assert_eq!(calls().trim(), "update --json --version 0.1.22-qt.5");

        // The installer fails too: a plain answer, not "invalid release signature".
        start("0.1.22-qt.3");
        std::fs::write(dir.join("installer-fails"), "").unwrap();
        let err = run("hc 0.1.22-qt.3", Some("0.1.22-qt.4")).unwrap_err();
        assert!(err.contains("can't check Quoterm core 0.1.22-qt.4's signature") && err.contains("download failed"), "{err}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Quoterm's releases with a stale latest.json (qt.2), the offered qt.3,
    /// and qt.4 of another generation.
    #[cfg(unix)]
    fn releases_dir(dir: &Path) -> String {
        let generation = crate::hc::GENERATION;
        let target = crate::update::target();
        for (path, version, generation) in [
            ("core/latest.json", "0.1.22-qt.2", generation),
            ("core/0.1.22-qt.3/manifest.json", "0.1.22-qt.3", generation),
            ("core/0.1.22-qt.4/manifest.json", "0.1.22-qt.4", generation + 1),
        ] {
            let file = dir.join("releases").join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            let m = serde_json::json!({"version": version, "generation": generation,
                "targets": {target.clone(): {"url": format!("https://x/{version}.tar.gz"), "sha256": "ab"}}});
            std::fs::write(file, serde_json::to_string_pretty(&m).unwrap()).unwrap();
        }
        file_url(&dir.join("releases"))
    }

    #[test]
    fn file_urls_survive_spaces_percents_and_hashes() {
        assert_eq!(file_url(Path::new("/tmp/a b%#c/ü")), "file:///tmp/a%20b%25%23c/%C3%BC");
        assert_eq!(file_url(Path::new("C:\\Users\\A B\\Temp")), "file:///C:/Users/A%20B/Temp");
    }

    #[cfg(unix)]
    #[test]
    fn the_private_release_list_is_a_new_folder_only_this_user_reads() {
        use std::os::unix::fs::PermissionsExt;
        let base = std::env::temp_dir().join(format!("quoterm private {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let (a, b) = (private_dir(&base, "move").unwrap(), private_dir(&base, "move").unwrap());
        assert_ne!(a, b, "never an existing folder");
        assert_eq!(std::fs::metadata(&a).unwrap().permissions().mode() & 0o777, 0o700);
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// The temp folder has a space, `%` and `#` (a user name, TMPDIR): curl
    /// in the core still reads the private release list.
    #[cfg(unix)]
    #[test]
    fn herdrs_core_moves_from_a_temp_folder_with_odd_characters() {
        let dir = std::env::temp_dir().join(format!("quoterm-move-odd-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let scratch = dir.join("Temp dir 100% #1");
        std::fs::create_dir_all(&scratch).unwrap();
        let (hc, releases) = (fake_hc(&dir), releases_dir(&dir));
        assert_eq!(update_core_at(&hc, &releases, Some("hc 0.1.22"), Some("0.1.22-qt.3"), &scratch).as_deref(), Ok("hc 0.1.22-qt.3"));
        assert!(std::fs::read_to_string(dir.join("list")).unwrap().contains("\"0.1.22-qt.3\""));
        assert_eq!(std::fs::read_dir(&scratch).unwrap().count(), 0, "the private list is removed");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn hc_update_installs_exactly_the_release_this_app_checked() {
        let dir = std::env::temp_dir().join(format!("quoterm-move-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (hc, releases) = (fake_hc(&dir), releases_dir(&dir));
        let read = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
        let forget = || ["args", "url", "list"].iter().for_each(|f| drop(std::fs::remove_file(dir.join(f))));

        // Offered qt.3 an hour ago; latest.json still says qt.2 (a stale cache): qt.3 it is.
        assert_eq!(update_core_at(&hc, &releases, Some("hc 0.1.22"), Some("0.1.22-qt.3"), &dir).as_deref(), Ok("hc 0.1.22-qt.3"));
        assert_eq!(read("args").trim(), "update --json --force");
        assert!(read("list").contains("\"0.1.22-qt.3\""), "hc saw {}", read("list"));
        assert!(!read("url").contains("/releases\n"), "never Quoterm's own list with --force");
        forget();

        // The setup screen's update (no offer yet): Herdr's core still moves, to the latest.
        assert_eq!(update_core_at(&hc, &releases, Some("hc 0.1.22"), None, &dir).as_deref(), Ok("hc 0.1.22-qt.2"));
        assert_eq!(read("args").trim(), "update --json --force");
        forget();

        // Another generation, or an older X.Y.Z: hc never runs.
        assert!(update_core_at(&hc, &releases, Some("hc 0.1.22"), Some("0.1.22-qt.4"), &dir).is_err());
        assert!(update_core_at(&hc, &releases, Some("hc 0.1.25"), Some("0.1.22-qt.3"), &dir).is_err());
        assert_eq!(read("args"), "", "hc ran for a release that failed the check");

        // Quoterm's own core updates by name from Quoterm's releases; it checks the rest itself.
        assert_eq!(update_core_at(&hc, &releases, Some("hc 0.1.22-qt.2"), Some("0.1.22-qt.3"), &dir).as_deref(), Ok("hc 0.1.22-qt.3"));
        assert_eq!(read("args").trim(), "update --json --version 0.1.22-qt.3");
        assert_eq!(read("url").trim(), releases);
        std::fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn a_login_shell_answer_is_the_path_inside_the_frame() {
        for path in ["/opt/homebrew/bin:/usr/bin::/bin", ".:/custom/agents/bin:/usr/bin", "~/bin:/opt/$x/bin:bin", ":/usr/bin:", ":"] {
            let framed = format!("Welcome!\nherdr-path[{path}]herdr-path\nbye\n");
            assert_eq!(login_path_answer(&framed).as_deref(), Some(std::ffi::OsStr::new(path)), "{path:?}");
        }
        // What nushell answers, a shell that printed nothing, and an unexpanded PATH.
        for garbage in ["Error: nu::parser::missing_flag_param", "", "/usr/bin:/bin", "herdr-path[]herdr-path", "herdr-path[$PATH]herdr-path"] {
            assert_eq!(login_path_answer(garbage), None, "{garbage:?}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_independent_core_bundle_is_a_discovery_fallback() {
        let home = Path::new("/Users/test");
        // Quoterm Core.app (its `qc`), then the bundle places from before the rename.
        let ours = home.join(".local/share/quoterm-core/current/Contents/MacOS");
        let dir = home.join(".local/share/herdr-core/current/Contents/MacOS");
        let legacy = home.join(".local/share/herdr-core/Herdr Core.app/Contents/MacOS");
        let dirs = usual_dirs(home);
        assert_eq!(&dirs[dirs.len() - 3..], &[ours.clone(), dir.clone(), legacy]);
        assert_eq!(names(&ours)[0], ours.join("qc"));
        assert_eq!(names(&dir), [dir.join("qc"), dir.join("herdr-core"), dir.join("hc")]);
    }

    #[cfg(unix)]
    #[test]
    fn setup_can_replace_an_unusable_core_before_reconnecting() {
        const CHILD: &str = "HERDR_TEST_RESELECT_CORE";
        if std::env::var_os(CHILD).is_none() {
            let output = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "core_bin::tests::setup_can_replace_an_unusable_core_before_reconnecting", "--nocapture"])
                .env(CHILD, "1").output().unwrap();
            assert!(output.status.success(), "{}\n{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
            return;
        }
        use std::os::unix::fs::PermissionsExt;
        let root = std::env::temp_dir().join(format!("herdr-core-reselect-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let bad = root.join("bad-hc");
        std::fs::write(&bad, "#!/bin/sh\nif [ \"$1\" = --version ]; then echo hc 0.1.18; exit; fi\nread hello\necho unusable >&2\nexit 1\n").unwrap();
        std::fs::set_permissions(&bad, std::fs::Permissions::from_mode(0o755)).unwrap();
        for replacement in ["chosen", "installed"] {
            use_core(find(Some(bad.to_str().unwrap())).unwrap());
            assert!(crate::hc::Core::connect().is_err());
            let good = root.join(replacement);
            let hello = serde_json::json!({"result": {"selected": replacement}});
            std::fs::write(&good, format!("#!/bin/sh\nread hello\necho '{hello}'\n")).unwrap();
            std::fs::set_permissions(&good, std::fs::Permissions::from_mode(0o755)).unwrap();
            use_core(good.clone());
            let core = crate::hc::Core::connect().unwrap_or_else(|e| panic!("{replacement}: {e:#}"));
            assert_eq!(path(), good);
            assert_eq!(core.hello["selected"], replacement);
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    /// Writes an executable that answers `--version` with `says` (nothing else).
    #[cfg(unix)]
    fn says(path: &Path, says: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, format!("#!/bin/sh\n[ \"$1\" = --version ] && echo '{says}'\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// In one folder the renamed core's `qc` wins over the names from before the
    /// rename; a folder with only an old core still counts.
    #[cfg(unix)]
    #[test]
    fn qc_comes_first_and_an_old_core_is_still_found() {
        let root = std::env::temp_dir().join(format!("herdr-app-core-names-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (new, old) = (root.join("new"), root.join("old"));
        std::fs::create_dir_all(&new).unwrap();
        std::fs::create_dir_all(&old).unwrap();
        says(&new.join("herdr-core"), "hc 0.1.22-qt.7");
        says(&new.join("hc"), "hc 0.1.22-qt.7");
        says(&new.join("qc"), "qc 0.1.22-qt.7");
        says(&old.join("herdr-core"), "hc 0.1.22-qt.6");
        assert_eq!(installed_in(&new), Some(new.join("qc")));
        assert_eq!(installed_in(&old), Some(old.join("herdr-core")));
        assert_eq!(version(&new.join("qc")).as_deref(), Some("qc 0.1.22-qt.7"));
        // Found by an old name (settings.json, or the file `hc update` replaced): used through `qc` beside it.
        assert_eq!(prefer_qc(new.join("herdr-core")), (new.join("qc"), Some("qc 0.1.22-qt.7".into())));
        assert_eq!(prefer_qc(old.join("herdr-core")), (old.join("herdr-core"), Some("hc 0.1.22-qt.6".into())));
        // A `qc` beside that runs another release isn't taken for the same core.
        says(&old.join("qc"), "qc 0.1.22-qt.9");
        assert_eq!(prefer_qc(old.join("herdr-core")).0, old.join("herdr-core"));
        std::fs::remove_dir_all(root).unwrap();
    }

    /// Updating a core from before the rename to the renamed one (`hc update`
    /// replaces the old file; `qc` appears beside it): the app runs `qc` from then
    /// on, and names the command `qc`. Its own process: the core in use is global.
    #[cfg(unix)]
    #[test]
    fn after_the_update_to_the_renamed_core_the_app_runs_qc() {
        const CHILD: &str = "HERDR_TEST_REFIND_QC";
        if std::env::var_os(CHILD).is_none() {
            let output = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "core_bin::tests::after_the_update_to_the_renamed_core_the_app_runs_qc", "--nocapture"])
                .env(CHILD, "1").output().unwrap();
            assert!(output.status.success(), "{}\n{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
            return;
        }
        let dir = std::env::temp_dir().join(format!("herdr-app-core-refind-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let old = dir.join("herdr-core");
        says(&old, "hc 0.1.22-qt.6");
        use_core(old.clone());
        assert_eq!((path(), cli()), (old.clone(), "hc"));
        // The update: the old file now runs the renamed core (and says `hc …`), `qc` is beside it.
        says(&old, "hc 0.1.22-qt.7");
        says(&dir.join("qc"), "qc 0.1.22-qt.7");
        assert_eq!(refind().as_deref(), Some("qc 0.1.22-qt.7"));
        assert_eq!((path(), cli()), (dir.join("qc"), "qc"));
        // The old name gone altogether: the core is found again.
        let qc = dir.join("qc");
        use_core(old.clone());
        std::fs::remove_file(&old).unwrap();
        assert_eq!(refind().as_deref(), Some("qc 0.1.22-qt.7"));
        assert_eq!(path(), qc);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn startup_path_keeps_shell_order_and_falls_back_to_usual_dirs() {
        let usual = [PathBuf::from("/home/test/.local/bin"), PathBuf::from("/opt/homebrew/bin")];
        let current = std::env::join_paths(["/usr/bin", "/bin"]).unwrap();
        let login = std::env::join_paths(["/custom/bin", "/opt/homebrew/bin", "/usr/bin"]).unwrap();
        let merged = merged_path(Some(&login), &usual, &current).unwrap();
        assert_eq!(std::env::split_paths(&merged).collect::<Vec<_>>(), ["/custom/bin", "/opt/homebrew/bin", "/usr/bin", "/home/test/.local/bin", "/bin"].map(PathBuf::from));
        let fallback = merged_path(None, &usual, &current).unwrap();
        assert_eq!(std::env::split_paths(&fallback).collect::<Vec<_>>(), ["/home/test/.local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin"].map(PathBuf::from));
    }

    #[cfg(unix)]
    #[test]
    fn bundle_completion_skips_managed_and_system_paths() {
        let home = Path::new("/Users/test");
        assert!(bundle_completion_path(&home.join(".local/bin/herdr-core"), home));
        for bin in [
            "/usr/local/bin/herdr-core",
            "/opt/homebrew/Cellar/herdr-core/1/bin/herdr-core",
            "/nix/store/abc/bin/herdr-core",
            "/Users/test/.local/share/mise/installs/herdr-core/1/herdr-core",
            "/Users/test/.local/share/herdr-core/current/Contents/MacOS/herdr-core",
        ] {
            assert!(!bundle_completion_path(Path::new(bin), home), "{bin}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn bundle_completion_skips_unwritable_directories() {
        assert!(bundle_completion_writable(&std::env::temp_dir().join("herdr-core")));
        assert!(!bundle_completion_writable(Path::new("/nonexistent/herdr-core")));
        let root = Command::new("id").arg("-u").output().unwrap().stdout == b"0\n";
        if !root {
            assert!(!bundle_completion_writable(Path::new("/usr/bin/herdr-core")));
        }
    }

    #[cfg(unix)]
    #[test]
    fn bundle_completion_does_not_run_a_legacy_installer() {
        for (installer, expected) in [("echo restarted", ""), ("# HC_BUNDLE_ONLY\necho bundled", "bundled\n")] {
            let out = Command::new("sh")
                .args(["-c", &format!("curl() {{ printf '%s\\n' \"$INSTALLER\"; }}; {BUNDLE_INSTALL_SCRIPT}")])
                .env("INSTALLER", installer)
                .output().unwrap();
            assert!(out.status.success());
            assert_eq!(String::from_utf8(out.stdout).unwrap(), expected);
        }
    }

    // Fakes the binary with a shell script.
    #[cfg(unix)]
    #[test]
    fn only_a_binary_that_says_hc_counts() {
        // Runtime writes can leave a writer fd in a parallel fork, causing ETXTBSY.
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core-bin");
        assert_eq!(version(&dir.join("hc")), None);
        let real = dir.join("herdr-core");
        assert_eq!(version(&real).as_deref(), Some("hc 0.1.1"));
        assert_eq!(find(Some(real.to_str().unwrap())), Some(real));
    }

    /// Folders under a fresh temp root, each holding the named (empty) programs.
    fn bin_dirs(test: &str, dirs: &[(&str, &[&str])]) -> PathBuf {
        let root = std::env::temp_dir().join(format!("herdr-app-core-path-{test}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for (dir, programs) in dirs {
            std::fs::create_dir_all(root.join(dir)).unwrap();
            for program in *programs {
                std::fs::write(root.join(dir).join(format!("{program}{}", std::env::consts::EXE_SUFFIX)), "").unwrap();
            }
        }
        root
    }

    fn path_of(root: &Path, dirs: &[&str]) -> std::ffi::OsString {
        std::env::join_paths(dirs.iter().map(|d| if d.is_empty() { PathBuf::new() } else { root.join(d) })).unwrap()
    }

    fn core_in(root: &Path, dir: &str) -> PathBuf {
        root.join(dir).join(format!("herdr-core{}", std::env::consts::EXE_SUFFIX))
    }

    #[test]
    fn path_stays_when_the_core_is_already_first() {
        let root = bin_dirs("first", &[("core", &["herdr-core", "hc"]), ("wrappers", &["sudo"])]);
        assert_eq!(path_for_core(&path_of(&root, &["core", "wrappers"]), &core_in(&root, "core"), &hc_names()), None);
    }

    #[test]
    fn path_keeps_nixos_wrappers_ahead_of_the_core() {
        let root = bin_dirs("nixos", &[("wrappers", &["sudo"]), ("sw", &["herdr-core", "hc", "sudo"])]);
        assert_eq!(path_for_core(&path_of(&root, &["wrappers", "sw"]), &core_in(&root, "sw"), &hc_names()), None);
    }

    #[test]
    fn path_moves_the_core_just_ahead_of_another_hc() {
        let root = bin_dirs("shadow", &[("wrappers", &["sudo"]), ("wm", &["hc"]), ("core", &["herdr-core", "hc"])]);
        let path = path_for_core(&path_of(&root, &["wrappers", "wm", "core"]), &core_in(&root, "core"), &hc_names());
        assert_eq!(path, Some(path_of(&root, &["wrappers", "core", "wm"])));
    }

    #[cfg(unix)]
    #[test]
    fn path_moves_the_core_just_ahead_of_another_qc() {
        let root = bin_dirs("shadow-qc", &[("other", &["qc"]), ("core", &["qc", "hc", "herdr-core"])]);
        let core = root.join("core/qc");
        let path = path_for_core(&path_of(&root, &["other", "core"]), &core, &hc_names());
        assert_eq!(path, Some(path_of(&root, &["core", "other"])));
    }

    #[test]
    fn windows_counts_every_pathext_hc_and_powershell_scripts() {
        assert_eq!(
            pathext_names(".COM;.EXE;.BAT;.CMD;.PY"),
            ["qc.com", "qc.exe", "qc.bat", "qc.cmd", "qc.py", "qc.ps1", "hc.com", "hc.exe", "hc.bat", "hc.cmd", "hc.py", "hc.ps1"]
        );
        assert_eq!(pathext_names(""), ["qc.com", "qc.exe", "qc.bat", "qc.cmd", "qc.ps1", "hc.com", "hc.exe", "hc.bat", "hc.cmd", "hc.ps1"]);
    }

    #[test]
    fn path_moves_the_core_ahead_of_an_earlier_powershell_script() {
        let root = bin_dirs("ps1", &[("tools", &[]), ("core", &["herdr-core"])]);
        std::fs::write(root.join("tools/hc.ps1"), "").unwrap();
        std::fs::write(root.join("core/hc.exe"), "").unwrap();
        let path = path_for_core(&path_of(&root, &["tools", "core"]), &core_in(&root, "core"), &pathext_names(""));
        assert_eq!(path, Some(path_of(&root, &["core", "tools"])));
    }

    #[cfg(unix)]
    #[test]
    fn path_stays_when_an_earlier_hc_is_the_same_core() {
        let root = bin_dirs("link", &[("core", &["herdr-core"]), ("links", &[])]);
        std::os::unix::fs::symlink(core_in(&root, "core"), root.join("links/hc")).unwrap();
        assert_eq!(path_for_core(&path_of(&root, &["links", "core"]), &core_in(&root, "core"), &hc_names()), None);
    }

    /// cmd may run the linked `hc.exe` while PowerShell runs the other `hc.ps1`.
    #[cfg(unix)]
    #[test]
    fn path_moves_the_core_ahead_of_a_link_folder_with_another_hc() {
        let root = bin_dirs("mixed", &[("core", &["herdr-core"]), ("links", &[])]);
        std::os::unix::fs::symlink(core_in(&root, "core"), root.join("links/hc.exe")).unwrap();
        let path = path_of(&root, &["links", "core"]);
        assert_eq!(path_for_core(&path, &core_in(&root, "core"), &pathext_names("")), None);
        std::fs::write(root.join("links/hc.ps1"), "").unwrap();
        assert_eq!(path_for_core(&path, &core_in(&root, "core"), &pathext_names("")), Some(path_of(&root, &["core", "links"])));
    }

    /// `""` and `tools` are a different folder in each pane, so either may hold another `hc`.
    #[test]
    fn path_moves_the_core_ahead_of_relative_entries_and_keeps_them() {
        let root = bin_dirs("relative", &[("wrappers", &["sudo"]), ("core", &["herdr-core", "hc"])]);
        let path_with = |dirs: [&Path; 4]| std::env::join_paths(dirs).unwrap();
        let (wrappers, core) = (root.join("wrappers"), root.join("core"));
        let path = path_for_core(&path_with([&wrappers, "".as_ref(), "tools".as_ref(), &core]), &core_in(&root, "core"), &hc_names());
        assert_eq!(path, Some(path_with([&wrappers, &core, "".as_ref(), "tools".as_ref()])));
    }

    #[test]
    fn path_gets_a_missing_core_first() {
        let root = bin_dirs("missing", &[("wrappers", &["sudo"]), ("other", &[]), ("core", &["herdr-core", "hc"])]);
        let path = path_for_core(&path_of(&root, &["wrappers", "other"]), &core_in(&root, "core"), &hc_names());
        assert_eq!(path, Some(path_of(&root, &["core", "wrappers", "other"])));
    }

    #[test]
    fn path_is_just_the_core_when_empty() {
        let root = bin_dirs("empty", &[("core", &["herdr-core", "hc"])]);
        let path = path_for_core(std::ffi::OsStr::new(""), &core_in(&root, "core"), &hc_names());
        assert_eq!(path, Some(root.join("core").into_os_string()));
    }
}
