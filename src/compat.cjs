// X-Plane 11 / 12 compatibility.
// The UDP protocol (RREF, CMND, DREF on port 49000) is the same in X-Plane 11 and 12, so the copilot talks to both.
// What can differ is the aircraft: the Zibo build for X-Plane 12 may rename or add datarefs and commands.
// Base names live in server.cjs; per-version overrides live in profiles/xp11.json and profiles/xp12.json:
//   { "datarefs": { "<key>": "<new dataref>" }, "commands": { "<old command>": "<new command>" } }
const fs = require("node:fs");
const path = require("node:path");

// Same in X-Plane 11 and 12. Examples: 115500 = 11.55, 120100 = 12.01, 121400 = 12.1.4
const VERSION_DATAREF = "sim/version/xplane_internal_version";

function majorFromInternal(v) {
  const n = Math.round(Number(v) || 0);
  if (n < 100000) return null;
  return Math.floor(n / 10000);
}

function describeVersion(v) {
  const n = Math.round(Number(v) || 0);
  const major = majorFromInternal(n);
  if (!major) return "unknown";
  const minor = Math.floor((n % 10000) / 100);
  return `${major}.${String(minor).padStart(2, "0")}`;
}

const SUPPORTED = [11, 12];

function loadProfile(major, dir = path.join(__dirname, "..", "profiles")) {
  if (!major) return { datarefs: {}, commands: {} };
  const f = path.join(dir, `xp${major}.json`);
  if (!fs.existsSync(f)) return { datarefs: {}, commands: {} };
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  return { datarefs: p.datarefs || {}, commands: p.commands || {} };
}

// Returns a new REFS map with the profile overrides applied. Keys never change, so RREF indexes stay stable.
function applyProfile(baseRefs, profile) {
  const out = { ...baseRefs };
  for (const [k, v] of Object.entries(profile.datarefs || {})) if (k in out && typeof v === "string" && v) out[k] = v;
  return out;
}

function mapCommand(command, profile) {
  return (profile && profile.commands && profile.commands[command]) || command;
}

module.exports = { VERSION_DATAREF, SUPPORTED, majorFromInternal, describeVersion, loadProfile, applyProfile, mapCommand };
