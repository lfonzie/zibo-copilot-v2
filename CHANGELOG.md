# Changelog

## Unreleased: logbook totals and CSV export (15/12/2026)

* Logbook page: "Totals by month" (flights, block and air time, landings, average grade, average and softest
  touchdown) for finished flights, and "Export CSV" (one line per flight, times in UTC, opens in Excel or another
  logbook; text that a spreadsheet would run as a formula is neutralized). `/api/logbook/totals`, `/api/logbook.csv`.

## Unreleased: update from the app (15/12/2026)

* Settings > Check for updates / Update now (only on the PC, only when the pilot presses it): downloads the newest
  commit of the GitHub repository in `package.json` as GitHub's tar.gz, checks it is the copilot, writes every file
  next to its target first and then renames them into place (a failure part-way changes nothing). `config.json`,
  `access-code.txt`, `flights/`, `cache/` and `runtime/` are never touched; a git clone is refused (use git pull). The
  installed version is kept in `runtime/version.json` ("unknown" for a copy unzipped by hand). With the start scripts
  the copilot restarts by itself. Files removed upstream stay until a fresh download.

## Unreleased: easy install (15/12/2026)

* One double-click to start: `Start-Windows.cmd` (Windows) and `Start-Mac.command` (macOS; `scripts/unix/start.sh` on
  Linux). When the computer has no Node.js 18+, the current Node.js LTS is downloaded from nodejs.org into
  `runtime/node` inside the copilot folder (checked against the official SHA-256 list; nothing installed in the
  system). Windows also gets a "Zibo Copilot" desktop shortcut, made once.
* Settings in the app (Status, Settings; only on the PC running the copilot): SimBrief Pilot ID, X-Plane folder and
  phone access, saved in `config.json` keeping every other setting. They open by themselves on the first start. With
  the start scripts the copilot restarts to apply them; with `npm start`, restart it. With phone access on, the
  pairing link is shown there too (on Windows the server window is hidden).
* X-Plane folder auto-detect reads X-Plane's own list of install folders (`x-plane_install_12.txt`, then `_11`), so
  X-Plane installed anywhere (another drive, Steam) is found; a folder counts when it has `Resources` or `Output`.
* Messages that said "set xplane.dir in config.json" now point to Settings. `ZC_CONFIG_FILE` picks another settings
  file (tests).

## Unreleased: review follow-ups for phases 5 to 8 (14/12/2026)

* EFB: a saved SimBrief plan older than 24 h is not reloaded; visibility given as text ("1 1/2", "1/2", "M1/4") is
  read, so the flight category is right; a METAR without a wind direction shows no wind components (it showed 0);
  runway wind uses the steady wind for a headwind and the gust for a tailwind and the crosswind; METAR requests time
  out after 8 s; only the header of `earth_fix.dat` is read; tests for transition altitude and the briefing.
* Voice: "confirm" heard while the copilot is still asking "Confirm, ...?" is ignored (the microphone hearing the
  copilot); the after takeoff, shutdown and secure flows need a clear recognition too; "cancel" drops queued speech
  (warnings stay); the first Windows line gets more time while PowerShell starts.
* X-Plane 12 web API: names not found are asked again every 30 s (it was 60); found names leave the retry list; REST
  calls time out after 5 s; one lookup at a time; an unknown `xplane.transport` value is reported.
* Status panel: "Zibo loaded" follows the live data (it stayed on after changing aircraft); the helper is installed only
  into a folder with `b738.acf`, not again when identical, and each install keeps its own backup; the Zibo folder is
  found through symlinks and junctions, in a fixed order; "Airport maps" is red with 0 airports; the PC voice
  listener does not count on macOS and Linux; the install answer stays visible.
* App: the Zibo textures are not downloaded on phones; the CDU "Zibo look" is optional like the MCP and overhead (button
  in the CDU tab), as this changelog already said.
* Taxi: typed "A 1" is A1; "to" inside the route is ignored; letters are not joined across commas ("A, B" is not AB).

## Unreleased: phase 8a on the open source layout (14/12/2026)

* Phase 8a (old pull request #16: overall quality and fixes from the first use) moved into `src/`, `public/` and
  `scripts/windows/`.
* `scripts/windows/keep-server.ps1` keeps the server running (restart after 3 s, log in `flights/server.log`, rotated at
  2 MB); `start.cmd` starts it.
* Status panel in the app (`/api/health`): X-Plane data, Zibo loaded, xlua helper (missing or outdated after a Zibo
  update, with an "Install the helper" button on the PC only, dated backup), PC voice listener, airport maps, plan.
* The Zibo folder is found under `Aircraft` (b738.acf with the Zibo xlua scripts) or set with `xplane.ziboDir`.
* UDP: everything is subscribed again when the Zibo finishes loading, when an aircraft or situation is loaded, and 20,
  60 and 120 s after X-Plane comes back (a subscription made before a dataref exists stays dead).
* Taxi route on the map from an ATC clearance, by voice or typed ("taxi via juliet hold short three six right",
  `src/lib/taxi.cjs`), on the scenery taxi network, stopping before the runway protected zone. It only draws.
* Optional "Zibo look" for the CDU, MCP and overhead from the Zibo's own textures, read from the local install at run
  time (DDS converted to PNG in a worker thread, cached in `cacheDir`, never committed). The drawn panels stay default.
* F/O flight director and course on the MCP; STANDBY POWER shows three positions; own aircraft silhouette on the map;
  CDU line select keys placed on the measured line heights.
* `docs/IDEIAS.md`: ideas and next candidates.

## Unreleased: phase 7a on the open source layout (13/12/2026)

* Phase 7a (old pull request #15: X-Plane 12 readiness) moved into `src/lib/sim-xp11.cjs` and `src/lib/sim-xp12.cjs`.
  The simulator connection is an adapter: UDP (default, X-Plane 11 and 12, same code as before) or the official
  X-Plane 12 web API (REST for ids, WebSocket for values, writes and commands; CDU strings decoded from base64).
* Choose it with `xplane.transport` (`udp` or `webapi`, env `ZC_XP_TRANSPORT`) and `xplane.webApiPort` (default 8086,
  env `ZC_XP_WEBAPI_PORT`). The web API needs Node 22 or later (built-in WebSocket); with an older Node the copilot
  says so in the console and stays disconnected.
* Version profiles (`profiles/xp12.json`) work with both: renamed datarefs are re-subscribed and renamed commands mapped
  through the adapter.
* `test/fake-xplane12.cjs` (REST plus a hand-written WebSocket) and `test/xp12.test.cjs` run the real server against it.
* Fixed in review: one unknown dataref name made a whole lookup fail and blanked most of the CDU (now retried name by
  name); on Node 22 a refused WebSocket never closed, so the copilot started before X-Plane never connected (error,
  close and a 5 s timeout now all end it); Zibo datarefs that appear after the copilot started are found (asked
  again every 30 s).

## Unreleased: phase 6a on the open source layout (13/12/2026)

* Phase 6a (old pull request #14: voice) moved into `src/lib/fala.cjs`, `src/voice.cjs`, `src/server.cjs` and
  `scripts/windows/`. Details in `docs/VOZ.md`.
* Speech priority queue in `src/voice.cjs` for the Windows, macOS and Linux voices: warnings first, then callouts, then
  readbacks; a readback that waited more than 8 s is dropped, and a warning already waiting is not queued twice. The
  browser voice is unchanged.
* Windows voice: `voice.windowsVoice` is now `auto` (OneCore "Microsoft Mark" through WinRT, "Microsoft David" as
  fallback) or a voice name. `tts.ps1` answers "done" after each line; `tts.ps1 -Test` checks the voice silently.
* Critical voice commands heard with low confidence (under 0.80) are read back as "Confirm, gear up?" and run only on
  "confirm" within 10 s ("negative" or any other command drops them). Typed and app commands are not asked.
* The PC listener drops a phrase equal to one the copilot said in the last 6 s (`/api/voice-state`).
* Push-to-talk on a joystick button: the xlua helper creates `copilot/push_to_talk` and `copilot/ptt`; the PC key can be
  changed (`voice-ptt.ps1 -PttKey`).

## Unreleased: phase 5b on the open source layout (13/12/2026)

* Phase 5b (old pull request #13: EFB) moved into `src/lib/efb.cjs`, `src/server.cjs` and `public/index.html`.
* En route panel in the Plan tab: next fix and distance remaining (the Zibo FMC `fms/dist_to_dest` when it has one,
  else along the SimBrief route), ETA at the current ground speed, top of descent (the Zibo FMC `fms/vnav_td_dist`,
  else a 3:1 + 10 nm estimate, labelled as such), fuel on board against the SimBrief plan, distance off track.
* Departure and arrival briefing: airport, elevation and transition altitude/level from the installed scenery (`1302`
  rows of apt.dat), the planned runway with heading and length, head and crosswind from the METAR, decoded weather
  with flight category and QNH, the TAF in groups, and a route card (SID/STAR, cruise, time en route, alternate, cost
  index, planned fuel).
* AIRAC by region from the Custom Data header in `xplane.dir`, with the cycle dates.
* The last SimBrief plan is kept in `<cacheDir>/route.json` (env `ZC_ROUTE_FILE`) and reloaded when the server restarts.

## Unreleased: phase 5a on the open source layout (13/12/2026)

* Phase 5a (old pull request #12: airport diagrams from the installed scenery) moved into `src/lib/aeroportos.cjs`.
* The X-Plane folder comes from `xplane.dir` (no fixed `C:\X-Plane 11`), the index cache goes to `cacheDir`
  (default `cache/`, env `ZC_CACHE_DIR`), and X-Plane 12's `*GLOBAL_AIRPORTS*` entry (Global Scenery) is read too.
* Fixed in review: the index was built on the main thread and froze the copilot (UDP, callouts, app) for seconds
  on the first start or after a scenery change; it now runs in a worker thread. Pack folders with accents (UTF-8
  scenery_packs.ini) were skipped. An unreadable apt.dat or an unwritable cache no longer turns the maps off, and the
  origin/destination diagrams retry while the index is being built.

## Unreleased: phase 4 on the open source layout (13/12/2026)

* Phase 4 (old pull request #11: 737NG overhead panel in the app) moved into `src/lib/overhead.cjs`, `src/server.cjs`
  and `public/index.html`. The overhead datarefs join the base list, so `profiles/xp12.json` can rename them too.
* Fixed in review: a tap on the overhead during a checklist or flow waited in the queue and moved the switch when it
  ended; it is now refused at once ("Unable, checklist in progress"). GRD PWR only on the ground with GRD POWER
  AVAILABLE lit. APU GEN 1/2 are always sent on a tap (the shared APU GEN OFF BUS lamp made the second one answer
  "already on bus" without sending it). The APU ON position is not offered (it was always refused).

## Unreleased: phase 3 on the open source layout (13/12/2026)

* Phase 3 (old pull request #10: logbook and post-flight debrief) moved into `src/lib/debrief.cjs` and
  `public/debrief.html`.
* The logbook is plain files in `<flightsDir>/logbook` (`<id>.json` per flight, `<id>.jsonl` for samples and events)
  instead of `node:sqlite`, which only exists from Node 22.5; the copilot keeps working on Node 18 and later.

## Unreleased: phase 2 on the open source layout (13/12/2026)

* Phase 2 (old pull requests #7 to #9: flight phases, interactive 737NG checklists, fuller flows and overhead
  commands) moved into `src/lib/fases.cjs`, `src/lib/checklists.cjs` and `src/server.cjs` on top of phase 1.
* Zibo inspection helpers moved to `tools/faixa-dataref-zibo.cjs` and `tools/manipuladores-zibo.cjs`; they read the
  cockpit file from `xplane.dir` (or `ZC_ZIBO_OBJ`) instead of a fixed C:\ path.
* Fixed (were in the old pull requests): "after landing flow" ran the landing flow (speedbrake arm, landing lights);
  flow and checklist names now match exactly. "gear off" moved the lever after a cancel; a single "gear off" now
  answers "Unable, gear in transit" while the legs move, and a flow stops waiting on cancel.
* Fixed: the flight phase could stay in climb, cruise or approach with the aircraft parked; 5 s on the ground and slow
  now goes back to preflight (engines off) or taxi in.
* "Positive rate" is said at 30 ft with a climb, as before phase 2 (it had moved to 400 ft); the speedbrake call comes
  just after touchdown again.
* New setting `foCallouts` (default `copilot`): the copilot says 80 knots, V1, rotate and positive rate unless it is set
  to `zibo` or `auto`. Following the Zibo dataref by default could leave nobody calling V1 when the dataref is missing.
* While a checklist or flow runs, other commands answer "Unable, checklist in progress" at once instead of waiting.
  A cancelled single command is confirmed with "Cancelled".
* A normal glideslope low down (about -700 fpm below 3000 ft) now counts as an approach, so short hops and a second
  approach after a go-around get the approach callouts; the approach callouts run whenever descending low, as before.
* The after takeoff flow never moves the gear lever on the ground or when "gear up" did not happen.

## Unreleased: phase 1 on the open source layout (13/12/2026)

* Phase 1 (old pull requests #1 to #6) moved into `src/`, `src/lib/` and `test/`, on top of the configurable version.
* Readbacks keep the newer "wait until the sim shows it" check (heading also across 360/000); the altimeter now uses
  `src/lib/altimetro.cjs`: the range check in the old code was inside a comment, so values like 500 or 3300 were sent
  to the sim instead of "Unable, altimeter".
* The phone pairing code is in `access-code.txt` (setting `accessFile`, env `ZC_ACCESS_FILE`), not in git. The phone
  link is printed only when `bindAddress` opens the app to the home network.
* Tests use `ZC_HTTP_PORT`, `ZC_XP_PORT`, `ZC_VOICE=none` and `ZC_ACCESS_FILE`.
* Fixed: the AIRAC updater looked for its helper scripts in a `ferramentas` folder that no longer exists.
* Numbers typed in groups ("7 7 0 0", "10 000", "29 92") still work with the new phrase parser; "ten thousand",
  "fourteen thousand", "fifteen hundred" and "twenty five hundred" now give the right number (before: 1010, 1000, ...).
* Real gear, flap and PFD (FMA) datarefs are used only after they have been seen non-zero once; a dataref missing in a
  Zibo build reads 0, and the levers / MCP lights are used until then.
* A phone that is not paired loads the page and sees how to pair; everything under `/api` still needs pairing.
* Command queue: after a timeout the next command waits until the slow one has stopped (at most 2 s more).

## Unreleased: phase 5, airport maps (28/11/2026)

* Airport diagrams on the map from the scenery installed in X-Plane (lib/aeroportos.cjs): pavement, runways with their numbers, the taxi route network with taxiway names (labelled like the yellow signs) and gates/parking with their names. Scenery packs are read in `scenery_packs.ini` order, so a custom airport wins over Global Airports, as in the sim.
* An index of the 37,049 installed airports is built in the background on the first start (about 6 s) and cached in `cache/`; it is rebuilt when an apt.dat changes. One airport is read in under 15 ms.
* The diagrams of the SimBrief origin and destination load with the plan, and the airport the aircraft is at (within 8 nm) every 30 s. They show from zoom 13; the map now zooms to 19.

## Unreleased: phase 4, overhead panel (28/11/2026)

### Added

* New "Overhead" tab, grouped like the 737NG overhead. It covers:
  * electrical, APU, fuel, hydraulics, air conditioning and bleed;
  * anti-ice, engine start and IRS, lights and signs.
* It shows 49 switches with their real Zibo positions and 45 annunciators, lit in their real colours. FLT ALT and LAND
  ALT are also shown.
* One table (`lib/overhead.cjs`) drives both the server and the app. It holds the command, the position dataref and
  the positions of each switch, all taken from `b738_cockpit.obj`. No dataref or command is sent to the browser.
* Moving a switch from the app goes through the command queue, and each move is confirmed by the sim position or by
  its lamp. Some moves are refused:
  * engine start GRD and IRS ATT;
  * IRS OFF in flight;
  * the battery (shown only).
* Engine start levers and fire handles are not on the app at all.
* Generator, APU generator and ground power are spring switches. GEN 1/2 are sent only while their OFF BUS lamp is
  lit; GRD PWR only on the ground with GRD POWER AVAILABLE lit; APU GEN on every tap (see the phase 4 port above).
* "APU off" voice command.
* A dataref used by two features is subscribed once and copied to both names.

## Unreleased: phase 3, flight debrief (28/11/2026)

### Added

* Local logbook (`lib/debrief.cjs`); first written with `node:sqlite`, now plain files (see the phase 3 port above).
  A flight starts at pushback or taxi and ends at shutdown. It keeps:
  * origin, destination, route, AIRAC and cruise level from SimBrief;
  * block out, takeoff, landing and block in times;
  * fuel at each of those moments, against the SimBrief trip and landing fuel;
  * samples every 2 s for the flown profile, and the planned profile;
  * touchdown sink rate (last airborne value) and peak G (`sim/flightmodel/forces/g_nrml`);
  * phase changes, go-arounds, the copilot's warnings, and each checklist with its open items.
* Analysis of the whole flight, not just the landing:
  * approach stability at 1000 and 500 ft, plus the share of the final approach that was unstable (only the last
    approach counts after a go-around);
  * speed against VREF;
  * flap overspeeds and configuration warnings;
  * the 8 normal checklists done;
  * touchdown.
* Grade: each area is scored 0 to 100, then a weighted overall. A go-around is counted but does not lower the grade.
  A flight in progress has no grade.
* Post-flight report at `/debrief.html`, linked from the map:
  * logbook list;
  * area grades;
  * times, and fuel flown against plan;
  * approach and landing, and procedures;
  * vertical profile flown against planned;
  * final approach speed against the stable band;
  * event timeline.
* No phase changes or logging while X-Plane has no position (loading or at the menu).

## Unreleased: phase 2, third part (28/11/2026)

### Added

* Overhead commands, each confirmed by the switch position: probe heat, bleeds, window heat, engine and wing anti-ice,
  fuel pumps (centre pumps only switched off, on as required), electric hydraulic pumps, isolation valve, packs,
  engine start switches (never stepped towards GRD) and IRS (OFF refused in flight).
* Flows follow the 737NG procedures more closely: before taxi (probe heat, isolation valve, start switches CONT),
  after takeoff (gear up, then OFF once the legs are up; start switches OFF; packs AUTO), a new landing flow (start
  switches CONT, speedbrake arm, landing lights), after landing and shutdown (fuel pumps, electric hydraulic pumps),
  and a new secure flow (window heat, packs, IRS off).
* Switches whose command direction is not documented (packs, isolation valve) find it by watching the first step.

## Unreleased: phase 2, second part (28/11/2026)

### Added

* 737NG normal checklists on the real Zibo switches (`lib/checklists.cjs`): before start, before taxi, before
  takeoff, after takeoff, descent, approach, landing, shutdown and secure, with the Boeing challenge and response
  items. New verified items: no smoking sign, rudder and aileron trim, generators on bus, probe heat, anti-ice,
  isolation valve, engine start switches, engine start levers, engine bleeds, packs, gear up and off, flaps up with
  no slat lights, landing altitude, fuel pumps, electric hydraulic pumps, IRSs and window heat.
* Positions read from the Zibo cockpit: manipulator and animation data from `b738_cockpit.obj` (new tools
  `ferramentas/manipuladores-zibo.cjs` and `faixa-dataref-zibo.cjs`), annunciators from the cockpit objects.
* Interactive voice checklists: manual items ("Flight deck door", "Recall") wait for the pilot's answer ("checked",
  "set", "completed", "closed and locked", "clear"...); "repeat" or "say again" reads the item again; "skip" leaves
  it open; an item that fails is read with "Check" and, after "checked", the copilot reads the sim again. Items with no
  answer in 30 s stay open, and the end of the checklist lists what is open.
* "Resume checklist" continues a cancelled checklist from the item where it stopped.
* PC voice grammar: the answers and the new checklists.

## Unreleased: phase 2, first part (28/11/2026)

### Added

* Flight phase state machine (`lib/fases.cjs`): preflight, pushback, taxi out, takeoff, climb, cruise, descent,
  approach, landing, go-around, taxi in, shutdown; rejected takeoff, step climb, touch and go and a flight loaded in
  the air are handled; conditions must hold for a few seconds so gusts and bounces do not flip the phase. The app
  shows the phase, with the usual next checklist or flow as a tooltip.
* Go-around detected by TO/GA on the FMA or by climb with high thrust below 3000 ft: "Go around", and the approach
  callouts start over.

### Changed

* No double callouts with the Zibo: the Zibo first officer (FMOD pack) says 80 knots, V1, rotate and positive rate
  when `laminar/b738/fmodpack/disable_fo_callout` is 0; the copilot now says them only when that option is off. "One
  thousand to go" stays (commented out in the Zibo).
* The Zibo GPWS already says "one thousand" and "five hundred"; the stabilized calls are now just "Stabilized",
  "Stable" or "Not stabilized, gear, flaps".
* Takeoff and approach callouts follow the phase instead of the old ground/airborne flags; the flight is saved one
  minute after entering taxi in.

## Unreleased: phase 1, last part (28/11/2026)

* Phrase parsing moved to `lib/frases.cjs` (now `src/lib/frases.cjs`) with unit tests (numbers, flaps, autobrake, transponder).
* Fixed: "speed one twenty" gave 21 and "two fifty" gave 52; group reading now gives 120 and 250. Also accepted:
  "tree", "fife", "oh", "eleven" to "ninety", "flaps two five", "autobrake r t o", "transponder alt off" and "on".
* Fixed: "autobrake two" could match "two" inside another word; now whole words only.

## Unreleased: phase 1, fifth part (28/11/2026)

### Fixed

* `atualizar-airac-faa.ps1` deleted everything in `Custom Data` before copying the new cycle, with no copy of what was
  there: a failed copy or a cycle X-Plane refuses left the sim without the working nav data. Now
  (`tools/xp11-navdata/custom-data-backup.ps1`):
  * the current Custom Data is copied to `%LOCALAPPDATA%\zibo-copilot\navdata\custom-data-backups\<date-time>` first, and the copy
    is checked (file count and bytes) before anything is deleted; the newest 3 backups are kept;
  * if the install fails, the backup goes back automatically;
  * `-Restaurar` puts back the newest backup (or `-Backup <name>`), `-Listar` shows them;
  * a merge or validation script that exits with an error now stops the install too.

### Added

* `tools/xp11-navdata/testar-custom-data-backup.ps1`: 10 checks in temporary folders, never touching the real X-Plane folder.

## Unreleased: phase 1, fourth part (28/11/2026)

### Security

* The server listened on every network interface with no login: any device on the Wi-Fi could send cockpit commands,
  and any web page open in the PC browser could POST to `localhost:8790`. Now (`lib/acesso.cjs`):
  * this PC needs no login (the voice listener and the PC browser work as before);
  * other devices are paired once with a link printed in the server window (`/pair?code=...`, also at `/api/pairing`
    from the PC); the phone keeps an HttpOnly cookie for a year; unpaired devices get 401 and the app explains how
    to pair;
  * POSTs whose Origin is another site are refused (403), and so is a Host that is not localhost or an IP address
    (DNS rebinding).
* The pairing code is in `access-code.txt`, out of git. Delete it to unpair every device.

## Unreleased: phase 1, third part (28/11/2026)

### Added

* Command queue (`lib/fila.cjs`): voice, typed and app commands run one at a time in the order given. A checklist or
  flow no longer overlaps with another command or flow; up to 3 can wait, then the copilot says "Unable, busy".
* "Cancel", "stop", "disregard" or "belay that" stop the running checklist or flow before the next item ("before start
  checklist cancelled") and drop the commands waiting behind it. With nothing running: "Nothing to cancel".
* Time limit: 10 s for a single command, 2 min for a checklist or flow; then "Timed out" and the queue moves on.

### Fixed

* The PC voice listener waited up to 30 s for each answer, so it could not hear anything while a flow ran. It now
  sends each phrase without waiting (the server reads back out loud), and the grammar has "cancel", "stop" and
  "disregard".
* Two checklists at once answered "Checklist in progress" only to the second one, while flows could run on top of
  each other; the queue replaces that guard.

## Unreleased: phase 1, second part (28/11/2026)

### Fixed

* The FMA was guessed from the MCP button lights, so it showed no armed modes and could show the wrong pitch mode
  (LVL CHG lit showed "MCP SPD" in the pitch column; VNAV was always "VNAV"). It now reads the Zibo PFD datarefs
  `laminar/B738/autopilot/pfd_spd_mode`, `pfd_hdg_mode`, `pfd_alt_mode`, `pfd_hdg_mode_arm` and `pfd_alt_mode_arm`, with
  the value table from the Zibo's `B738.glaresheild.lua` (`lib/fma.cjs`). Armed modes show in white below the active
  ones, as on the PFD (VNAV PTH, VNAV SPD, ALT ACQ, ROLLOUT, FLARE, G/P, FAC and the others). Falls back to the old
  logic if those datarefs never arrive.
* The landing checklist said "Down, three green" with only the lever down, and checked flaps by the lever. It now
  reads the three gear legs (`sim/aircraft/parts/acf_gear_deploy[0..2]`) and the flap surface
  (`sim/flightmodel2/wing/flap1_deg[0]`), the datarefs the Zibo reads, and says "In transit" or "30, in transit"
  while they move. Same for the before takeoff flaps item, the stabilized approach check, "Gear not down",
  "Autobrake not set", "Speedbrake not armed" and the flap overspeed warning (now by the flaps actually out).
* The app shows "15 moving / DN" style configuration from the real surfaces.

## Unreleased: phase 1, first part (28/11/2026)

### Fixed

* "Altimeter 2992" was read as 2992 hPa and refused ("Unable, altimeter"); now 2700..3200 is inHg without the dot,
  900..1100 is hPa and 27..32 is inHg. The readback uses the pilot's unit ("QNH 1013 set", "Altimeter 29.92 set").
* Speed, heading, altitude, flight level, parking brake, squawk, minimums, altimeter and STD were confirmed out loud
  without checking the sim. Now the copilot waits for the sim readback and says "not confirmed" when it does not come.
* Commands (voice, typed, MCP and CDU buttons) went out with the sim paused loading, closed or silent. Now they are
  refused with "Unable, no data from the simulator" (HTTP 503 for MCP and CDU).
* `mcpSpd`, `mcpHdg` and `mcpAlt` were declared twice and `cmdA` repeated `apCmdA`; the duplicates are gone and the
  server warns at startup if a dataref is subscribed twice.
* A second flight in the same session saved a GPX with both flights. Each saved flight now starts a new track, and the
  map clears the old line.

### Added

* `test/fake-xplane.cjs`: fake X-Plane (RREF, DREF, CMND) and `npm test` (11 tests).
* `CLAUDE.md`, `ROADMAP.md`, `CHANGELOG.md`.
