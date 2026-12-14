# Checks still to do in X-Plane

Collected on 2026-12-14 from the pull requests of the old repository (closed when the repository was recreated with a clean history). Nothing below has been flown yet. Tick items off here as they are checked with the Zibo loaded, on X-Plane 11 and 12.

## Track per flight and verified set commands (old PR #17)

- [ ] Speed, heading, FL, altitude, squawk, minimums, altimeter (2992 and 1013), standard: "set" reply and the value on the MCP/EFIS.
- [ ] Parking brake set/release on the Zibo (if it says "not confirmed", the Zibo does not accept the dataref directly).
- [ ] Start APU: switch goes to START and back to ON.
- [ ] Two flights in a row without restarting the server: the map resets and the 2nd GPX only has the 2nd flight.
- [ ] Navdata check script with good and bad navdata.

## Phase 1: reliability on the open source layout (old PR #18)

### Still to check in X-Plane with the Zibo (XP11 and XP12)

1. Say/type "altimeter 2992", "QNH 1013", "altimeter 29.92", "altimeter 3300" (must refuse); with STD on, the altimeter command must leave STD.
2. "speed 250", "heading 360", "flight level 120", "squawk 7700", "minimums 200", "parking brake set": each read back only after the MCP/panel shows it.
3. FMA strip matches the PFD during takeoff (N1, LNAV/VNAV armed then active) and an ILS (VOR/LOC and G/S armed then active).
4. Gear and flaps: the app shows "in transit" while moving.
5. Start a flow and say "cancel": it stops.
6. Close X-Plane with the app open: commands answer "Unable, no data from the simulator".
7. Phone (only if `bindAddress` is 0.0.0.0): open the pairing link once; another unpaired device sees the "not paired" screen.

## Phase 2: flight phases, interactive checklists and flows on the open source layout (old PR #19)

### Still to check in X-Plane with the Zibo (XP11 and XP12)

1. Overhead command directions: packs, isolation valve, engine start switches (never towards GRD), IRS.
2. Switch positions read by the checklists match the cockpit.
3. After takeoff flow in the air: waits for the legs, then gear lever OFF. On the ground: lever untouched.
4. Phase sequence on a full flight, a go-around and a short ILS hop; "Localizer alive", "Stabilized" at 1000 ft, "Stable" at 500 ft.
5. Checklists by voice on the PC push-to-talk: checked, repeat, skip, cancel, resume.

## Phase 3: logbook and post-flight debrief on the open source layout (old PR #20)

### Still to check in X-Plane with the Zibo (XP11 and XP12)

1. A full flight creates `flights/logbook/<id>.json` and `.jsonl`; "Flight saved. Debrief ready." at shutdown.
2. `/debrief.html` shows the flight with a sensible grade, fuel and times.
3. Touchdown sink rate and G look right.

## Phase 4: 737NG overhead panel in the app on the open source layout (old PR #21)

### Still to check in X-Plane with the Zibo (XP11 and XP12)

1. Each knob and switch moves the right way: engine start, IRS, packs, isolation valve, APU, crossfeed.
2. Fuel pumps from the app really switch the Zibo pumps (LOW PRESSURE lamps follow).
3. GEN 1/2, APU GEN 1/2 and GRD PWR put the source on the bus; full shutdown from the app (APU GEN 1 and 2 ON with engines running, then engines off).
4. Annunciator lamps light in the right state; FLT ALT and LAND ALT sensible.
5. On a phone: the Overhead tab works by touch.

## Phase 5a: airport diagrams from the installed scenery on the open source layout (old PR #22)

### Still to check in X-Plane (XP11 and XP12)

1. First start with `xplane.dir` set: callouts and the app keep responding while the index builds.
2. At the gate, the airport diagram appears within 30 s; after SimBrief, origin and destination diagrams appear.
3. On XP12: Global Airports are found; a custom SBGR/SBSP scenery wins over them.

## Phase 5b: EFB (progress, T/D, fuel, briefing, AIRAC) on the open source layout (old PR #23)

### Still to check in X-Plane (XP11 and XP12)

1. `laminar/B738/fms/vnav_td_dist` and `fms/dist_to_dest` agree with the FMC PROGRESS page.
2. The Plan tab shows "FMC" with a route in the FMC and falls back to "route" / "3:1 estimate" without one.
3. The briefing shows the transition altitude where the scenery has it.
4. After loading a plan and restarting the server, the plan is still there.

## Phase 6a: voice priority, confirmation of critical commands, joystick PTT on the open source layout (old PR #24)

### Still to check on Windows / in X-Plane (XP11 and XP12)

1. `scripts/windows/tts.ps1 -Test`, live speech with Mark (or David), no overlap between lines.
2. Joystick button bound to `copilot/push_to_talk` moves `copilot/ptt` and the listener hears while held.
3. A low-confidence "gear up" or "flaps" gets "Confirm, ...?"; confirm, negative and the 10 s expiry work.
4. A full before taxi checklist with the Windows voice ends without "No answer"; cancel during a checklist.

## Phase 7a: simulator adapters (UDP and X-Plane 12 web API) on the open source layout (old PR #25)

### Still to check in a real X-Plane 12 (web API mode)

1. Zibo dataref and command names are the same; `laminar/B738/fmc1/Line*` are `data` datarefs.
2. Start the copilot before X-Plane and before the Zibo is loaded: values and CDU appear.
3. Restart X-Plane while the copilot runs: values, CDU, altimeter/STD and an MCP command work again.

## Phase 8a: status panel, server supervisor, taxi route, Zibo look on the open source layout (old PR #26)

### Still to check in X-Plane with the Zibo

1. Restart X-Plane while the copilot runs: CDU, overhead and FMA come back; reload the aircraft.
2. Status panel and "Install the helper" (backup appears, CDU mirror works after an aircraft reload).
3. "taxi via ... hold short ..." at an airport with 1204 zones: the line stops at the right hold point.
4. F/O FD, course R and STANDBY POWER display.
5. Zibo look on the PC and the CDU on a phone (memory, layout, load time).
6. `start.cmd` with `keep-server.ps1`: restart after a crash, `flights\server.log` written.

## Review follow-ups for phases 5 to 8 (old PR #27)

### Still open (not in this PR)

- Web API: hz 0 sends no unsubscribe.
- Missing datarefs: undefined on the web API vs 0 on UDP.
- DDS edges for sizes that are not a multiple of 4.
- No test for the taxi server command.
- The browser-speech confirm guard is not covered.

### To check in X-Plane (owner)

- MCP altitude at cold and dark: does "Zibo loaded" show?
- CDU look toggle.
- Confirm question with the Windows voice.
- METAR wind display.
- Cancel during a long callout.
