# X-Plane 11 and 12 compatibility

## What is the same

- UDP interface on port 49000 (RREF subscribe, CMND command, DREF write): same packets in X-Plane 11 and 12.
- `sim/...` datarefs used here exist in both versions.
- SimBrief plans go to `<X-Plane>/Output/FMS plans/` in both versions.
- The xlua helper path inside the Zibo folder is the same.

## What can differ

The Zibo is a different build for each simulator. Some `laminar/B738/...` datarefs and commands can be renamed, added or removed between builds.

The server reads `sim/version/xplane_internal_version` when it connects (115500 = 11.55, 120100 = 12.01) and applies the matching profile:

- `profiles/xp11.json`
- `profiles/xp12.json`

```json
{
  "datarefs": { "flapHandle": "laminar/B738/new/name/for/flap_lever" },
  "commands": { "laminar/B738/old/command": "laminar/B738/new/command" }
}
```

Keys under `datarefs` are the names in `BASE_REFS` in `src/server.cjs`. Only list what differs.

## Verification status

| Area | X-Plane 11.55 + Zibo | X-Plane 12 + Zibo |
|---|---|---|
| Connection, map, data strip | verified | to verify |
| Voice and typed commands | verified | to verify |
| Checklists (switch positions) | verified | to verify |
| Flows | verified | to verify |
| PM callouts and approach monitor | verified | to verify |
| CDU mirror (xlua helper) | verified | to verify |
| MCP panel | verified | to verify |
| SimBrief into FMC | verified | to verify |
| US nav data tools (`tools/xp11-navdata`) | XP11 only | not needed (XP12 accepts current cycles) |

## How to verify a dataref in the sim

With X-Plane running and the Zibo loaded:

```bash
node tools/xpudp.cjs ler laminar/B738/flt_ctrls/flap_lever
node tools/xpudp.cjs cmd laminar/B738/push_button/... 
```

A dataref that does not exist returns 0 over UDP, so check while moving the control in the cockpit. When something differs in X-Plane 12, add it to `profiles/xp12.json`, update the table above and open a pull request.
