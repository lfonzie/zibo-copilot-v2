# Zibo Copilot (private backup)

Copilot app and tools for X-Plane 11.55 with the Zibo 737-800 (4.00), running on this PC.

## copiloto/

* `server.cjs`: Node server on http://localhost:8790. Talks to X-Plane over UDP 49000 (RREF, CMND, DREF), runs checklists verified against the Zibo switches, copilot flows, PM callouts (takeoff and approach), MCP and CDU bridges, SimBrief and METAR, flight track and GPX logbook (`voos/`, not in git).
* `public/index.html`: the app (map with vertical profile, CDU, MCP, checklists, plan). Works on desktop and phone.
* `voz-pc.ps1`: offline Windows voice recognition (hold Right Ctrl or say "copilot ...").
* `tts.ps1`: Windows TTS for the copilot voice.
* `xlua-copilot_cdu.lua`: read-only xlua helper. Copy to `Aircraft/B737-800X/plugins/xlua/scripts/copilot_cdu/copilot_cdu.lua` after every Zibo update (publishes CDU line lengths; without it the CDU mirror shows garbage).
* `Iniciar-Voo.cmd`: starts server, X-Plane, voice listener and the page.

## ferramentas/

* `xpudp.cjs`: read datarefs, send commands, load aircraft over UDP.
* `simbrief-para-zibo.ps1`: downloads the latest SimBrief plan into `Output/FMS plans`.
* `atualizar-airac-faa.ps1`, `fundir-navdata-faa.cjs`, `verificar-navdata.cjs`, `relabelar-ciclo.cjs`, `testar-customdata.ps1`: US nav data from the public FAA CIFP merged with the 1802 world base (X-Plane 11 only accepts the 1802 label).

Not included: X-Plane, the Zibo, Laminar convert424toxplane, FAA and Navigraph data.
