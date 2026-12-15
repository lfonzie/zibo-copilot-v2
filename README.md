# Zibo Copilot

An open source first officer for the **Zibo 737-800** in **X-Plane 11 and X-Plane 12**.
It runs next to the simulator and gives you a web app (desktop, tablet or phone) with:

- moving map with vertical profile and your SimBrief route
- voice or typed commands in standard 737 phraseology ("flaps five", "gear up", "heading two seven zero", "LNAV"...), each read back and checked against the cockpit
- checklists verified against the actual Zibo switches, and copilot flows
- pilot monitoring callouts (eighty knots, V1, rotate, positive rate, speedbrakes, sixty knots) and approach stability monitoring
- CDU mirror and keypad, MCP panel
- SimBrief import straight into the Zibo FMC (`RTE > CO ROUTE`) and METAR/TAF
- flight log saved as GPX after each landing

> Português: veja [README.pt-BR.md](README.pt-BR.md).

## How it works

The copilot is a small Node.js server that talks to X-Plane over the official UDP interface (port 49000: RREF, CMND, DREF). The UDP interface is the same in X-Plane 11 and 12, so **no X-Plane plugin is needed** and nothing is installed inside the simulator except one optional xlua helper for the CDU mirror and the joystick push-to-talk (it reads the CDU and creates only its own `copilot/push_to_talk` command and `copilot/ptt` dataref).

```
X-Plane 11/12 + Zibo  <-- UDP 49000 -->  src/server.cjs  <-- HTTP 8790 -->  browser (PC, tablet, phone)
```

Design rule: **the copilot never acts by itself.** It only acts on your command; callouts are speech only. No AI decides cockpit actions, no paid APIs.

## Requirements

- X-Plane 11.55 or X-Plane 12 with the [Zibo 737-800 mod](https://forums.x-plane.org/index.php?/forums/forum/384-zibo-b738-800-modified/) for that version
- [Node.js](https://nodejs.org) 18 or newer
- Windows, macOS or Linux

## Install and start

1. Download the copilot: on GitHub, **Code > Download ZIP**, and unzip it anywhere (for example on the Desktop).
2. Start it with a double-click:
   - **Windows:** `Start-Windows.cmd`. If Windows says it protected your PC, click *More info* > *Run anyway* (once).
     It adds a **Zibo Copilot** shortcut to the Desktop for the next times.
   - **macOS:** `Start-Mac.command`. The first time, right-click it > *Open* > *Open* (macOS asks once for files
     downloaded from the internet).
   - **Linux:** `sh scripts/unix/start.sh`.
3. The app opens in the browser (http://localhost:8790). The first time, **Settings** opens: type your SimBrief Pilot
   ID if you use SimBrief and check the X-Plane folder (usually found by itself). Settings stay under Status > Settings.

No Node.js on the computer? The start script downloads the current Node.js LTS from nodejs.org into the `runtime`
folder of the copilot (checked against the official checksums) and uses it from there: nothing is installed in the
system, and deleting the copilot folder removes everything. Start X-Plane and load the Zibo as usual.

To update: Status > Settings > **Check for updates**, then **Update now**. The copilot downloads the newest version from this GitHub repository (the `repository` in `package.json`) and writes it over its own files; `config.json`, `access-code.txt`, `flights/` (logbook), `cache/` and `runtime/` are kept. A git clone is updated with `git pull` instead.

For the CDU mirror and joystick push-to-talk, use Status > "Install the helper in the Zibo" in the app on the PC (it keeps a dated backup of the previous file), or copy `aircraft/xlua/copilot_cdu/` into `<X-Plane>/Aircraft/<your Zibo folder>/plugins/xlua/scripts/` (again after each Zibo update).

Developers: `git clone`, then `npm start` (Node.js 18+; no npm packages to install) and `npm test`.

## Settings (`config.json`)

The app's Settings cover the SimBrief Pilot ID, the X-Plane folder and phone access. Everything else is in `config.json` (copy `config.example.json`), next to `package.json`:

| Setting | Default | What it does |
|---|---|---|
| `httpPort` | `8790` | Port of the web app |
| `bindAddress` | `127.0.0.1` | Use `0.0.0.0` to open the app from a phone on your home network (allow the port in your firewall) |
| `xplane.host` / `xplane.port` | `127.0.0.1` / `49000` | Where X-Plane listens for UDP |
| `xplane.dir` | auto | X-Plane folder (for SimBrief plans, airport maps, the helper). Auto-detect reads X-Plane's own install list, 12 first, then 11, then the usual folders |
| `simbrief.pilotId` | empty | Your SimBrief Pilot ID (Account > Pilot ID) |
| `xplane.transport` | `udp` | `udp` (X-Plane 11 and 12) or `webapi` (X-Plane 12.1.4+ web API on `xplane.webApiPort`, default 8086; needs Node 22+). See `docs/XP12.md` |
| `xplane.ziboDir` | (auto) | Zibo folder; empty = found under `Aircraft` (b738.acf with the Zibo xlua scripts) |
| `voice.backend` | `auto` | `windows`, `macos`, `linux` (espeak-ng), `browser`, or `none` |
| `voice.windowsVoice` | `auto` | Windows voice: `auto` (Microsoft Mark, else Microsoft David) or a voice name |

| `foCallouts` | `copilot` | Who says 80 knots, V1, rotate and positive rate: `copilot`, `zibo` (the Zibo first officer voice) or `auto` (follows the Zibo setting) |
| `accessFile` | `access-code.txt` | Pairing code for phones and tablets, created on first start (not in git) |

Environment variables override the file: `ZC_HTTP_PORT`, `ZC_BIND`, `ZC_XP_HOST`, `ZC_XP_PORT`, `ZC_XP_DIR`, `ZC_XP_TRANSPORT`, `ZC_XP_WEBAPI_PORT`, `ZC_ZIBO_DIR`, `ZC_SIMBRIEF_ID`, `ZC_VOICE`, `ZC_ACCESS_FILE`, `ZC_FO_CALLOUTS`, `ZC_FLIGHTS_DIR`, `ZC_CACHE_DIR`, `ZC_ROUTE_FILE` (where the last SimBrief plan is kept, default `<cacheDir>/route.json`).

## Phone or tablet

Turn on "Use the app on a phone or tablet" in Settings (or set `bindAddress` to `0.0.0.0`). Settings and the server window then show a pairing link (`http://<PC address>:8790/pair?code=...`). Open it once on each phone or tablet; after that the app opens normally on that device. A device that was not paired sees only a "not paired" message and cannot send commands. To unpair every device, delete `access-code.txt` and restart the server.

## Voice

- **Callouts (copilot speaking):** system voice on Windows, macOS and Linux, or the browser voice.
- **Your commands:** push-to-talk button in the app (browser speech recognition), or on Windows the offline listener `scripts/windows/voice-ptt.ps1` (hold Right Ctrl or another key with `-PttKey`, or a joystick button bound in X-Plane to `copilot/push_to_talk`; works with X-Plane full screen). Critical commands heard unclearly (gear, flaps, parking brake release...) are read back as "Confirm, ...?": answer "confirm" or "negative". See `docs/VOZ.md`.
- On iPhone/iPad, Safari only allows the microphone on HTTPS pages, so phone voice needs a local certificate (planned).

## X-Plane 11 and 12

See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md). The copilot reads the X-Plane version when it connects and applies `profiles/xp11.json` or `profiles/xp12.json`, where any renamed Zibo datarefs or commands are mapped.

## Project layout

```
src/            server, config, X-Plane version compatibility, voice
public/         the web app (single page)
profiles/       per X-Plane version dataref/command overrides
aircraft/xlua/  optional xlua helper: CDU mirror and joystick push-to-talk
Start-Windows.cmd, Start-Mac.command   double-click start (download Node.js if needed)
scripts/windows start scripts, Windows voice in/out
scripts/unix    start script for macOS and Linux
tools/          xpudp.cjs (read datarefs, send commands from the terminal)
tools/xp11-navdata  optional: US nav data from the public FAA CIFP for X-Plane 11
test/           unit tests (npm test)
```

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), especially the part about testing in the simulator.

## Disclaimer

For flight simulation only. Not affiliated with the Zibo mod team, Laminar Research, Boeing or SimBrief. This repository does not include X-Plane, the Zibo aircraft or any navigation data.

## License

[MIT](LICENSE)
