#!/bin/sh
# scripts/quiet-window/run.sh <app> [args...]
#
# macOS only. Builds quiet.dylib (from quiet.m beside this script) into
# target/quiet-window/ when it is missing or older than the source, then runs
# <app> with it: the app's windows stay off screen and transparent, and the app
# never takes the focus, while it keeps drawing, so `herdr-app shot` works.
#
# An app built here (target/debug/herdr-app, target/release/herdr-app) takes it;
# a signed app with the hardened runtime (the released Quoterm.app) refuses
# inserted libraries.
#
# The app runs on the home in your environment. To keep your own setup out of
# it, point QUOTERM_HOME (or HERDR_APP_HOME), and QC_SOCKET/QC_SESSION (HC_* for a core
# before the rename) for the core, at scratch folders first; without QUOTERM_HOME or HERDR_APP_HOME this
# refuses (QUIET_WINDOW_ANY_HOME=1 to run anyway).
set -eu

if [ "$(uname -s)" != Darwin ]; then
  echo "quiet-window: macOS only (on Linux, use scripts/sandbox)" >&2
  exit 2
fi
if [ $# -lt 1 ]; then
  echo "usage: scripts/quiet-window/run.sh <app> [args...]" >&2
  exit 2
fi
if [ -z "${QUOTERM_HOME:-}${HERDR_APP_HOME:-}" ] && [ "${QUIET_WINDOW_ANY_HOME:-}" != 1 ]; then
  echo "quiet-window: QUOTERM_HOME (or HERDR_APP_HOME) isn't set, so the app would open on your own home; set it to a scratch folder (QUIET_WINDOW_ANY_HOME=1 to run anyway)" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$here/../.." && pwd)/target/quiet-window
lib=$out/quiet.dylib
if [ ! -f "$lib" ] || [ "$here/quiet.m" -nt "$lib" ]; then
  mkdir -p "$out"
  clang -dynamiclib -O1 -Wall -framework Cocoa -o "$lib.tmp" "$here/quiet.m"
  mv "$lib.tmp" "$lib"
fi

exec env DYLD_INSERT_LIBRARIES="$lib" "$@"
