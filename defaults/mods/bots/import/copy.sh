#!/bin/sh
# Copies one Orca bot's own files into a new Quoterm bot folder (plan §2.3):
#   copy.sh <orca bot folder> <quoterm bot folder>
# Only what is known, as regular files (never a link, which may lead to a
# login): SOUL.md, MEMORY.md, avatar.png and avatar.txt; memory/**: Markdown
# and pictures (png, jpg, jpeg, gif, webp); skills/** (into .agents/skills/).
# Never: anything hidden (a file or a folder starting with a dot: .aws/,
# .git-credentials, .env), and a file whose own name speaks of a secret or a
# login (credential, token, password, secret, auth.json, oauth, session.json,
# api_key, .env, keys; any case). "token" counts in any file but code and
# Markdown (.py, .js, .ts, .rs, .go, .sh, .md): token.txt, github_token.json,
# my_token stay, a skill's tokenizer.py comes across. Other folders' names
# don't matter (skills called authoring/, session-notes/, tokenizer/ come across). Everything else
# under memory/ and skills/ is skipped and named.
# Orca's AGENTS.md/CLAUDE.md, bot.json, chats and other folders stay in Orca.
# Reads the Orca folder only.
# Prints `copied <path>` per file copied and `skipped <path>` per file left.
# Exits 3 when the Quoterm folder already has a bot.md.
set -eu
src=$1
dst=$2
[ -d "$src" ] || { echo "no Orca bot at $src" >&2; exit 2; }
[ -e "$dst/bot.md" ] && { echo "there is already a bot at $dst" >&2; exit 3; }
# A secret or a login: <shown as> has a hidden part (a file or a folder
# starting with a dot), or its file name speaks of one. Folder names otherwise don't count.
secret() {
  case "/$1" in */.*) return 0 ;; esac
  name=$(basename "$1" | tr 'A-Z' 'a-z')
  case "$name" in
    *.py | *.js | *.ts | *.rs | *.go | *.sh | *.md) ;;
    *token*) return 0 ;;
  esac
  case "$name" in
    *credential* | *password* | *secret* | *auth.json | *oauth* | *session.json | *api_key* | *api-key* | *apikey* | *.env*) return 0 ;;
    *.pem | *.key | *.p12 | *.pfx | id_rsa* | id_ed25519* | id_ecdsa*) return 0 ;;
  esac
  return 1
}

one() { # one <from> <to> <shown as>
  if [ -f "$1" ] && [ ! -L "$1" ] && ! secret "$3"; then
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
