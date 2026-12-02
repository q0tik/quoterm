# Herdr app

The Herdr 2 desktop app (`herdr-app`): a native GPUI client of
[herdr-core](https://github.com/herdrdev/herdr-core). Can (`ogulcancelik`)
maintains it.

If AGENTS.local.md exists, read it too: the maintainer's local rules.

## Compatibility

Preserve compatibility with released versions and installed user data.
Discuss breaking changes and removal of compatibility code with the maintainer
before changing documented behavior.

## Before you grow the app's core: ask the CTO

The app's core (the model, machine layout documents, commands, and shared mod APIs)
stays small; everything else is mods. Before adding anything to it, answer
these three, then ask the CTO bot (the repo's owner) and wait for its yes:

1. Does the app itself act on it (it changes what the app does, not only
   how something looks)?
2. Can only the app see it (e.g. a change that happens while no mod is
   watching)?
3. Can mods not do it correctly, even with care?

If all three are no, it belongs in mods (their shared storage, their own
code), even at the price of some repetition. Same for herdr-core: what the
app asks of it goes through the CTO too.

`herdr-app --skill` prints the window manual in `src/SKILL.md`.
Keep it current when changing agent-facing behavior.

## The guide users' agents read

`defaults/AGENTS.md` is written into every user's `~/.config/quoterm` on
every start: it's how their agents learn what the app can do. A change to
what users or agents can do (a command, a setting, a layout or mod
feature, a file) updates it in the same commit. `cargo test` checks that it
names every command and settings.json key; the rest is on you. Keep it a
map with rules and short examples: the `.d.ts` files are generated and are
the full API.

## What ships in the box

`defaults/` is built into the app: mods, `layouts/*.json`, `keys.json`
(Linux, Windows) and `keys.macos.json` (Mac). Shipped layouts and mods are
replaced on start; edited versions are moved to personal copies. Layout
clicks are kept separately. `keys.json` is installed when missing; files matching
an earlier shipped original byte-for-byte are upgraded to the current defaults.
Edited keys files are never replaced. Keep release originals in
`src/keys/shipped/` when changing defaults.

## Platform differences

Gate per OS only where the OS really behaves differently. A one-line
`cfg!(windows)` next to the quirk is fine, with a comment saying why; anything
bigger goes behind one small module per concern rather than `#[cfg]` spread
through shared code. Give the quirk a test on its platform and keep the other
platforms' behavior unchanged (and tested). Windows and macOS changes are
checked on those systems, not only by cross-compiling.

## Building and testing

`just build`, `just test` (what CI runs, on Linux), `just check` (the tests).
`just install` builds and installs the desktop app using the platform installer.
On Windows it updates `%LOCALAPPDATA%\Programs\Quoterm` and the Start menu;
quit and reopen Quoterm to use the new build. Windows recipes use PowerShell by default;
`just --shell pwsh --shell-arg -Command <recipe>` uses pwsh.

Never run a bare `target/*/herdr-app` (no arguments) on a machine where you
also use the app without `QUOTERM_HOME` (or `HERDR_APP_HOME`) pointing at a scratch home: it
opens a second window on your real setup. Subcommands and `--help` only
talk.

On Linux, test UI changes in the sandbox: `scripts/sandbox up`, then `do
<command> [json]`, `status`, `shot` (screenshot), `move|click|drag`
(pointer input, window px), `type`, `key <keysym> [Control_L ...]`, `qc
...`, `restart`, `down`. It has its own core, home and a headless display
(Weston + Xwayland) under `/var/tmp/herdr-app-sandbox`, so nothing pops up
on your screen. Never fake input on a real display. Run `scripts/sandbox
down` when done.

On the owner's Mac, screenshots go through `scripts/quiet-window/run.sh
<app> [args]`: it builds `quiet.dylib` (from `quiet.m`) into
`target/quiet-window/` and runs the app with it, so the app never takes the
focus, has no Dock icon, and its window is transparent, lets clicks through and
sits in a corner of the display; the app still draws, so `herdr-app shot
<file.png>` and `herdr-app do ...` work. It works on builds from `target/`, not
on the signed Quoterm.app. Give the run its own everything, and only scratch
folders: `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_DATA_HOME`,
`XDG_CACHE_HOME`, `QUOTERM_HOME`, `QC_SOCKET` and `QC_SESSION` (and `HC_*` for a core before the rename; the script
refuses without `QUOTERM_HOME` or `HERDR_APP_HOME`); no links or copies of your
`~/.claude`, `~/.codex` or `~/.config` in that `HOME` (`find <home> -type l`
prints nothing). Start it in the background, wait for `herdr-app status` to
answer, check `lsappinfo info -only name $(lsappinfo front)` still names the
app you were in, then take shots. When done: stop the app, stop the core that
holds the scratch `QC_SOCKET` (`lsof <socket>`, never another core) and delete
the scratch folders.

The scratch `HOME` and `XDG_*` are for the app and the core only. Terminals
the core starts inherit them, so a real `claude`, `codex` or `agy` started in
such a run must get the owner's own environment back: `env -u` for every
`XDG_*`, and `HOME` set to the owner's real home, which `~$(id -un)` reads from
the user database even while `HOME` is the scratch one (`env -u HOME` alone
isn't enough: Node finds the home without it, a shell or a Go program doesn't).
Otherwise their installers and logins write into the scratch folders, and links
outside them (`~/.local/bin/claude`) end up pointing at folders that are
deleted later. For example, on the isolated core:

```sh
qc run --bg --name probe -- env -u XDG_CONFIG_HOME -u XDG_DATA_HOME \
  -u XDG_STATE_HOME -u XDG_CACHE_HOME HOME="$(eval echo ~"$(id -un)")" \
  claude --model haiku
```

## CI

GitHub CI runs Linux and Windows on every push and PR. macOS is checked
locally: hosted macOS arm64 runners can queue for hours, so the macOS job
runs only by hand (Actions → ci → Run workflow, `macos` input).

- `scripts/ci-local.sh` runs on this machine what `ci.yml` runs for its
  platform. Full log in `target/ci-local/<sha>.log`; it ends with one line
  `ci-local: <sha> <os>/<arch> PASS|FAIL ...` and exits non-zero on a failure.
- Before reporting a PR done, run it on a Mac on the PR's head commit (clean
  tree) and put that last line in the PR description or a comment.
- Don't rerun GitHub CI for macOS.

`scripts/cli-smoke/run.sh` (macOS, nightly) checks Quoterm against the
claude, codex and agy installed on the machine: agent status, limits,
accounts, a bot woken by mail (Haiku, the owner's own login) and every flag
the mods pass, against each CLI's `--help`. Its core is isolated, its agents
are not (see `smoke.mjs`). A mod that starts a CLI from a new shell helper
adds that call to `HELPER_CALLS` in `scripts/cli-smoke/flags.mjs`.

## Contributing

Work on a branch and open a pull request to `master`. CI must pass and Can
approves; merges are squashed. Commit messages: lowercase conventional
commits, single line, no AI co-author lines. Only Can releases (a `v*` tag).

CHANGELOG.md: every release gets a `## [x.y.z] - YYYY-MM-DD` section
(`### New` / `### Fixed`), written at release time from the commits since the
last tag; Herdr shows it as the update notes. One line per change, in user
words (what a person notices, not code), with the issue or PR number and
`thanks @name` for contributors. Leave out internal changes and fixes for bugs
that never shipped.

Add `<!-- spotlight -->` below a version heading to open What's New once
when users update to it (including skipped versions). Use `<!-- spotlight macos -->`
or a space-separated list such as `<!-- spotlight macos linux -->` to open it
only on those platforms: `macos`, `linux`, `windows`. Other platforms keep the
normal corner update note and can still read the full notes manually. Without
platforms, a spotlight applies everywhere. Keep the marker in CHANGELOG.md:
the release uploads the file unchanged to `releases.herdr.dev/app/<v>/changelog.md`,
and `scripts/notes-media.ts check <v>` checks images without rewriting notes.

Never stop, signal, or restart someone else's app or core. Use an isolated
app home and core session for testing.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:46cd31e7 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   bd dolt push
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->
