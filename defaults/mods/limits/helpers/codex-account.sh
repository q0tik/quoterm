#!/bin/sh
# QUOTERM: which account Codex is signed in to, for Settings → Accounts.
# Asks a short-lived, read-only app-server `account/read` (type, email, plan);
# the reply carries no tokens and nothing here reads auth.json.
# $1: optional CODEX_HOME of the account to ask (default: Codex's own).
NOT_INSTALLED=127
NO_REPLY=1
DEADLINE_S=15

CODEX=$(command -v "${HERDR_USAGE_CODEX_BIN:-codex}" 2>/dev/null) || exit "$NOT_INSTALLED"

if [ -n "${1:-}" ]; then
  case $1 in -*) exit "$NO_REPLY" ;; esac
  CODEX_HOME=$1
  export CODEX_HOME
fi

answered() { grep -q '"id":3' "$1" 2>/dev/null; }

requests_held_open_until_answered() {
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"quoterm-limits","version":"1.0"}}}'
  printf '%s\n' '{"jsonrpc":"2.0","method":"initialized"}'
  printf '%s\n' '{"jsonrpc":"2.0","id":3,"method":"account/read","params":{}}'
  while [ "$(date +%s)" -lt "$end" ] && [ -f "$out" ] && ! answered "$out"; do
    sleep 0.2
  done
}

dir=$(mktemp -d "${TMPDIR:-/tmp}/herdr-codex-account.XXXXXX") || exit "$NO_REPLY"
out="$dir/out"
: >"$out"
end=$(($(date +%s) + DEADLINE_S))

requests_held_open_until_answered 2>/dev/null | "$CODEX" -c approval_policy=never -c features.plugins=false app-server >"$out" 2>/dev/null &
pid=$!

while [ "$(date +%s)" -lt "$end" ]; do
  if answered "$out"; then break; fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.2
done
kill "$pid" 2>/dev/null
wait "$pid" 2>/dev/null

status=$NO_REPLY
if grep -m1 '"id":3' "$out"; then status=0; fi
rm -rf "$dir"
exit "$status"
