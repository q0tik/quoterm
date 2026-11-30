#!/bin/sh
# Copies one Orca bot's own files into a new Quoterm bot folder (plan §2.3):
#   copy.sh <orca bot folder> <quoterm bot folder>
# SOUL.md, MEMORY.md, avatar.png, memory/ and skills/ (into .agents/skills/).
# Only regular files: links are skipped (they may lead to logins), and so is
# anything that looks like a secret or a login (.env, keys, auth.json,
# credentials, tokens). Orca's AGENTS.md/CLAUDE.md, bot.json, chats and the rest
# stay in Orca. Reads the Orca folder only. Prints one line per file copied.
# Exits 3 when the Quoterm folder already has a bot.md.
set -eu
src=$1
dst=$2
[ -d "$src" ] || { echo "no Orca bot at $src" >&2; exit 2; }
[ -e "$dst/bot.md" ] && { echo "there is already a bot at $dst" >&2; exit 3; }

secret() {
  case $(basename "$1" | tr 'A-Z' 'a-z') in
    .env|.env.*|*.pem|*.key|*.p12|*.pfx|id_rsa*|id_ed25519*|id_ecdsa*|.netrc|.npmrc|.pypirc) return 0 ;;
    auth.json|auth*.json|credentials*|*secret*|*token*|*password*|*.keychain*|cookies*) return 0 ;;
  esac
  return 1
}

one() { # one <from> <to>
  [ -f "$1" ] && [ ! -L "$1" ] || return 0
  secret "$1" && return 0
  mkdir -p "$(dirname "$2")"
  cp -p "$1" "$2"
  echo "${2#"$dst"/}"
}

tree() { # tree <from dir> <to dir>
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  (cd "$1" && find . -type f ! -path '*/.git/*' | sort) | while IFS= read -r f; do
    f=${f#./}
    # A file under a linked folder isn't found by -type f through the link; one in a secret-looking folder is skipped too.
    case "/$f" in */.git/*|*/.ssh/*|*/.aws/*|*/.gnupg/*) continue ;; esac
    one "$1/$f" "$2/$f"
  done
}

mkdir -p "$dst"
one "$src/SOUL.md" "$dst/SOUL.md"
one "$src/MEMORY.md" "$dst/MEMORY.md"
one "$src/avatar.png" "$dst/avatar.png"
tree "$src/memory" "$dst/memory"
tree "$src/skills" "$dst/.agents/skills"
