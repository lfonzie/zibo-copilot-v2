# Roadmap

Phases run in order. Each item moves to the CHANGELOG when it is merged and tested.

## Phase 1: reliability (ported to the open source layout on 13/12/2026; to fly in X-Plane 11 and 12)

* [x] Altimeter hPa/inHg conversion, including 2992 without the dot
* [x] Confirm commands only after the sim readback (speed, heading, altitude, park brake, squawk, minimums, baro, STD)
* [x] Refuse commands when the sim is silent or disconnected
* [x] Remove duplicated datarefs (and warn at startup if one comes back)
* [x] Consecutive flights: each saved flight starts a new track and map line
* [x] Fake X-Plane for tests without the sim
* [x] FMA: active versus armed modes (Zibo `pfd_*_mode` datarefs)
* [x] Real gear and flap position, not only the levers
* [x] Command queue: one at a time, cancel, timeout
* [x] Local authentication for remote control (phone)
* [x] AIRAC updater: backup and rollback
* [x] Unit tests for the parser (numbers, flaps, autobrake, transponder)

Phases 2 to 8 exist as old stacked pull requests (#7 to #16) on the old folder layout; each will be ported the same
way, one phase at a time.

## Phase 2: contextual copilot (next)

Flight phase state machine (preflight to shutdown, with go-around); checklists and flows from documented 737NG procedures
and what the Zibo really does; interactive voice checklists (confirm, repeat pending, cancel, resume); no duplicates of the
Zibo's own callouts.

## Phase 3: flight debrief

Local SQLite logbook; times, fuel, planned versus flown profile, touchdown rate and G, approach stability, deviations,
go-arounds, procedure compliance; post-flight report.

## Phase 4: overhead panel

Electrical, APU, fuel, hydraulics, lights, anti-ice, pressurisation, packs and bleed, on real Zibo datarefs; iPhone first.

## Phase 5: navigation and EFB

Map and vertical profile; airport maps from installed scenery (runways, taxiways, gates); SimBrief briefing; METAR and
TAF; fuel planned versus actual; distance, ETA, top of descent; AIRAC cycle per region.

## Phase 6: voice

Offline recognition (Whisper local or other) without hurting sim FPS; joystick push-to-talk; confidence and confirmation
of ambiguous commands; callout priority; ignore its own synthesized voice; a more natural first officer voice.

## Phase 7: X-Plane 12

Separate adapters for XP11 (UDP) and XP12 (official REST and WebSocket API), without forcing a migration.

## Phase 8: overall quality

Look at FS2Crew, XChecklist, Little Navmap, Volanta and the Zibo EFB for ideas (no proprietary code); modularity,
performance, install, diagnostics, recovery, mobile.
