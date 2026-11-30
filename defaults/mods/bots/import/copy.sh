#!/bin/sh
# Copies one Orca bot's own files into a new Quoterm bot folder (plan §2.3):
#   copy.sh <orca bot folder> <quoterm bot folder>
# Only what is known, as regular files (never a link, which may lead to a
# login): SOUL.md, MEMORY.md, avatar.png and avatar.txt; memory/**/*.md;
# skills/** (into .agents/skills/). Nothing hidden (no path part starting with
# a dot) and no secret-looking name (keys, tokens, credentials, sessions, auth).
# Everything else under memory/ and skills/ is skipped and counted. Orca's
# AGENTS.md/CLAUDE.md, bot.json, chats and other folders stay in Orca. Reads
# the Orca folder only.
# Prints `copied <path>` per file copied, then `skipped <n>`.
# Exits 3 when the Quoterm folder already has a bot.md.
set -eu
src=$1
dst=$2
[ -d "$src" ] || { echo "no Orca bot at $src" >&2; exit 2; }
[ -e "$dst/bot.md" ] && { echo "there is already a bot at $dst" >&2; exit 3; }
skipped=$(mktemp)
trap 'rm -f "$skipped"' EXIT

# A name that looks like a secret or a login, at any depth.
secret() {
  case "/$(printf %s "$1" | tr 'A-Z' 'a-z')" in
    */.*) return 0 ;;
    *credential* | *secret* | *token* | *password* | *passwd* | *api_key* | *api-key* | *apikey*) return 0 ;;
    */auth* | */oauth* | */session* | */cookie* | */id_rsa* | */id_ed25519* | */id_ecdsa*) return 0 ;;
    *.pem | *.key | *.p12 | *.pfx | *.keychain | *.kdbx | */.netrc | */.npmrc | */.pypirc) return 0 ;;
  esac
  return 1
}

one() { # one <from> <to> <name as checked>
  if [ -f "$1" ] && [ ! -L "$1" ] && ! secret "$3"; then
    mkdir -p "$(dirname "$2")"
    cp -p "$1" "$2"
    echo "copied ${2#"$dst"/}"
  else
    echo x >>"$skipped"
  fi
}

tree() { # tree <from dir> <to dir> <md only: 1|0>
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  (cd "$1" && find . \( -type f -o -type l \) | sort) | while IFS= read -r f; do
    f=${f#./}
    case "$f" in */.git/* | .git/*) continue ;; esac
    if [ "$3" = 1 ]; then case "$f" in *.md) ;; *) echo x >>"$skipped"; continue ;; esac; fi
    one "$1/$f" "$2/$f" "$f"
  done
}

mkdir -p "$dst"
for f in SOUL.md MEMORY.md avatar.png avatar.txt; do
  [ -e "$src/$f" ] || [ -L "$src/$f" ] || continue
  one "$src/$f" "$dst/$f" "$f"
done
tree "$src/memory" "$dst/memory" 1
tree "$src/skills" "$dst/.agents/skills" 0
echo "skipped $(wc -l <"$skipped" | tr -d ' ')"
