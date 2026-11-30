#!/bin/sh
# QUOTERM: one picture for a bot's avatar, made by an image agent the person
# is signed in to, through their subscription (no API key).
#
#   generate.sh codex|agy <variants dir> <preview dir> [CODEX_HOME] [description]  <prompt on stdin>
#
# Runs the agent once in an empty temp folder, as Orca does
# (src/main/avatar-generation/avatar-image-agent-run.ts), takes the image it
# saved, crops it square from the centre, scales it to a 512×512 PNG, and
# saves it as the next <n>.png in the variants folder (with the description it
# was made from as <n>.txt, bots plan §11.1), and a copy in the
# preview folder (the app shows images only from its own folder). Prints one
# JSON line: {"ok":true,"n":3,"file":"…","preview":"…"} or
# {"ok":false,"error":"<kind>","detail":"…"}. Kinds: not-installed,
# no-image-model, signed-out, usage-limit, timed-out, no-image, failed.
#
# Codex: `codex exec` with its built-in image_gen tool, read-only, on the
# account whose CODEX_HOME is given (none: the CLI's own login). Its image is
# under $CODEX_HOME/generated_images/<thread>, removed afterwards like Orca.
# agy: `agy -p`; its image tool reports "Generated image is saved at <path>."
SIZE=512
DEADLINE_S=${QUOTERM_AVATAR_DEADLINE_S:-240}
MAX_DETAIL=300

provider=$1
variants=$2
previews=$3
account=${4:-}
description=${5:-}

say() { printf '%s\n' "$1"; exit 0; }
json_text() { printf '%s' "$1" | tr '\n\r\t' '   ' | sed 's/\\/\\\\/g; s/"/\\"/g' | cut -c1-"$MAX_DETAIL"; }
fail() { say "{\"ok\":false,\"error\":\"$1\",\"detail\":\"$(json_text "${2:-}")\"}"; }

case $provider in codex | agy) ;; *) fail failed "unknown provider: $provider" ;; esac
case $variants in /*) ;; *) fail failed "the variants folder must be absolute" ;; esac
case $previews in /*) ;; *) fail failed "the preview folder must be absolute" ;; esac

if [ "$provider" = codex ]; then
  BIN=$(command -v "${QUOTERM_AVATAR_CODEX_BIN:-codex}" 2>/dev/null) || fail not-installed "codex isn't installed"
else
  BIN=$(command -v "${QUOTERM_AVATAR_AGY_BIN:-agy}" 2>/dev/null) || BIN="$HOME/.local/bin/agy"
  [ -x "$BIN" ] || fail not-installed "agy isn't installed"
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/quoterm-avatar.XXXXXX") || fail failed "no temp folder"
images_dir=""
# The run is one-off: its temp folder and Codex's copy of the image go, as in Orca.
trap 'rm -rf "$tmp"; [ -z "$images_dir" ] || rm -rf "$images_dir"' EXIT
cat >"$tmp/prompt.txt"
: >"$tmp/started"
mkdir "$tmp/run"

# Runs the agent with <stdin file> as its input (a background job's stdin is
# /dev/null otherwise) and a deadline; 124 when it had to be stopped.
run_with_deadline() {
  input=$1
  shift
  "$@" <"$input" >"$tmp/out" 2>"$tmp/err" &
  pid=$!
  end=$(($(date +%s) + DEADLINE_S))
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$(date +%s)" -ge "$end" ]; then
      kill "$pid" 2>/dev/null
      sleep 1
      kill -9 "$pid" 2>/dev/null
      wait "$pid" 2>/dev/null
      return 124
    fi
    sleep 0.5
  done
  wait "$pid"
}

newest_image_in() {
  [ -d "$1" ] || return 1
  # shellcheck disable=SC2012
  ls -t "$1"/*.png "$1"/*.jpg "$1"/*.jpeg "$1"/*.webp 2>/dev/null | head -1
}

image=""
if [ "$provider" = codex ]; then
  if [ -n "$account" ]; then
    case $account in /*) ;; *) fail failed "the account folder must be absolute" ;; esac
    CODEX_HOME=${account%/}
    export CODEX_HOME
  fi
  run_with_deadline "$tmp/prompt.txt" "$BIN" exec --json --skip-git-repo-check --ephemeral -s read-only \
    -c 'model_reasoning_effort="low"' -C "$tmp/run" -
  code=$?
  thread=$(grep '"thread.started"' "$tmp/out" 2>/dev/null | head -1 | sed -n 's/.*"thread_id" *: *"\([A-Za-z0-9-]*\)".*/\1/p')
  if [ -n "$thread" ]; then
    dir="${CODEX_HOME:-$HOME/.codex}/generated_images/$thread"
    images_dir=$dir
    image=$(newest_image_in "$dir")
  fi
else
  (cd "$tmp/run" && run_with_deadline /dev/null "$BIN" -p "$(cat "$tmp/prompt.txt")" --output-format stream-json \
    --print-timeout "${DEADLINE_S}s" --log-file "$tmp/agy.log")
  code=$?
  # agy hands the picture to its image-generator subagent, which saves it in
  # the conversation's folder (brain/<conversation id>/) and tells only the
  # main agent where: the stream carries the conversation id, not the path.
  # Only a file this run saved is taken: in that folder or its own temp
  # folder, newer than the start.
  conversation=$(sed -nE 's/.*"conversation_id" *: *"([A-Za-z0-9-]+)".*/\1/p' "$tmp/out" | head -1)
  if [ -n "$conversation" ]; then
    brain="$HOME/.gemini/antigravity-cli/brain/$conversation"
    found=$(newest_image_in "$brain")
    [ -n "$found" ] && [ ! "$tmp/started" -nt "$found" ] && image=$found
  fi
  if [ -z "$image" ]; then
    said=$(sed -nE 's/.*Generated image is saved at (\/[^"]*\.(png|jpg|jpeg|webp)).*/\1/p' "$tmp/out" | tail -1)
    case $said in
      "$HOME"/.gemini/* | "$tmp"/*) [ -f "$said" ] && [ ! "$tmp/started" -nt "$said" ] && image=$said ;;
    esac
  fi
  [ -n "$image" ] || image=$(newest_image_in "$tmp/run")
fi

# Why it failed, from the agent's own words (error events and stderr).
reason() {
  text=$(cat "$tmp/out" "$tmp/err" 2>/dev/null)
  if printf '%s' "$text" | grep -qiE 'no image generation models available|image generation is not supported'; then
    echo no-image-model
  elif printf '%s' "$text" | grep -qiE 'usage limit|rate limit|quota|too many requests|(^|[^0-9])429([^0-9]|$)|credits? (exhausted|remaining)|out of credits'; then
    echo usage-limit
  elif printf '%s' "$text" | grep -qiE 'not logged in|not signed in|log ?in again|sign ?in again|please (log|sign) ?in|unauthori[sz]ed|(^|[^0-9])401([^0-9]|$)|authentication (failed|required)|token (expired|revoked)'; then
    echo signed-out
  else
    echo "$1"
  fi
}
detail() { grep -iE 'error|fail|denied|not ' "$tmp/out" "$tmp/err" 2>/dev/null | tail -1 | sed 's/^[^:]*://'; }

if [ -z "$image" ] || [ ! -s "$image" ]; then
  [ "$code" = 124 ] && fail timed-out "stopped after ${DEADLINE_S} s"
  if [ "$code" = 0 ]; then fail "$(reason no-image)" "$(detail)"; fi
  fail "$(reason failed)" "$(detail)"
fi

# PNG width and height from its header (bytes 16-23).
png_size() {
  [ "$(od -An -tx1 -N8 "$1" | tr -d ' \n')" = 89504e470d0a1a0a ] || return 1
  od -An -tu1 -j16 -N8 "$1" | awk 'NR == 1 { print $1*16777216+$2*65536+$3*256+$4, $5*16777216+$6*65536+$7*256+$8 }'
}

# Square from the centre, then 512×512 PNG: sips (macOS), ImageMagick, or the
# stdlib-only Python fallback for PNG.
square() {
  src=$1
  out=$2
  if command -v sips >/dev/null 2>&1; then
    sips -s format png "$src" --out "$tmp/png.png" >/dev/null 2>&1 || return 1
    set -- $(png_size "$tmp/png.png") || return 1
    side=$(($1 < $2 ? $1 : $2))
    sips -c "$side" "$side" "$tmp/png.png" >/dev/null 2>&1 &&
      sips -z "$SIZE" "$SIZE" "$tmp/png.png" --out "$out" >/dev/null 2>&1
    return
  fi
  for magick in magick convert; do
    if command -v "$magick" >/dev/null 2>&1; then
      "$magick" "$src" -resize "${SIZE}x${SIZE}^" -gravity center -extent "${SIZE}x${SIZE}" +repage "png:$out" 2>/dev/null && return 0
    fi
  done
  python3 "$(dirname "$0")/square-png.py" "$src" "$out" "$SIZE" 2>/dev/null
}

square "$image" "$tmp/avatar.png" || fail failed "couldn't make a ${SIZE}×${SIZE} PNG of the picture"
[ "$(png_size "$tmp/avatar.png")" = "$SIZE $SIZE" ] || fail failed "the picture isn't ${SIZE}×${SIZE} after scaling"

mkdir -p "$variants" "$previews" || fail failed "can't write to $variants"
last=$(ls "$variants" 2>/dev/null | sed -n 's/^\([0-9][0-9]*\)\.png$/\1/p' | sort -n | tail -1)
n=$((${last:-0} + 1))
file="$variants/$n.png"
cp "$tmp/avatar.png" "$file.tmp" && mv "$file.tmp" "$file" || fail failed "can't write $file"
if [ -n "$description" ]; then printf '%s\n' "$description" >"$variants/$n.txt"; else rm -f "$variants/$n.txt"; fi
preview="$previews/$n-$(date +%s).png"
cp "$file" "$preview" 2>/dev/null || preview=""
say "{\"ok\":true,\"provider\":\"$provider\",\"n\":$n,\"file\":\"$(json_text "$file")\",\"preview\":\"$(json_text "$preview")\"}"
