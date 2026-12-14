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

Phases 1 to 8 were ported from the old stacked pull requests (#1 to #16) to this layout (pull requests #18 to #26),
each with independent reviews; none is flight-tested yet. Next: flight tests, the review follow-ups listed in those
pull requests, then the candidates in `docs/IDEIAS.md`.

## Phase 2: contextual copilot (ported, #19)

Flight phase state machine (preflight to shutdown, with go-around); checklists and flows from documented 737NG procedures
and what the Zibo really does; interactive voice checklists (confirm, repeat pending, cancel, resume); no duplicates of the
Zibo's own callouts.

## Phase 3: flight debrief (done, #10)

Local logbook in plain JSON files; times, fuel, planned versus flown profile, touchdown rate and G, approach stability, deviations,
go-arounds, procedure compliance; post-flight report.

## Phase 4: overhead panel (done, #11)

Electrical, APU, fuel, hydraulics, lights, anti-ice, pressurisation, packs and bleed, on real Zibo datarefs; iPhone first.

## Phase 5: navigation and EFB (done, #12 and #13; terrain profile left)

Map and vertical profile; airport maps from installed scenery (runways, taxiways, gates); SimBrief briefing; METAR and
TAF; fuel planned versus actual; distance, ETA, top of descent; AIRAC cycle per region.

## Phase 6: voice (done, #14; Whisper waits for a download OK)

Offline recognition (Whisper local or other) without hurting sim FPS; joystick push-to-talk; confidence and confirmation
of ambiguous commands; callout priority; ignore its own synthesized voice; a more natural first officer voice.

## Phase 7: X-Plane 12 (adapters done, #15; not tried on X-Plane 12)

Separate adapters for XP11 (UDP) and XP12 (official REST and WebSocket API), without forcing a migration.

## Phase 8: overall quality (#16)

Look at FS2Crew, XChecklist, Little Navmap, Volanta and the Zibo EFB for ideas (no proprietary code); modularity,
performance, install, diagnostics, recovery, mobile.
