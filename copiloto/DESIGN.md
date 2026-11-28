# X-Plane Copilot (Zibo 737) — design, 27/11/2026

## Why
The pilot wants a first officer he can use from the phone or a browser while flying the Zibo 737 in X-Plane 11:
moving map, cockpit actions by voice or touch, PM callouts, and SimBrief flight plans. Everything in English.

## Approach (chosen: 1)
1. **Local web app served by the PC (chosen).** Node server talks UDP 49000 to X-Plane and serves one page
   to any browser on the home Wi-Fi. No app store, no install on the phone.
2. X-Plane plugin (C++): faster data, but crashes with the sim and needs a toolchain. Rejected.
3. Native iOS app: better mic access, needs Xcode/Mac and a developer account. Rejected.

## Scope v1 (tonight)
- Moving map (Leaflet + OpenStreetMap): aircraft symbol, trail, SimBrief route.
- Data strip: IAS, GS, ALT, V/S, HDG, flaps, gear, N1, MCP SPD/HDG/ALT, V1/VR/V2, FPS, sim paused.
- Commands by button or voice (browser Web Speech, en-US, push to talk), fixed phraseology, no AI:
  flaps <detent>, gear up/down, speed/heading/altitude <n> (MCP), LNAV, VNAV, level change, heading select,
  command A, landing/taxi/strobe/beacon/logo lights on/off, parking brake set/release.
  Each command is read back aloud and verified against the sim state.
- PM callouts spoken by the PC (Windows TTS, Microsoft David): "eighty knots", "V one", "rotate",
  "positive rate", after landing "speedbrakes up" / "sixty knots". Zibo already does GPWS altitude callouts.
- SimBrief: form opens SimBrief dispatch prefilled (orig/dest/type B738); the pilot clicks Generate;
  the app fetches the OFP by Pilot ID YOUR_PILOT_ID, writes ORIGDEST.fms/.xml for the Zibo FMC and draws the route.

## Constraints
- Phone microphone needs HTTPS on iOS Safari: v1 voice works in the PC browser; phone gets map/buttons.
  Phone voice = v2 (local certificate).
- Phone access needs a Windows Firewall rule for TCP 8790 on the private network: only with the pilot's OK.
- Never act in critical phases by itself: the app only acts on the pilot's command; callouts are speech only.

## Anti-goals
- No AI deciding cockpit actions. No paid APIs. Nothing that depends on this Claude session.
