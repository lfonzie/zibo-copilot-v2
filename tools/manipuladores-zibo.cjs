// Lists the Zibo cockpit switches: for each manipulator in b738_cockpit.obj, its tooltip, the command(s) or dataref
// it uses, and the dataref that animates it (the switch position the copilot can read).
// Usage: node manipuladores-zibo.cjs [filter-regex]   (default: every manipulator)
const fs = require("node:fs");
// Cockpit file of the Zibo: ZC_ZIBO_OBJ, or <xplane.dir from config.json>/Aircraft/B737-800X/b738_cockpit.obj
const path = require("node:path");
const XP_DIR = require("../src/config.cjs").loadConfig().xplane.dir;
const OBJ = process.env.ZC_ZIBO_OBJ || (XP_DIR && path.join(XP_DIR, "Aircraft", "B737-800X", "b738_cockpit.obj"));
if (!OBJ || !require("node:fs").existsSync(OBJ)) { console.error(`Zibo cockpit file not found${OBJ ? `: ${OBJ}` : ""}. Set xplane.dir in config.json or ZC_ZIBO_OBJ.`); process.exit(1); }
const filtro = process.argv[2] ? new RegExp(process.argv[2], "i") : null;
const linhas = fs.readFileSync(OBJ, "latin1").split(/\r?\n/);
let anim = [], depth = 0; const stack = [];
const out = new Map();
for (const l of linhas) {
  const t = l.trim();
  if (t.startsWith("ANIM_begin")) { stack.push(anim.length); continue; }
  if (t.startsWith("ANIM_end")) { anim.length = stack.pop() ?? 0; continue; }
  const m = t.match(/^ANIM_(rotate|trans|show|hide|rotate_begin|trans_begin)\b.*?\s([A-Za-z0-9_]+\/[^\s]+)\s*$/);
  if (m) { anim.push(m[2]); continue; }
  if (t.startsWith("ATTR_manip_") && !t.startsWith("ATTR_manip_none")) {
    const p = t.split(/\s+/), kind = p[0].replace("ATTR_manip_", "");
    const refs = p.filter((x) => /^(laminar|sim)\//.test(x));
    const tip = p.slice(p.lastIndexOf(refs[refs.length - 1]) + 1).join(" ");
    const pos = anim.filter((a) => !/^sim\/graphics|^sim\/time/.test(a)).slice(-1)[0] || "";
    const line = `${tip} | ${kind} | ${refs.join(" ")} | pos: ${pos}`;
    if (!filtro || filtro.test(line)) out.set(line, true);
  }
}
for (const k of out.keys()) console.log(k);
