#!/bin/sh
# QUOTERM: a Claude account's own folder (its CLAUDE_CONFIG_DIR), private
# (0700), with a link to each thing it shares with ~/.claude: settings,
# CLAUDE.md, skills, agents, commands, hooks, plugins and the like. What stays
# the account's own (its login, history, sessions, caches and other state the
# CLI writes as it runs) follows Orca's claude-profile-provisioning.ts
# (MIT, Lovecast Inc.; see THIRD_PARTY_NOTICES.md).
#
#   claude-folder.sh <folder> [shared folder, default ~/.claude]
#
# Prints `linked <name>` or `kept <name>` (already there: never replaced) per
# shared entry. Safe to run again: it only adds links that are missing.
# Reads no file: only names.
set -u
NOT_A_FOLDER=2
folder=${1:-}
shared=${2:-$HOME/.claude}
case $folder in /*) ;; *) echo "claude-folder: give an absolute folder" >&2; exit "$NOT_A_FOLDER" ;; esac
case $shared in /*) ;; *) echo "claude-folder: give an absolute shared folder" >&2; exit "$NOT_A_FOLDER" ;; esac

umask 077
mkdir -p "$folder" || exit 1
chmod 700 "$folder" || exit 1
[ -d "$shared" ] || exit 0

own() {
  case $1 in
    # Login and account state.
    .* | *.credentials* | hfi-auth.json | antproto.json | remote-settings.json | policy-limits.json) return 0 ;;
    # History and sessions: each account resumes its own.
    history.jsonl | projects | sessions | session-env | transcripts | file-history | shell-snapshots | todos | tasks | plans | paste-cache | teams | jobs | shares | uploads | downloads) return 0 ;;
    # State the CLI writes as it runs.
    active-time.json | api-dumps | backups | bridge-spawn | cache | ccr | ccr-home-seed.json | chrome | computer-use.lock | daemon* | debug | dump-prompts | feedback | feedback-bundles | file-transfers | gh-pr-status-cache.json | ide | image-cache | local | local-settings | logs | loop.md | mcp-discovery-cache | mcp-needs-auth-cache.json | mcp-skill-archives | project-settings | remote | remote-control | scratch | seed-admin | server-sessions.json | server.lock | startup-perf | state | stats-cache.json | statsig | storage-v2 | systemd | telemetry | traces | usage-data | agent-memory*) return 0 ;;
  esac
  return 1
}

for path in "$shared"/*; do
  [ -e "$path" ] || [ -L "$path" ] || continue
  name=${path##*/}
  own "$name" && continue
  target=$folder/$name
  if [ -e "$target" ] || [ -L "$target" ]; then
    echo "kept $name"
  elif ln -s "$path" "$target"; then
    echo "linked $name"
  fi
done
exit 0
