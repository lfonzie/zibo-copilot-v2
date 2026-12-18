# Zibo Copilot

Open source copilot for the Zibo 737-800 in X-Plane 11 and 12. Node server (`src/server.cjs`) plus one web page (`public/index.html`).

## Owner

The maintainer is not a programmer. Explain results to him in plain Portuguese (pt-BR): what changes in the simulator, no branch/merge jargon. Code, comments, commit messages and the copilot's spoken phraseology stay in English (aviation standard).

## Rules (and why)

- The copilot never acts by itself: actions only on a pilot command; automatic behaviour is speech only. A first officer that moves switches unasked is unsafe in a sim the pilot is flying.
- Only `src/lib/sim-xp11.cjs` (UDP) and `src/lib/sim-xp12.cjs` (web API) talk to the simulator, so the rest of the server runs against a fake sim in tests. See `docs/XP12.md`.
- X-Plane 11/12 and Zibo build differences go in `profiles/xp11.json` / `profiles/xp12.json`, never in `if`s in code, so a new version is a data change. See `docs/COMPATIBILITY.md`.
- No personal data, machine paths or IDs in the code; personal settings live in `config.json` (git-ignored). This repo is public, and git history cannot be unpublished.
- Node standard library only, no paid APIs: the owner installs it by double-click and pays nothing.
- Never touch the old private repo (`zibo-copilot`, without `-v2`): it keeps old data and must never become public.
- Routine threads and subagents (fixes, measurements, publishing, checks) use Sonnet; Opus only for architecture and hard diagnosis. This does not reduce the number of threads.

## Checking

- `bash scripts/check.sh` is the fast check (syntax plus all tests except the slow server end-to-end). A Stop hook runs it; do not weaken it. `CHECK_FULL=1 bash scripts/check.sh` adds `test/servidor.test.cjs` (about 4.5 min, one subtest alone takes about 3 min); run it before merging changes to `src/server.cjs` or flows.
- New behaviour: write the acceptance tests first (from the outside, real flows, small set), show which fail today, then implement. Pure logic gets a test in `test/`.
- Reviews are done by a fresh session guided by `REVIEW.md`, never by the session that wrote the change.
- Run `bash scripts/check.sh` before every commit. A change that is ready and checked goes to main right away; do not pile up changes.
- Done means running and checked in X-Plane with the Zibo loaded (see `.claude/skills/verify`). Changes to datarefs, commands, checklists or flows need that; if it cannot be done in the session, say so and list what the owner must test (XP11 and XP12).
- GitHub Actions has no free budget left: all checks are local.
- Every few weeks, look at the last merged PRs and review notes; turn any mistake that appeared twice into a test, a rule here, or a line in `REVIEW.md`.

## Commands

```bash
npm start                                  # server on http://localhost:8790
node tools/xpudp.cjs ler <dataref>         # read a dataref from the running sim
node tools/xpudp.cjs cmd <command>         # send a command
```
