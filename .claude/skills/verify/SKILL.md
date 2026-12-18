---
name: verify
description: Start the copilot from a clean copy and check the changed area like a user. Use before calling a change done.
---

# Verify a change

1. Clean copy, so local state cannot hide a bug: `git clone <repo> /tmp/zc-verify && cd /tmp/zc-verify && git checkout <branch>` (no `npm install`: there are no dependencies).
2. `bash scripts/check.sh`; for server or flow changes also `CHECK_FULL=1 bash scripts/check.sh`.
3. Start the server against the fake sim, no voice, no real X-Plane. Reuse `test/fake-xplane.cjs`; the env variables are the ones `test/servidor.test.cjs` sets (`ZC_HTTP_PORT`, `ZC_XP_PORT`, `ZC_VOICE=none`, `ZC_LOGBOOK_DIR=:memory:`, `ZC_ACCESS_FILE`, `ZC_CACHE_DIR`).
4. Exercise only the changed area from the outside: `curl -s -X POST localhost:$PORT/api/cmd -d '{"text":"<voice command>"}'` and read `/api/stream`. Check the reply and what the fake sim received (`sim.received`), including that nothing moved without a command.
5. Report what you ran and saw. Anything touching datarefs, commands, checklists or flows cannot be proven without X-Plane: list exactly what the owner must check in the Zibo, for XP11 and XP12 (see `docs/SIM-CHECKS.md`).
