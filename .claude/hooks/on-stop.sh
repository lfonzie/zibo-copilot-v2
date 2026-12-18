#!/bin/bash
# Stop hook: Claude cannot finish while scripts/check.sh fails (exit 2 sends it back with the output).
# Gives up after 3 failed tries so an impossible check cannot trap the session.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 2
tries_file="${TMPDIR:-/tmp}/zibo-copilot-check.$(printf %s "$PWD" | cksum | cut -d" " -f1).tries"
if out=$(bash scripts/check.sh 2>&1); then
  rm -f "$tries_file"
  echo "check ok"
  exit 0
fi
n=$(( $(cat "$tries_file" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$tries_file"
if [ "$n" -ge 3 ]; then
  rm -f "$tries_file"
  echo '{"systemMessage":"scripts/check.sh still fails after 3 tries; giving up. Tell the owner what is failing."}'
  exit 0
fi
printf '%s\n' "$out" | tail -n 80 | tail -c 8000 >&2
echo "scripts/check.sh failed (try $n of 3). Fix it and finish again." >&2
exit 2
