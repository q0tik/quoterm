#!/bin/sh
app=$1
pid=$2
NO_READING=1
here=$(dirname "$0")
awk_dir=$here/awk
case "$pid" in '' | *[!0-9]*) exit "$NO_READING" ;; esac

home_where_claude_keeps_its_files() {
  home=$HOME
  if [ -n "$USERPROFILE" ]; then
    up=$(cygpath -u "$USERPROFILE" 2>/dev/null || printf '%s' "$USERPROFILE")
    [ -d "$up/.claude" ] && home=$up
  fi
  printf '%s' "$home"
}

expanded_home() {
  case $1 in
    \~) printf '%s' "$HOME" ;;
    \~/*) printf '%s/%s' "$HOME" "${1#\~/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

account_holding_the_session() {
  place=0
  for d in "$@"; do
    place=$((place + 1))
    d=$(expanded_home "$d")
    if [ -f "$d/sessions/$pid.json" ]; then
      dir=$d
      echo "account=$place"
      return 0
    fi
  done
  exit "$NO_READING"
}

claude() {
  if [ $# -gt 0 ]; then
    account_holding_the_session "$@"
  else
    dir=${CLAUDE_CONFIG_DIR:-$(home_where_claude_keeps_its_files)/.claude}
    [ -f "$dir/sessions/$pid.json" ] || exit "$NO_READING"
  fi
  id=$(sed -n 's/.*"sessionId":"\([^"]*\)".*/\1/p' "$dir/sessions/$pid.json")
  case "$id" in '' | *[!0-9a-zA-Z-]*) exit "$NO_READING" ;; esac
  for file in "$dir"/projects/*/"$id".jsonl; do
    [ -f "$file" ] || exit "$NO_READING"
    awk -f "$awk_dir/json-field.awk" -f "$awk_dir/claude-session.awk" "$file"
    exit $?
  done
}

# QUOTERM: the Codex account (CODEX_HOME) whose files the agent holds open,
# named by its place among the given folders; its session is read there.
open_files() {
  for p in "$pid" $(pgrep -P "$pid" 2>/dev/null); do
    case "$p" in '' | *[!0-9]*) continue ;; esac
    LC_ALL=C lsof -nP -Fn -p "$p" 2>/dev/null | sed -n 's/^n//p'
  done
}

codex_account() {
  files=$(open_files)
  [ -n "$files" ] || return 0
  place=0
  for d in "$@"; do
    place=$((place + 1))
    d=$(expanded_home "$d")
    real=$(cd "$d" 2>/dev/null && pwd -P) || continue
    if printf '%s\n' "$files" | grep -qF -e "$d/" -e "$real/"; then
      CODEX_HOME=$d
      export CODEX_HOME
      echo "account=$place"
      return 0
    fi
  done
}

codex() {
  selected=${3:-}
  identity=${4:-}
  if [ $# -gt 4 ]; then
    shift 4
    codex_account "$@"
  fi
  exec python3 -I "$here/codex-session.py" "$pid" "$selected" "$identity"
}

case "$app" in
  claude) shift 2; claude "$@" ;;
  codex) codex "$@" ;;
  *) exit "$NO_READING" ;;
esac
