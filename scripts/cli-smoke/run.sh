#!/usr/bin/env bash
# Nightly check of Quoterm on the claude, codex and agy installed here: agent
# status, limits, accounts, a bot woken by mail, and the flags Quoterm passes.
# What each check does and how agents stay on the owner's login while the
# core is isolated: smoke.mjs.
#
#   scripts/cli-smoke/run.sh [--fresh] [--qc <qc binary>] [--only flags,limits,accounts,status,bot]
#                            [--out DIR] [--keep]
#
# --fresh  run Quoterm's origin/master (a checkout in the cache), not this checkout
#          ($CLI_SMOKE_BRANCH: another branch)
# --qc     this core binary; without it, quoterm-core's origin/master is built
#          in the cache (first time ~2 min, then only what changed)
# --out    where the JSON report goes (default ~/Backups/cli-smoke)
#
# Cache: $CLI_SMOKE_CACHE (default ~/Library/Caches/quoterm-cli-smoke): the
# core's checkout and build, and the --fresh checkout. Never the owner's app or core.
# Last line: cli-smoke: <date> claude=<v> codex=<v> agy=<v> PASS|FAIL <failed>; exit 0 on PASS.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
app=$(cd "$here/../.." && pwd)
cache=${CLI_SMOKE_CACHE:-$HOME/Library/Caches/quoterm-cli-smoke}
core_repo=${CLI_SMOKE_CORE_REPO:-https://github.com/q0tik/quoterm-core.git}

# A scheduler's PATH is short: the CLIs, node and cargo where they usually are.
for d in "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin "$HOME/.cargo/bin"; do
  case ":$PATH:" in *":$d:"*) ;; *) [ -d "$d" ] && PATH="$PATH:$d" ;; esac
done
export PATH

fresh=0
qc=""
needs_core=1
pass=()
while [ $# -gt 0 ]; do
  case $1 in
    --fresh) fresh=1 ;;
    --qc) qc=$2; pass+=("$1" "$2"); shift ;;
    --only)
      pass+=("$1" "$2")
      case ",$2," in *,status,* | *,bot,*) ;; *) needs_core=0 ;; esac
      shift ;;
    *) pass+=("$1") ;;
  esac
  shift
done

mkdir -p "$cache"

if [ "$fresh" = 1 ] && [ -z "${CLI_SMOKE_FRESH:-}" ]; then
  url=$(git -C "$app" remote get-url origin)
  dir=$cache/app
  [ -d "$dir/.git" ] || git clone -q "$url" "$dir" || { echo "cli-smoke: can't clone $url" >&2; exit 2; }
  branch=${CLI_SMOKE_BRANCH:-master}
  git -C "$dir" fetch -q origin "$branch" && git -C "$dir" checkout -q --detach FETCH_HEAD || { echo "cli-smoke: can't update $dir to origin/$branch" >&2; exit 2; }
  CLI_SMOKE_FRESH=1 exec "$dir/scripts/cli-smoke/run.sh" "${pass[@]}"
fi

core_error=""
if [ -z "$qc" ] && [ "$needs_core" = 1 ]; then
  src=$cache/core
  started=$(date +%s)
  zig=${ZIG:-}
  if [ -z "$zig" ]; then
    for z in "$HOME"/.local/opt/zig-*-0.16*/zig; do [ -x "$z" ] && zig=$z; done
    [ -n "$zig" ] || zig=$(command -v zig || true)
  fi
  {
    { [ -d "$src/.git" ] || git clone -q "$core_repo" "$src"; } &&
      git -C "$src" fetch -q origin master &&
      git -C "$src" checkout -q --detach FETCH_HEAD &&
      git -C "$src" submodule update -q --init --depth 1 vendor/ghostty &&
      (cd "$src" && ZIG=$zig cargo build --release --locked -p herdr-core --bin qc)
  } >"$cache/core-build.log" 2>&1 || core_error="the core (quoterm-core origin/master) didn't build: $(grep -m1 -E '^error' "$cache/core-build.log" || tail -n1 "$cache/core-build.log")"
  qc=$src/target/release/qc
  pass+=(--qc "$qc" --core-commit "$(git -C "$src" rev-parse --short HEAD 2>/dev/null)" --build-seconds "$(($(date +%s) - started))")
fi
[ -n "$core_error" ] && pass+=(--core-error "$core_error")

exec node "$here/smoke.mjs" "${pass[@]}"
