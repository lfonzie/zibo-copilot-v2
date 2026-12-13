# Contributing

Thanks for helping. A few rules keep the copilot safe and predictable:

1. **The copilot never acts by itself.** New features act only on a pilot command. Automatic behaviour is limited to speech (callouts, warnings).
2. **Verify against the sim.** Any change to datarefs, commands, checklists or flows must be tested in X-Plane with the Zibo loaded. Say in the pull request which X-Plane and Zibo versions you tested.
3. **Version differences go to `profiles/`**, not to `if` statements in the server. See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).
4. **No paid APIs and no cloud dependency** for the core features. Everything must work offline except SimBrief, METAR and map tiles.
5. **Do not commit** Zibo files, X-Plane files, navigation data, `config.json` or flight logs.

## Before opening a pull request

```bash
npm test
npm run check
```

English for code, comments and phraseology (the copilot speaks standard aviation English). Documentation in other languages is welcome as extra files (`README.pt-BR.md`).
