#!/usr/bin/env bash
# Fails when the removed Firecrawl /extract endpoint is referenced in app code (ARCHITECTURE F23).
# Usage: check-no-extract.sh [root]   (default: repository root)
set -euo pipefail

root="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
dirs=()
for d in convex src; do
  if [ -d "$root/$d" ]; then dirs+=("$root/$d"); fi
done
if [ ${#dirs[@]} -eq 0 ]; then exit 0; fi

if grep -rnE --exclude-dir=_generated --exclude-dir=node_modules '/v[0-9]+/extract|\.extract\(|startExtract|"/extract"' "${dirs[@]}"; then
  echo "check-no-extract: the removed Firecrawl extract endpoint is referenced" >&2
  exit 1
fi
