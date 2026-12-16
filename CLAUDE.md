# Zibo Copilot: instructions for Claude Code

Open source copilot for the Zibo 737-800 in X-Plane 11 and 12. Node.js server (`src/server.cjs`) talking UDP 49000 to X-Plane and serving one web page (`public/index.html`). No dependencies outside Node's standard library: keep it that way unless there is a strong reason.

## Owner

The maintainer is not a programmer. Explain changes in plain Portuguese (pt-BR), without branch/merge jargon. Code, comments, commit messages and the copilot's spoken phraseology stay in English.

## Rules

- The copilot never acts by itself: actions only on a pilot command; automatic behaviour is speech only.
- In the server, only `src/lib/sim-xp11.cjs` (UDP) and `src/lib/sim-xp12.cjs` (X-Plane 12 web API) talk to the simulator; see `docs/XP12.md`.
- Version differences (X-Plane 11 vs 12, Zibo builds) go to `profiles/xp11.json` / `profiles/xp12.json`, not to code branches. See `docs/COMPATIBILITY.md`.
- No personal data, machine paths or IDs in the code. Personal settings live in `config.json` (ignored by git).
- Repository stays private until the owner decides to make it public.

## Workflow

- Run `npm test` and `npm run check` before every commit. Add a test in `test/` for new pure logic.
- When a change is ready and tests pass: commit, push and merge to main right away; do not pile up changes.
- A task is only done when it is running and checked in the simulator. Changes to datarefs, commands, checklists or flows need a check in X-Plane with the Zibo loaded; if that cannot be done in the session, say so clearly and list what the owner must test.
- Model usage rule: routine threads and subagents (fixes, measurements, publishing, checks) use Sonnet; Opus only for architecture and hard diagnosis. This does not reduce the number of threads.

## Useful commands

```bash
npm start                                  # server on http://localhost:8790
node tools/xpudp.cjs ler <dataref>         # read a dataref from the running sim
node tools/xpudp.cjs cmd <command>         # send a command
```
