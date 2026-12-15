# Ideas from other tools (implemented in our own way, no code copied)

General features of well-known add-ons, as their public descriptions present them. For each one, what the copilot
already does and what could come next.

| Tool | What it is known for | In the copilot | Possible next step |
|---|---|---|---|
| FS2Crew (737) | Crew that answers challenge/response checklists by voice, flows, cabin crew and PA announcements, crew callouts | Voice checklists with answers, repeat, skip and resume; flows; PM callouts | Cabin announcements (boarding, top of descent, landing) with the second voice; "cabin secure" report before takeoff |
| XChecklist | Configurable text checklists inside X-Plane that check datarefs | 737NG checklists verified against the Zibo datarefs | Let the owner edit checklist items in a JSON file without touching code |
| Little Navmap | Moving map, airport diagrams from scenery, logbook, flight plan, elevation profile | Map with airport diagrams from the installed scenery, vertical profile, logbook, SimBrief plan | Terrain profile under the route (needs elevation data: a download); show navaids and airways |
| Volanta | Automatic flight tracking, landing rate, flight history | Debrief with touchdown rate and G, logbook in plain JSON files | Monthly statistics (hours, landings, average grade); export the logbook to CSV |
| Zibo EFB and FMC | Performance (takeoff/landing data), weight and balance, ground services | V-speeds and trim from the Zibo FMC shown in the checklists | Landing distance check from the runway length (from scenery), weight and autobrake; it needs a documented performance model |

## Candidates, by value and effort

1. Cabin announcements with the second voice (David), triggered by the flight phase. Small, and the owner sees the
   effect at once.
2. Editable checklists (JSON). Small; useful if the owner wants their own SOP.
3. Monthly statistics in the logbook. Done (15/12/2026): totals by month and CSV export on the logbook page.
4. Landing distance check. Medium; needs a sourced performance model, and will not be done with invented numbers.
5. Terrain profile. Medium; needs a download (elevation tiles), so it needs the owner's OK.
