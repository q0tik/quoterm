#!/bin/sh
# QUOTERM: a bot's avatar files. Never runs an agent: nothing here spends a limit.
#
#   avatar.sh list <bot folder> <preview dir>   the pictures in avatars/, then the avatar
#   avatar.sh keep <bot folder>                 sets the current avatar aside (Undo's start)
#   avatar.sh use <bot folder> <n>              avatars/<n>.png (and .txt) becomes avatar.png (.txt)
#   avatar.sh restore <bot folder>              the avatar set aside comes back (or none)
#   avatar.sh drop <bot folder> <n>...          removes pictures past the strip's 20
#   avatar.sh import <bot folder> <png> [text]  a picture from elsewhere (Orca) becomes avatar.png
#   avatar.sh unset <draft> [previews]          New bot starts on an empty draft (a closed form's pictures go)
#   avatar.sh adopt <draft> <bot folder> [previews]  the draft's avatar and pictures move to the new bot
#
# A picture's description sits beside it as .txt (bots plan §11.1): avatar.txt,
# avatars/<n>.txt.
#
# Prints JSON lines. avatar.png is replaced atomically (copy, then rename).
cmd=$1
folder=${2:-}
AVATAR=avatar.png
TEXT=avatar.txt
VARIANTS=avatars
BEFORE=.before.png
BEFORE_TEXT=.before.txt
NONE=.before-none

die() { printf '{"ok":false,"detail":"%s"}\n' "$1"; exit 1; }
json_text() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
case $folder in /*) ;; *) die "the folder must be absolute" ;; esac

put() { # <src> <dst>: an atomic copy
  cp "$1" "$2.tmp.$$" && mv "$2.tmp.$$" "$2"
}

text_from() { # <src .txt> <dst .txt>: the description goes with its picture, or none
  if [ -f "$1" ]; then put "$1" "$2"; else rm -f "$2"; fi
}

case $cmd in
  list)
    previews=$3
    case $previews in /*) ;; *) die "the preview folder must be absolute" ;; esac
    mkdir -p "$previews" 2>/dev/null
    matches=null
    for n in $(ls "$folder/$VARIANTS" 2>/dev/null | sed -n 's/^\([0-9][0-9]*\)\.png$/\1/p' | sort -n); do
      file="$folder/$VARIANTS/$n.png"
      # A preview per picture and version: the image cache knows a file by its name.
      stamp=$(date -r "$file" +%s 2>/dev/null || stat -c %Y "$file" 2>/dev/null || echo 0)
      preview="$previews/$n-$stamp.png"
      [ -f "$preview" ] || cp "$file" "$preview" 2>/dev/null || preview=""
      printf '{"n":%s,"file":"%s","preview":"%s"}\n' "$n" "$(json_text "$file")" "$(json_text "$preview")"
      [ -f "$folder/$AVATAR" ] && cmp -s "$file" "$folder/$AVATAR" && matches=$n
    done
    if [ -f "$folder/$AVATAR" ]; then
      stamp=$(date -r "$folder/$AVATAR" +%s 2>/dev/null || stat -c %Y "$folder/$AVATAR" 2>/dev/null || echo 0)
      preview="$previews/avatar-$stamp.png"
      [ -f "$preview" ] || cp "$folder/$AVATAR" "$preview" 2>/dev/null || preview=""
      printf '{"avatar":"%s","matches":%s}\n' "$(json_text "$preview")" "$matches"
    else
      printf '{"avatar":null,"matches":null}\n'
    fi
    ;;
  keep)
    mkdir -p "$folder/$VARIANTS" || die "can't write to $folder"
    rm -f "$folder/$VARIANTS/$BEFORE" "$folder/$VARIANTS/$BEFORE_TEXT" "$folder/$VARIANTS/$NONE"
    if [ -f "$folder/$AVATAR" ]; then
      put "$folder/$AVATAR" "$folder/$VARIANTS/$BEFORE" || die "can't keep the avatar"
      [ ! -f "$folder/$TEXT" ] || put "$folder/$TEXT" "$folder/$VARIANTS/$BEFORE_TEXT"
    else
      : >"$folder/$VARIANTS/$NONE"
    fi
    printf '{"ok":true}\n'
    ;;
  use)
    n=$3
    case $n in '' | *[!0-9]*) die "not a picture number" ;; esac
    [ -f "$folder/$VARIANTS/$n.png" ] || die "no picture $n"
    put "$folder/$VARIANTS/$n.png" "$folder/$AVATAR" || die "can't write the avatar"
    text_from "$folder/$VARIANTS/$n.txt" "$folder/$TEXT"
    printf '{"ok":true}\n'
    ;;
  restore)
    if [ -f "$folder/$VARIANTS/$BEFORE" ]; then
      put "$folder/$VARIANTS/$BEFORE" "$folder/$AVATAR" || die "can't write the avatar"
      text_from "$folder/$VARIANTS/$BEFORE_TEXT" "$folder/$TEXT"
    elif [ -f "$folder/$VARIANTS/$NONE" ]; then
      rm -f "$folder/$AVATAR" "$folder/$TEXT"
    else
      die "nothing set aside"
    fi
    printf '{"ok":true}\n'
    ;;
  drop)
    shift 2
    for n in "$@"; do
      case $n in '' | *[!0-9]*) continue ;; esac
      rm -f "$folder/$VARIANTS/$n.png" "$folder/$VARIANTS/$n.txt"
    done
    printf '{"ok":true}\n'
    ;;
  import)
    src=$3
    [ -f "$src" ] || die "no picture to import"
    [ "$(od -An -tx1 -N8 "$src" | tr -d ' \n')" = 89504e470d0a1a0a ] || die "not a PNG"
    mkdir -p "$folder" || die "can't write to $folder"
    put "$src" "$folder/$AVATAR" || die "can't write the avatar"
    if [ -n "${4:-}" ]; then printf '%s\n' "$4" >"$folder/$TEXT"; else rm -f "$folder/$TEXT"; fi
    printf '{"ok":true}\n'
    ;;
  unset)
    # Only New bot's own draft folder (bots/avatar/paths.js newBotDraft): what a
    # closed form drew was for another bot, so none of it comes to the next one.
    case $folder in */data/bots/new-bot-avatar) ;; *) die "not the New bot draft" ;; esac
    rm -rf "$folder"
    previews=${3:-}
    case $previews in */data/bots/avatar-preview/f-*) rm -rf "$previews" ;; esac
    printf '{"ok":true}\n'
    ;;
  adopt)
    case $folder in */data/bots/new-bot-avatar) ;; *) die "not the New bot draft" ;; esac
    bot=${3:-}
    case $bot in /*) ;; *) die "the bot folder must be absolute" ;; esac
    [ -d "$bot" ] || die "no bot folder $bot"
    mkdir -p "$bot/$VARIANTS" || die "can't write to $bot"
    for n in $(ls "$folder/$VARIANTS" 2>/dev/null | sed -n 's/^\([0-9][0-9]*\)\.png$/\1/p' | sort -n); do
      put "$folder/$VARIANTS/$n.png" "$bot/$VARIANTS/$n.png" || die "can't copy picture $n"
      text_from "$folder/$VARIANTS/$n.txt" "$bot/$VARIANTS/$n.txt"
    done
    if [ -f "$folder/$AVATAR" ]; then
      put "$folder/$AVATAR" "$bot/$AVATAR" || die "can't write the avatar"
      text_from "$folder/$TEXT" "$bot/$TEXT"
    fi
    rm -rf "$folder"
    previews=${4:-}
    case $previews in */data/bots/avatar-preview/f-*) rm -rf "$previews" ;; esac
    printf '{"ok":true}\n'
    ;;
  *) die "unknown command: $cmd" ;;
esac
