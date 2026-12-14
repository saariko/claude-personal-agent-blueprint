#!/usr/bin/env bash
# Applies patches/telegram-inline-buttons.patch to every cached copy of the official
# Telegram channel plugin for the current user (run it as user kk).
# Safe to re-run: already-patched copies are skipped; a copy the patch doesn't fit
# is left untouched and reported (exit 2).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
patchfile="$here/telegram-inline-buttons.patch"
found=0; failed=0; changed=0
while IFS= read -r f; do
  found=1
  if grep -q "kk patch" "$f"; then echo "already patched: $f"; continue; fi
  if patch --dry-run -s "$f" < "$patchfile" >/dev/null 2>&1; then
    cp "$f" "$f.kk-orig"
    patch -s "$f" < "$patchfile"
    echo "patched: $f (backup: $f.kk-orig)"; changed=1
  else
    echo "PATCH DOES NOT FIT (plugin changed upstream): $f"; failed=1
  fi
done < <(find "$HOME/.claude/plugins/cache" -path '*telegram*' -name server.ts 2>/dev/null)
[ "$found" = 1 ] || { echo "no telegram plugin found under ~/.claude/plugins/cache"; exit 1; }
[ "$failed" = 0 ] || exit 2
[ "$changed" = 1 ] && echo "RESTART kk live (kk-live.service) to load it." || true
