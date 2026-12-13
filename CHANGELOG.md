# Changelog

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
