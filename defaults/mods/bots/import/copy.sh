#!/bin/sh
# Copies one Orca bot's own files into a new Quoterm bot folder (plan §2.3):
#   copy.sh <orca bot folder> <quoterm bot folder>
# Only what is known, as regular files (never a link, which may lead to a
# login): SOUL.md, MEMORY.md, avatar.png and avatar.txt; memory/**: Markdown
# and pictures (png, jpg, jpeg, gif, webp); skills/** (into .agents/skills/).
# A file whose own name is a secret's or a login's (.credentials*, .env*,
# *token*.json, auth.json, oauth.json, session.json, api_key*, keys) is never
# copied; folder names don't matter (a skill called session-notes/ comes
# across). Everything else under memory/ and skills/ is skipped and named.
# Orca's AGENTS.md/CLAUDE.md, bot.json, chats and other folders stay in Orca.
# Reads the Orca folder only.
# Prints `copied <path>` per file copied and `skipped <path>` per file left.
# Exits 3 when the Quoterm folder already has a bot.md.
set -eu
src=$1
dst=$2
[ -d "$src" ] || { echo "no Orca bot at $src" >&2; exit 2; }
[ -e "$dst/bot.md" ] && { echo "there is already a bot at $dst" >&2; exit 3; }
# A file whose own name (not its folders') is a secret's or a login's.
secret() {
  case "$(basename "$1" | tr 'A-Z' 'a-z')" in
    .credentials* | .env* | *token*.json | auth.json | oauth.json | session.json | api_key* | api-key*) return 0 ;;
    *.pem | *.key | *.p12 | *.pfx | id_rsa* | id_ed25519* | id_ecdsa* | .netrc | .npmrc | .pypirc) return 0 ;;
  esac
  return 1
}

one() { # one <from> <to> <shown as>
  if [ -f "$1" ] && [ ! -L "$1" ] && ! secret "$1"; then
    mkdir -p "$(dirname "$2")"
    cp -p "$1" "$2"
    echo "copied ${2#"$dst"/}"
  else
    echo "skipped $3"
  fi
}

tree() { # tree <from dir> <to dir> <shown as> <memory: 1|0>
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  (cd "$1" && find . -name .git -prune -o \( -type f -o -type l \) -print | sort) | while IFS= read -r f; do
    f=${f#./}
    if [ "$4" = 1 ]; then
      # Memory: Markdown and pictures only.
      case "$(printf %s "$f" | tr 'A-Z' 'a-z')" in
        *.md | *.png | *.jpg | *.jpeg | *.gif | *.webp) ;;
        *) echo "skipped $3/$f"; continue ;;
      esac
    fi
    one "$1/$f" "$2/$f" "$3/$f"
  done
}

mkdir -p "$dst"
for f in SOUL.md MEMORY.md avatar.png avatar.txt; do
  [ -e "$src/$f" ] || [ -L "$src/$f" ] || continue
  one "$src/$f" "$dst/$f" "$f"
done
tree "$src/memory" "$dst/memory" memory 1
tree "$src/skills" "$dst/.agents/skills" skills 0
