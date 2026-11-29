#!/bin/sh
# QUOTERM: an added account's own folder (Claude: its CLAUDE_CONFIG_DIR,
# Codex: its CODEX_HOME), private (0700), with a link to each thing it shares
# with the CLI's own folder (~/.claude, ~/.codex).
#
#   account-folder.sh make  <claude|codex> <folder> [shared folder]
#   account-folder.sh check <claude|codex> <folder> [shared folder]
#   account-folder.sh link  <claude|codex> <folder> [shared folder]
#
# make: the folder and every missing link; prints `linked <name>` or `kept
# <name>` (already there: never replaced). Safe to run again.
# check: changes nothing; prints `copy <name>` for a shared setting the
# account holds as its own file or folder instead of a link, `missing <name>`
# for one it has no link to (made in the shared folder later).
# link: make, then each `copy` that is a file is kept as <name>.own and linked
# again; prints `relinked <name>`. Folders are never replaced.
#
# Both CLIs write their settings through a link (Claude: settings.json,
# Codex: config.toml), so links stay links; check and link are for a copy made
# some other way. Reads no file: only names.
#
# Claude: what stays the account's own (its login, history, sessions, caches
# and other state the CLI writes as it runs) follows Orca's
# claude-profile-provisioning.ts (MIT, Lovecast Inc.; see
# THIRD_PARTY_NOTICES.md); everything else is shared. Codex: only the
# settings below are shared; its login (auth.json), sessions, history, logs,
# databases and caches stay the account's own.
set -u
NOT_A_FOLDER=2
mode=${1:-}
provider=${2:-}
folder=${3:-}
case $mode in make | check | link) ;; *) echo "account-folder: make, check or link" >&2; exit "$NOT_A_FOLDER" ;; esac
case $provider in
  claude) shared=${4:-$HOME/.claude} ;;
  codex) shared=${4:-$HOME/.codex} ;;
  *) echo "account-folder: claude or codex" >&2; exit "$NOT_A_FOLDER" ;;
esac
case $folder in /*) ;; *) echo "account-folder: give an absolute folder" >&2; exit "$NOT_A_FOLDER" ;; esac
case $shared in /*) ;; *) echo "account-folder: give an absolute shared folder" >&2; exit "$NOT_A_FOLDER" ;; esac

claude_own() {
  case $1 in
    # Login and account state.
    .* | *.credentials* | hfi-auth.json | antproto.json | remote-settings.json | policy-limits.json) return 0 ;;
    # History and sessions: each account resumes its own.
    history.jsonl | projects | sessions | session-env | transcripts | file-history | shell-snapshots | todos | tasks | plans | paste-cache | teams | jobs | shares | uploads | downloads) return 0 ;;
    # State the CLI writes as it runs.
    active-time.json | api-dumps | backups | bridge-spawn | cache | ccr | ccr-home-seed.json | chrome | computer-use.lock | daemon* | debug | dump-prompts | feedback | feedback-bundles | file-transfers | gh-pr-status-cache.json | ide | image-cache | local | local-settings | logs | loop.md | mcp-discovery-cache | mcp-needs-auth-cache.json | mcp-skill-archives | project-settings | remote | remote-control | scratch | seed-admin | server-sessions.json | server.lock | startup-perf | state | stats-cache.json | statsig | storage-v2 | systemd | telemetry | traces | usage-data | agent-memory*) return 0 ;;
    # Copies `link` kept aside.
    *.own) return 0 ;;
  esac
  return 1
}

# Shared with the CLI's own folder.
shares() {
  case $provider in
    claude) ! claude_own "$1" ;;
    # Codex 0.172: settings and MCP servers, instructions, hooks, skills,
    # exec-policy rules, custom prompts and installed plugins.
    codex) case $1 in config.toml | AGENTS.md | AGENTS.override.md | hooks.json | skills | rules | prompts | plugins) return 0 ;; esac; return 1 ;;
  esac
}

# The settings `check` and `link` look after.
watched() {
  case $provider in
    claude) case $1 in settings.json | CLAUDE.md | keybindings.json | skills | agents | commands | hooks | plugins | output-styles) return 0 ;; esac; return 1 ;;
    codex) shares "$1" ;;
  esac
}

if [ "$mode" != check ]; then
  umask 077
  mkdir -p "$folder" || exit 1
  chmod 700 "$folder" || exit 1
fi
[ -d "$shared" ] || exit 0
[ -d "$folder" ] || exit 0

for path in "$shared"/*; do
  [ -e "$path" ] || [ -L "$path" ] || continue
  name=${path##*/}
  shares "$name" || continue
  target=$folder/$name
  if [ -L "$target" ]; then
    [ "$mode" = make ] && echo "kept $name"
  elif [ -e "$target" ]; then
    case $mode in
      make) echo "kept $name" ;;
      check) watched "$name" && echo "copy $name" ;;
      link)
        if watched "$name" && [ -f "$target" ] && [ ! -e "$target.own" ] && [ ! -L "$target.own" ] \
          && mv "$target" "$target.own" && ln -s "$path" "$target"; then
          echo "relinked $name"
        fi
        ;;
    esac
  elif [ "$mode" = check ]; then
    watched "$name" && echo "missing $name"
  elif ln -s "$path" "$target"; then
    echo "linked $name"
  fi
done
exit 0
