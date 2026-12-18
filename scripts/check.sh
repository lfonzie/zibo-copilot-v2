#!/bin/bash
# Fast local check (under ~1 min): syntax check plus every test file except the slow
# end-to-end server test (test/servidor.test.cjs, ~4.5 min against a fake X-Plane).
# CHECK_FULL=1 runs everything, slow test included. No CI: GitHub Actions is out of free budget.
cd "$(dirname "$0")/.." || exit 1
npm run check --silent || exit 1
if [ "${CHECK_FULL:-0}" = "1" ]; then
  node --test || exit 1
else
  files=$(ls test/*.test.cjs | grep -v '/servidor\.test\.cjs$')
  # shellcheck disable=SC2086
  node --test --test-timeout=60000 $files || exit 1
fi
echo "check ok"
