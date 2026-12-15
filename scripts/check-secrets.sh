#!/usr/bin/env bash
# Fails when tracked files (or the given directory) contain secret-shaped strings (SECURITY 2.4).
# Usage: check-secrets.sh [dir]   (default: tracked and untracked-but-not-ignored files)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
pattern='fc-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|Bearer [A-Za-z0-9._-]{20,}|https://[0-9a-f]{20,}@o[0-9]+\.ingest|-----BEGIN [A-Z ]*PRIVATE KEY-----'

if [ $# -ge 1 ]; then
  hits=$(grep -rnIE --exclude-dir=node_modules -e "$pattern" "$1" || true)
else
  cd "$root"
  hits=$(git ls-files -z --cached --others --exclude-standard | xargs -0 -r grep -nIE -e "$pattern" || true)
  hits=$(printf '%s\n' "$hits" | grep -v '^scripts/check-secrets' || true)
fi

if [ -n "$hits" ]; then
  echo "$hits" >&2
  echo "check-secrets: secret-shaped string found" >&2
  exit 1
fi
