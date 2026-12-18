# Review instructions

Failure here means the copilot moves a switch or flies a flow the pilot did not ask for, or reports a switch as set when the sim did not take it. That is always Important.

- Read-only. Review the diff in a fresh session against the request's criteria; the author does not review their own change.
- A claim about behaviour needs a file and a line as evidence.
- If a bug is part of a pattern, say so, so every case gets fixed.
- When flows, checklists or datarefs change, check the dataref/command names against `profiles/xp11.json` and `profiles/xp12.json`, and that nothing outside `src/lib/sim-xp11.cjs` / `sim-xp12.cjs` talks to the sim.
- Check no personal data, paths or IDs were added (the repo is public).
- Skip generated files and anything `scripts/check.sh` already checks.
- Style and naming are a Nit. Report five of those at most, and at most 5 observations in total.
