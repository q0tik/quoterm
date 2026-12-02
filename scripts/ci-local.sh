#!/usr/bin/env bash
# Runs on this machine what .github/workflows/ci.yml runs for its platform.
#
# macOS isn't in the automatic CI (hosted arm64 runners queue for hours), so
# this is how a PR is checked on a Mac. Linux and Windows (Git Bash) work too.
#
#   scripts/ci-local.sh
#
# Full log: target/ci-local/<sha>.log. Last line:
#   ci-local: <sha> <os>/<arch> PASS|FAIL lint=.. test=<passed>/<failed> mods=<passed>/<failed> upgrade=.. <time>
# test= counts cargo's tests, mods= the shipped mods' Node tests (`just test-mods`).
# ci.yml has no lint or upgrade jobs for the app, so those read "skip".
#
# Installs nothing. Uses the toolchain and Zig versions pinned in ci.yml when
# they are already on the machine (PATH, rustup, ~/.local/opt). Tests run with
# a scratch HOME and no QUOTERM_HOME / HERDR_APP_HOME / XDG_* dirs, so they
# never see the real ~/.config/quoterm, ~/.config/quoterm-core, ~/.claude ...
set -uo pipefail
cd "$(dirname "$0")/.."
root=$PWD
started=$(date +%s)

sha=$(git rev-parse HEAD)
dirty=""
[[ -z $(git status --porcelain --ignore-submodules=dirty) ]] || dirty=" DIRTY(uncommitted changes, not $sha alone)"

case "$(uname -s)" in
  Darwin) os=macos ;;
  Linux) os=linux ;;
  MINGW* | MSYS* | CYGWIN*) os=windows ;;
  *) os=$(uname -s) ;;
esac
arch=$(uname -m)
[[ $arch == arm64 ]] && arch=aarch64

logdir=target/ci-local
mkdir -p "$logdir"
log=$logdir/$sha.log
: >"$log"

passed=0
failed=0
mods_passed=0
mods_failed=0
ok=1

say() { echo "$*" | tee -a "$log"; }

finish() {
  local secs=$(($(date +%s) - started))
  local result=PASS
  ((ok)) || result=FAIL
  say "ci-local: $sha $os/$arch $result lint=skip test=$passed/$failed mods=$mods_passed/$mods_failed upgrade=skip $((secs / 60))m$((secs % 60))s$dirty"
  ((ok)) && exit 0 || exit 1
}

# Runs one CI step; its output goes to the log, a failure prints its tail.
step() {
  local name=$1
  shift
  say "== $name"
  local out=$logdir/step.out
  "$@" >"$out" 2>&1
  local code=$?
  cat "$out" >>"$log"
  local p f
  p=$(sed -n 's/^test result: .*[^0-9]\([0-9][0-9]*\) passed; \([0-9][0-9]*\) failed.*/\1/p' "$out" | paste -sd+ - | bc)
  f=$(sed -n 's/^test result: .*[^0-9]\([0-9][0-9]*\) passed; \([0-9][0-9]*\) failed.*/\2/p' "$out" | paste -sd+ - | bc)
  passed=$((passed + ${p:-0}))
  failed=$((failed + ${f:-0}))
  # node --test's summary: "ℹ pass 12", "ℹ fail 0".
  p=$(sed -n 's/^ℹ pass \([0-9][0-9]*\)$/\1/p' "$out" | paste -sd+ - | bc)
  f=$(sed -n 's/^ℹ fail \([0-9][0-9]*\)$/\1/p' "$out" | paste -sd+ - | bc)
  mods_passed=$((mods_passed + ${p:-0}))
  mods_failed=$((mods_failed + ${f:-0}))
  if ((code != 0)); then
    ok=0
    tail -n 40 "$out"
    say "== $name: FAILED (exit $code)"
  fi
  rm -f "$out"
  return $code
}

# --- what ci.yml pins ---------------------------------------------------------
pin() { sed -n "s/^  $1: *\"*\([^\"]*\)\"*$/\1/p" .github/workflows/ci.yml | head -1; }
rust_version=$(pin RUST_TOOLCHAIN)
zig_version=$(pin ZIG_VERSION)

cargo_version() { "$@" --version 2>/dev/null | awk '{print $2}'; }
cargo=(cargo)
if [[ $(cargo_version cargo) != "$rust_version" ]]; then
  if [[ -x $HOME/.local/opt/rust-$rust_version/bin/cargo ]]; then
    export PATH="$HOME/.local/opt/rust-$rust_version/bin:$PATH"
  elif command -v rustup >/dev/null && rustup run "$rust_version" cargo --version >/dev/null 2>&1; then
    cargo=(cargo "+$rust_version")
  else
    say "ci-local: Rust $rust_version (ci.yml) isn't installed; install it (rustup toolchain install $rust_version) and rerun"
    ok=0
    finish
  fi
fi

if [[ -z ${ZIG:-} ]]; then
  for z in "$(command -v zig || true)" "$HOME"/.local/opt/zig-*-"$zig_version"/zig; do
    if [[ -x $z && $("$z" version 2>/dev/null) == "$zig_version" ]]; then
      export ZIG=$z
      break
    fi
  done
fi
if [[ -z ${ZIG:-} ]]; then
  say "ci-local: Zig $zig_version (ci.yml) isn't installed; put it on PATH or set ZIG and rerun"
  ok=0
  finish
fi

# actions/checkout with submodules: true.
if git submodule status | grep -q '^-'; then
  step "Submodules" git submodule update --init || finish
fi

# --- a scratch home -----------------------------------------------------------
real_home=$HOME
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ci-local.XXXXXX")
cleanup() {
  # Anything the tests started (a core per scratch state dir) goes with it.
  pkill -f "$scratch" 2>/dev/null || true
  rm -rf "$scratch"
}
trap cleanup EXIT
mkdir -p "$scratch/home"
export CARGO_HOME=${CARGO_HOME:-$real_home/.cargo}
export RUSTUP_HOME=${RUSTUP_HOME:-$real_home/.rustup}
export ZIG_GLOBAL_CACHE_DIR=${ZIG_GLOBAL_CACHE_DIR:-$real_home/.cache/zig}
export HOME=$scratch/home
export TMPDIR=$scratch/
unset QUOTERM_HOME HERDR_APP_HOME XDG_CONFIG_HOME XDG_STATE_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_RUNTIME_DIR

# ci.yml's env (CARGO_INCREMENTAL=0 is only for its cache, not the result).
export CARGO_PROFILE_DEV_DEBUG=1 CARGO_PROFILE_TEST_DEBUG=1

say "ci-local: $sha on $os/$arch, rust $(cargo_version "${cargo[@]}"), zig $("$ZIG" version)$dirty"

# --- the platform-tests job ---------------------------------------------------
pkgs=(-p herdr-app)
[[ $os == linux ]] && pkgs+=(-p herdr-shell)
flags=(--locked "${pkgs[@]}"
  --config 'profile.dev.package."*".opt-level=0'
  --config 'profile.dev.package.herdr-shell.opt-level=0')

if step "Build tests" "${cargo[@]}" test "${flags[@]}" --no-run; then
  only=()
  if [[ $os != linux ]]; then
    for t in tests/*.rs; do
      name=$(basename "$t" .rs)
      [[ $name == shot_pixels ]] || only+=(--test "$name")
    done
    only+=(--bins)
  fi
  threads=()
  [[ $os == linux ]] && threads=(-- --test-threads 4)
  step "Tests" "${cargo[@]}" test "${flags[@]}" "${only[@]}" "${threads[@]}"

  if [[ $os == macos ]]; then
    step "Screenshot pixels" env HERDR_SHOT_NATIVE_TEST=1 "${cargo[@]}" test "${flags[@]}" --test shot_pixels
    # herdr-shell's own tests (the mods' runtime, the canvas) pass on macOS too.
    step "Shell tests" "${cargo[@]}" test --locked -p herdr-shell \
      --config 'profile.dev.package."*".opt-level=0' \
      --config 'profile.dev.package.herdr-shell.opt-level=0'
  fi
fi

# The shipped mods' Node tests: ci.yml runs them on Linux; a Mac runs them
# here too, so a PASS from this script covers the mods. They open no window.
if [[ $os == macos ]]; then
  step "Mod tests" just test-mods
fi

if [[ $os == linux ]]; then
  step "Check release packaging" python3 -m unittest discover -s scripts -p test_distribution.py
  step "Mod tests" just test-mods
  step "Check documentation" bash -c 'bun test scripts/docs.test.ts && bun scripts/docs.ts check'
fi

finish
