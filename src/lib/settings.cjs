// First-use settings from the app (Settings on the PC): SimBrief Pilot ID, X-Plane folder, phone access.
// They are written into config.json next to package.json (not in git), keeping every other setting in that file.
const fs = require("node:fs");
const path = require("node:path");

const LOCAL = "127.0.0.1", LAN = "0.0.0.0";

// The settings the app shows, from the loaded configuration. The X-Plane folder comes from the user's file
// (userCfg): empty there means auto-detect, which stays so unless the pilot types a folder.
function current(cfg, userCfg = cfg) {
  return {
    pilotId: String(cfg.simbrief?.pilotId || ""),
    xplaneDir: String(userCfg?.xplane?.dir || ""),
    phoneAccess: !!cfg.bindAddress && cfg.bindAddress !== LOCAL && cfg.bindAddress !== "localhost",
  };
}

// Checks what the app sent. Returns { ok: true, value } or { ok: false, text }.
// isXPlane(dir) tells if a folder is an X-Plane install (empty folder = auto-detect).
function validate(input, isXPlane = () => true) {
  const i = input && typeof input === "object" ? input : {};
  const pilotId = String(i.pilotId ?? "").trim();
  if (pilotId && !/^\d{1,10}$/.test(pilotId)) return { ok: false, text: "The SimBrief Pilot ID is a number (SimBrief > Account > Pilot ID)" };
  const xplaneDir = String(i.xplaneDir ?? "").trim().replace(/^"(.*)"$/, "$1").replace(/(.)[\\/]+$/, "$1");
  if (xplaneDir && !isXPlane(xplaneDir)) return { ok: false, text: `No X-Plane found in "${xplaneDir}" (it needs a Resources folder inside)` };
  return { ok: true, value: { pilotId, xplaneDir, phoneAccess: i.phoneAccess === true } };
}

// The new config.json content: the user file with only these settings changed.
// A phone access switch keeps a custom bindAddress (for example one network card) when it stays on.
function apply(userCfg, s) {
  const c = JSON.parse(JSON.stringify(userCfg && typeof userCfg === "object" ? userCfg : {}));
  c.simbrief = { ...(c.simbrief || {}), pilotId: s.pilotId };
  c.xplane = { ...(c.xplane || {}), dir: s.xplaneDir };
  const wasOpen = !!c.bindAddress && c.bindAddress !== LOCAL && c.bindAddress !== "localhost";
  if (s.phoneAccess !== wasOpen) c.bindAddress = s.phoneAccess ? LAN : LOCAL;
  return c;
}

function readUser(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
}

// Written to a temporary file first, so a crash never leaves a half-written config.json
function save(file, settings) {
  const next = apply(readUser(file), settings);
  const tmp = path.join(path.dirname(file), `.config-${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  fs.renameSync(tmp, file);
  return next;
}

module.exports = { current, validate, apply, readUser, save };
