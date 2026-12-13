// Flight mode annunciator from the Zibo PFD datarefs (laminar/B738/autopilot/pfd_*_mode and *_arm).
// The numbers are the PFD_* constants in plugins/xlua/scripts/B738.glaresheild/B738.glaresheild.lua (Zibo 4.00 rc5.7).
// Active modes show in green on the PFD; armed modes show below them in white.
const SPD = { 1: "ARM", 2: "N1", 3: "MCP SPD", 4: "FMC SPD", 5: "GA", 6: "THR HLD", 7: "RETARD" };
const ROLL = { 1: "HDG SEL", 2: "VOR/LOC", 3: "LNAV", 4: "ROLLOUT", 5: "FAC" };
const ROLL_ARM = { 1: "VOR/LOC", 2: "ROLLOUT", 3: "LNAV", 4: "FAC", 5: "LNAV VOR/LOC", 6: "LNAV ROLLOUT", 7: "LNAV FAC" };
const PITCH = { 1: "V/S", 2: "MCP SPD", 3: "ALT ACQ", 4: "ALT HOLD", 5: "G/S", 6: "FLARE", 7: "G/P", 8: "VNAV SPD", 9: "VNAV PTH", 10: "VNAV ALT", 11: "TO/GA" };
const PITCH_ARM = { 1: "G/S", 2: "V/S", 3: "FLARE", 4: "G/P", 5: "VNAV", 6: "G/S V/S", 7: "G/P V/S" };

const pick = (table, v) => table[Math.round(Number(v) || 0)] || "";

// s holds pfdSpd, pfdHdg, pfdAlt, pfdHdgArm, pfdAltArm and the CMD/CWS/FD status for the AP column.
// Returns null when the Zibo PFD datarefs never arrived (older Zibo or not loaded), so the app can fall back.
function fma(s) {
  if (s.pfdSpd === undefined && s.pfdHdg === undefined && s.pfdAlt === undefined) return null;
  const on = (k) => (Number(s[k]) || 0) > 0.5;
  const cmd = on("apCmdA") || on("apCmdB"), cws = on("apCwsA") || on("apCwsB");
  return {
    thrust: pick(SPD, s.pfdSpd),
    roll: pick(ROLL, s.pfdHdg), rollArm: pick(ROLL_ARM, s.pfdHdgArm),
    pitch: pick(PITCH, s.pfdAlt), pitchArm: pick(PITCH_ARM, s.pfdAltArm),
    ap: cmd ? "CMD" : cws ? "CWS" : on("apFd") ? "FD" : "",
  };
}

module.exports = { fma, SPD, ROLL, ROLL_ARM, PITCH, PITCH_ARM };
