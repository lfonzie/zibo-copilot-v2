// For each dataref given, prints the values the Zibo cockpit animation uses for it (ANIM_*_key values and the
// v1/v2 of plain ANIM_rotate/trans), i.e. the switch positions the dataref takes. Usage: node faixa-dataref-zibo.cjs ref...
const fs = require("node:fs");
// Cockpit file of the Zibo: ZC_ZIBO_OBJ, or <xplane.dir from config.json>/Aircraft/B737-800X/b738_cockpit.obj
const path = require("node:path");
const XP_DIR = require("../src/config.cjs").loadConfig().xplane.dir;
const OBJ = process.env.ZC_ZIBO_OBJ || (XP_DIR && path.join(XP_DIR, "Aircraft", "B737-800X", "b738_cockpit.obj"));
if (!OBJ || !require("node:fs").existsSync(OBJ)) { console.error(`Zibo cockpit file not found${OBJ ? `: ${OBJ}` : ""}. Set xplane.dir in config.json or ZC_ZIBO_OBJ.`); process.exit(1); }
const linhas = fs.readFileSync(OBJ, "latin1").split(/\r?\n/);
for (const ref of process.argv.slice(2)) {
  const vals = new Set();
  for (let i = 0; i < linhas.length; i++) {
    const t = linhas[i].trim().split(/\s+/);
    if (t[t.length - 1] !== ref) continue;
    if (t[0] === "ANIM_rotate" && t.length >= 9) { vals.add(Number(t[6])); vals.add(Number(t[7])); }
    if (t[0] === "ANIM_trans" && t.length >= 11) { vals.add(Number(t[8])); vals.add(Number(t[9])); }
    if (t[0] === "ANIM_rotate_begin" || t[0] === "ANIM_trans_begin")
      for (let j = i + 1; j < linhas.length && /ANIM_(rotate|trans)_key/.test(linhas[j]); j++) vals.add(Number(linhas[j].trim().split(/\s+/)[1]));
    if (t[0] === "ANIM_show" || t[0] === "ANIM_hide") { vals.add(`${t[0].slice(5)} ${t[1]}..${t[2]}`); }
  }
  console.log(`${ref}: ${[...vals].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)))).join(", ") || "not animated"}`);
}
