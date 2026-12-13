// Zibo Copilot (Zibo 737-800X, X-Plane 11 and 12): UDP 49000 <-> web app on http://localhost:8790
// Features: live state, moving map, English voice/typed commands, Zibo CDU mirror + keypad,
// verified checklists, copilot flows, PM callouts and monitoring, SimBrief, METAR.
// Settings: config.json (see config.example.json). Compatibility: src/compat.cjs and profiles/.
const http = require("node:http");
const dgram = require("node:dgram");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { loadConfig } = require("./config.cjs");
const compat = require("./compat.cjs");
const { createVoice } = require("./voice.cjs");
const { parseAltimeter, altimeterReadback } = require("./lib/altimetro.cjs");
const { fma } = require("./lib/fma.cjs");
const { gearState, flapsActual, createSeen } = require("./lib/configuracao.cjs");
const { createQueue } = require("./lib/fila.cjs");
const acesso = require("./lib/acesso.cjs");

const CFG = loadConfig();
const PORT = CFG.httpPort;
const XP = { host: CFG.xplane.host, port: CFG.xplane.port };
const XP_DIR = CFG.xplane.dir;
const PILOT_ID = String(CFG.simbrief.pilotId || "").trim();
const voice = createVoice(CFG.voice);
let profile = { datarefs: {}, commands: {} }; let simMajor = null;
// Pairing code for other devices (phone). Kept in a local file, not in git; delete the file to unpair everything.
const ACCESS = acesso.loadOrCreateCode(CFG.accessFile);
const lanUrls = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => `http://${i.address}:${PORT}/pair?code=${ACCESS}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- UDP ----------
const sock = dgram.createSocket("udp4");
const cab = (t) => Buffer.from(t + "\0", "latin1");
const str = (s, n) => { const b = Buffer.alloc(n); b.write(s, 0, "latin1"); return b; };
const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
const send = (buf) => sock.send(buf, XP.port, XP.host);
// Subscriptions go out paced (40 packets every 15 ms): ~1300 RREF packets sent at once lose some on the local UDP buffer
const subQueue = []; let subTimer = null;
const sendPaced = (buf) => { subQueue.push(buf); if (!subTimer) subTimer = setInterval(() => { for (let i = 0; i < 40 && subQueue.length; i++) send(subQueue.shift()); if (!subQueue.length) { clearInterval(subTimer); subTimer = null; } }, 15); };
const cmd = (c) => send(Buffer.concat([cab("CMND"), Buffer.from(compat.mapCommand(c, profile), "latin1")]));
const setRef = (r, v) => send(Buffer.concat([cab("DREF"), f32(v), str(r, 500)]));

const BASE_REFS = {
  simVersion: compat.VERSION_DATAREF,
  // MCP (Zibo): lights from 738_cockpit_ind.obj, values from the dial datarefs
  apN1: "laminar/B738/autopilot/n1_status1", apSpeed: "laminar/B738/autopilot/speed_status1", apVnav: "laminar/B738/autopilot/vnav_status2",
  apLvlChg: "laminar/B738/autopilot/lvl_chg_status", apHdgSel: "laminar/B738/autopilot/hdg_sel_status", apLnav: "laminar/B738/autopilot/lnav_status2",
  apVorLoc: "laminar/B738/autopilot/vorloc_status", apApp: "laminar/B738/autopilot/app_status", apAltHld: "laminar/B738/autopilot/alt_hld_status",
  apVs: "laminar/B738/autopilot/vs_status", apCmdA: "laminar/B738/autopilot/cmd_a_status", apCmdB: "laminar/B738/autopilot/cmd_b_status",
  apCwsA: "laminar/B738/autopilot/cws_a_status", apCwsB: "laminar/B738/autopilot/cws_b_status", apAt: "laminar/B738/autopilot/autothrottle_status1",
  apMaster: "laminar/B738/autopilot/master_capt_status", apAtArm: "laminar/B738/autopilot/autothrottle_arm_pos", apFd: "laminar/B738/autopilot/flight_director_pos",
  apDisc: "laminar/B738/autopilot/disconnect_pos", apBank: "laminar/B738/autopilot/bank_angle_pos", apCrs: "laminar/B738/autopilot/course_pilot",
  // MCP dials. Speed is the sim dial: the app writes it and the Zibo window follows it
  mcpSpd: "sim/cockpit2/autopilot/airspeed_dial_kts_mach", mcpHdg: "laminar/B738/autopilot/mcp_hdg_dial", mcpAlt: "laminar/B738/autopilot/mcp_alt_dial",
  mcpVs: "sim/cockpit2/autopilot/vvi_dial_fpm", mcpVsShow: "laminar/B738/autopilot/ap_vvi_pos",
  // approach monitoring: radio altitude and captain HSI deviations (dots) with valid flags
  ra: "sim/cockpit2/gauges/indicators/radio_altimeter_height_ft_pilot",
  locDots: "sim/cockpit2/radios/indicators/hsi_hdef_dots_pilot", gsDots: "sim/cockpit2/radios/indicators/hsi_vdef_dots_pilot",
  locValid: "sim/cockpit2/radios/indicators/hsi_display_horizontal_pilot", gsValid: "sim/cockpit2/radios/indicators/hsi_display_vertical_pilot",
  fmcExec: "laminar/B738/indicators/fmc_exec_lights", fmcMsg: "laminar/B738/fmc/fmc_message", fmcFail: "laminar/B738/fmc/fmc_fail",
  lat: "sim/flightmodel/position/latitude", lon: "sim/flightmodel/position/longitude",
  hdg: "sim/flightmodel/position/true_psi", alt: "sim/flightmodel/misc/h_ind", agl: "sim/flightmodel/position/y_agl",
  ias: "sim/flightmodel/position/indicated_airspeed", gs: "sim/flightmodel/position/groundspeed", vs: "sim/flightmodel/position/vh_ind_fpm",
  flapHandle: "laminar/B738/flt_ctrls/flap_lever", gearHandle: "sim/cockpit2/controls/gear_handle_down",
  onGround: "sim/flightmodel/failures/onground_any",
  n1L: "sim/flightmodel/engine/ENGN_N1_[0]", n1R: "sim/flightmodel/engine/ENGN_N1_[1]",
  v1: "laminar/B738/FMS/v1_set", vr: "laminar/B738/FMS/vr_set", v2: "laminar/B738/FMS/v2_set", vref: "laminar/B738/FMS/vref",
  speedbrake: "sim/cockpit2/controls/speedbrake_ratio", speedbrakeArmed: "laminar/B738/annunciator/speedbrake_armed",
  parkBrake: "sim/cockpit2/controls/parking_brake_ratio",
  autobrake: "laminar/B738/autobrake/autobrake_pos", xpdrPos: "laminar/B738/knob/transponder_pos", squawk: "sim/cockpit/radios/transponder_code",
  seatbelt: "laminar/B738/toggle_switch/seatbelt_sign_pos", trim: "sim/cockpit2/controls/elevator_trim", trimCalc: "laminar/B738/FMS/trim_calc",
  baro: "laminar/B738/EFIS/baro_sel_in_hg_pilot", baroStd: "laminar/B738/EFIS/baro_set_std_pilot", dh: "laminar/B738/pfd/dh_pilot",
  masterCaution: "laminar/B738/annunciator/master_caution_light", irsL: "laminar/B738/toggle_switch/irs_left", irsR: "laminar/B738/toggle_switch/irs_right",
  apu: "laminar/B738/switches/apu_start", fuel: "sim/flightmodel/weight/m_fuel_total",
  // Zibo overhead switch positions (verified 28/11/2026 against the Zibo cockpit manipulators)
  beacon: "sim/cockpit2/switches/beacon_on",
  taxiPos: "laminar/B738/toggle_switch/taxi_light_brightness_pos",           // 0 OFF .. 2 ON (cmd _dn increases)
  posLight: "laminar/B738/toggle_switch/position_light_pos",                  // -1 STEADY, 0 OFF, 1 STROBE & STEADY (cmd _up increases)
  landRetL: "laminar/B738/switch/land_lights_ret_left_pos", landRetR: "laminar/B738/switch/land_lights_ret_right_pos", // 0 RETRACT, 1 EXT OFF, 2 ON
  landFixL: "laminar/B738/switch/land_lights_left_pos", landFixR: "laminar/B738/switch/land_lights_right_pos",          // 0/1
  logo: "laminar/B738/toggle_switch/logo_light", wing: "laminar/B738/toggle_switch/wing_light",
  rwyL: "laminar/B738/toggle_switch/rwy_light_left", rwyR: "laminar/B738/toggle_switch/rwy_light_right",
  sbLever: "laminar/B738/flt_ctrls/speedbrake_lever",                          // 0 DOWN, 0.0889 ARMED, 1 UP
  gearZibo: "laminar/B738/controls/gear_handle_down",                         // 0 UP, 0.5 OFF, 1 DOWN
  paused: "sim/time/paused", framePeriod: "sim/time/framerate_period",
  // FMA as the Zibo PFD shows it (values: PFD_* constants in B738.glaresheild.lua; see lib/fma.cjs)
  pfdSpd: "laminar/B738/autopilot/pfd_spd_mode", pfdHdg: "laminar/B738/autopilot/pfd_hdg_mode", pfdAlt: "laminar/B738/autopilot/pfd_alt_mode",
  pfdHdgArm: "laminar/B738/autopilot/pfd_hdg_mode_arm", pfdAltArm: "laminar/B738/autopilot/pfd_alt_mode_arm",
  // real gear legs and flap surface (the datarefs the Zibo reads; see lib/configuracao.cjs)
  gearDep0: "sim/aircraft/parts/acf_gear_deploy[0]", gearDep1: "sim/aircraft/parts/acf_gear_deploy[1]", gearDep2: "sim/aircraft/parts/acf_gear_deploy[2]",
  flapDeg: "sim/flightmodel2/wing/flap1_deg[0]",
};
let REFS = { ...BASE_REFS };
const keys = Object.keys(BASE_REFS);
const warnDuplicates = (refs) => { const seen = new Map(); for (const k of keys) { if (seen.has(refs[k])) console.warn(`Dataref subscribed twice: ${refs[k]} (${seen.get(refs[k])}, ${k})`); seen.set(refs[k], k); } };
warnDuplicates(BASE_REFS);
// CDU text lines (24 chars each), read as byte arrays
// Zibo CDU layers: L white large, S white small, G green, M magenta, I inverse, X small label row, LX large on label row, C title centre
const CDU_LINES = ["Line00_L", "Line00_S", "Line00_G", "Line00_M", "Line00_I", "Line00_C"];
for (let i = 1; i <= 6; i++) CDU_LINES.push(`Line0${i}_X`, `Line0${i}_L`, `Line0${i}_S`, `Line0${i}_G`, `Line0${i}_M`, `Line0${i}_I`);
CDU_LINES.push("Line01_LX", "Line06_LX", "Line04_SI", "Line_entry", "Line_entry_I");
const CDU_BASE = 1000;
const cduBytes = {}; CDU_LINES.forEach((l) => (cduBytes[l] = new Array(24).fill(32)));
// Line lengths from the copilot_cdu xlua helper (the Zibo does not pad short lines; RREF past the end returns garbage)
const LEN_BASE = 900; const cduLen = new Array(CDU_LINES.length).fill(-1);

const state = { connected: false, lastUpdate: 0 };
function subscribe(on) {
  keys.forEach((k, i) => sendPaced(Buffer.concat([cab("RREF"), i32(on ? 10 : 0), i32(i), str(REFS[k], 400)])));
  CDU_LINES.forEach((l, li) => { for (let c = 0; c < 24; c++) sendPaced(Buffer.concat([cab("RREF"), i32(on ? 4 : 0), i32(CDU_BASE + li * 24 + c), str(`laminar/B738/fmc1/${l}[${c}]`, 400)])); });
  CDU_LINES.forEach((l, li) => sendPaced(Buffer.concat([cab("RREF"), i32(on ? 4 : 0), i32(LEN_BASE + li), str(`copilot/fmc1/len[${li}]`, 400)])));
}
sock.on("message", (m) => {
  if (m.toString("latin1", 0, 4) !== "RREF") return;
  for (let o = 5; o + 8 <= m.length; o += 8) {
    const idx = m.readInt32LE(o), v = m.readFloatLE(o + 4);
    if (idx >= CDU_BASE) { const j = idx - CDU_BASE; const l = CDU_LINES[Math.floor(j / 24)]; if (l) cduBytes[l][j % 24] = v; }
    else if (idx >= LEN_BASE) { if (idx - LEN_BASE < cduLen.length) cduLen[idx - LEN_BASE] = v; }
    else { const k = keys[idx]; if (k) state[k] = v; }
  }
  state.connected = true; state.lastUpdate = Date.now();
  checkSimVersion();
});
// When the sim version is known, apply profiles/xp<major>.json and re-subscribe the datarefs it renames
function checkSimVersion() {
  const major = compat.majorFromInternal(state.simVersion);
  if (!major || major === simMajor) return;
  simMajor = major; profile = compat.loadProfile(major);
  const next = compat.applyProfile(BASE_REFS, profile); warnDuplicates(next);
  keys.forEach((k, i) => { if (next[k] !== REFS[k]) { sendPaced(Buffer.concat([cab("RREF"), i32(0), i32(i), str(REFS[k], 400)])); sendPaced(Buffer.concat([cab("RREF"), i32(10), i32(i), str(next[k], 400)])); } });
  REFS = next;
  if (!compat.SUPPORTED.includes(major)) log("info", `X-Plane ${major} is not tested; use X-Plane 11 or 12`);
  log("info", `X-Plane ${compat.describeVersion(state.simVersion)} detected`);
}
const subscribeLen = () => CDU_LINES.forEach((l, li) => sendPaced(Buffer.concat([cab("RREF"), i32(4), i32(LEN_BASE + li), str(`copilot/fmc1/len[${li}]`, 400)])));
sock.bind(0, () => { subscribe(true); setInterval(() => {
  if (Date.now() - state.lastUpdate > 3000) { state.connected = false; subscribe(true); }
  else if (!cduHelper()) subscribeLen(); // helper dataref appears only after the Zibo finishes loading
}, 3000); });
const cduHelper = () => cduLen.some((n) => n > 0);
// Commands only go out with live data: X-Plane answers RREF at 10 Hz, so 2 s of silence means paused loading, crashed or closed
const STALE_MS = 2000;
const fresh = () => state.connected && Date.now() - state.lastUpdate < STALE_MS;
const cduText = () => Object.fromEntries(CDU_LINES.map((l, li) => [l, cduBytes[l].map((b, c) => (cduHelper() && c >= cduLen[li]) ? " " : (b >= 32 && b < 127 ? String.fromCharCode(b) : b === 0 ? " " : "*")).join("")]));

// ---------- Speech ----------
const events = [];
function log(kind, text) { events.push({ t: Date.now(), kind, text }); if (events.length > 60) events.shift(); }
function say(text) {
  voice.speak(text); log("say", text);
}

// ---------- Helpers ----------
const { numberFrom, parseFlaps, parseAutobrake, parseTransponder, DETENTS, AUTOBRAKE, XPDR } = require("./lib/frases.cjs");
const flapsNow = () => DETENTS[Math.round((state.flapHandle ?? 0) * 8)]; // lever detent
// Real configuration: gear legs and flap surface. Without those datarefs, fall back to the levers
// A dataref missing in a Zibo build reads 0 over UDP, not "undefined": trust the real-position and PFD datarefs only
// after they have been seen non-zero once, and use the levers / MCP lights until then.
const seenNonZero = createSeen();
const gearReal = () => !seenNonZero(state, ["gearDep0", "gearDep1", "gearDep2"]) ? (state.gearZibo > 0.9 ? "down" : state.gearZibo < 0.1 ? "up" : "transit") : gearState([state.gearDep0, state.gearDep1, state.gearDep2]);
const gearDown = () => gearReal() === "down";
const flapsReal = () => !seenNonZero(state, ["flapDeg"]) ? { detent: flapsNow(), deg: null, inTransit: false } : flapsActual(state.flapDeg);
// what the flap gauge shows: the surface detent when it matches the lever, else "lever, in transit"
const flapsText = () => { const f = flapsReal(), l = flapsNow(); return f.inTransit || f.detent !== l ? `${l}, in transit` : `${l}`; };
const flapsAt = () => { const f = flapsReal(); return f.inTransit ? null : f.detent; };
const SEAT = ["OFF", "AUTO", "ON"];
async function stepTo(key, target, cmdUp, cmdDn, max = 8) {
  for (let i = 0; i < max; i++) { const cur = Math.round(state[key] ?? 0); if (cur === target) return true; cmd(cur < target ? cmdUp : cmdDn); await wait(350); }
  return Math.round(state[key] ?? 0) === target;
}
async function flapsTo(detent) {
  const target = DETENTS.indexOf(detent), idx = () => Math.round((state.flapHandle ?? 0) * 8);
  const cur = idx(), steps = Math.abs(target - cur);
  for (let i = 0; i < steps; i++) { cmd(cur < target ? "sim/flight_controls/flaps_down" : "sim/flight_controls/flaps_up"); await wait(150); }
  for (let i = 0; i < 15 && idx() !== target; i++) await wait(200);
  return idx() === target;
}

// ---------- Commands ----------
// Light helpers using the Zibo switches
const landingOn = () => Math.round(state.landRetL) === 2 && Math.round(state.landRetR) === 2 && state.landFixL >= 1 && state.landFixR >= 1;
const landingOff = () => Math.round(state.landRetL) <= 1 && Math.round(state.landRetR) <= 1 && !(state.landFixL >= 1) && !(state.landFixR >= 1);
async function landingLights(on) {
  if (on) { cmd("laminar/B738/spring_switch/landing_lights_all"); for (let i = 0; i < 10 && !landingOn(); i++) await wait(150); return landingOn(); }
  setRef(REFS.landFixL, 0); setRef(REFS.landFixR, 0);
  await stepTo("landRetL", 0, "laminar/B738/switch/land_lights_ret_left_dn", "laminar/B738/switch/land_lights_ret_left_up");
  await stepTo("landRetR", 0, "laminar/B738/switch/land_lights_ret_right_dn", "laminar/B738/switch/land_lights_ret_right_up");
  return landingOff();
}
const sbArmed = () => (state.sbLever ?? 0) > 0.05 && (state.sbLever ?? 0) < 0.13;
// Waits until the sim shows the wanted state (polled every 100 ms), so readbacks say what really happened.
async function until(ok, ms = 1500) { for (let i = 0; i < ms / 100; i++) { if (ok()) return true; await wait(100); } return ok(); }
const near = (key, v, tol = 0.5) => () => Math.abs((state[key] ?? NaN) - v) <= tol;
async function onOff(key, want, cmdOn, cmdOff) { cmd(want ? cmdOn : cmdOff); for (let i = 0; i < 8; i++) { await wait(150); if ((state[key] >= 1) === want) return true; } return false; }
const ZIBO = [
  [/^landing lights? on/, () => landingLights(true), "Landing lights on"],
  [/^landing lights? off/, () => landingLights(false), "Landing lights off"],
  [/^taxi lights? on/, () => stepTo("taxiPos", 2, "laminar/B738/toggle_switch/taxi_light_brightness_pos_dn", "laminar/B738/toggle_switch/taxi_light_brightness_pos_up"), "Taxi light on"],
  [/^taxi lights? off/, () => stepTo("taxiPos", 0, "laminar/B738/toggle_switch/taxi_light_brightness_pos_dn", "laminar/B738/toggle_switch/taxi_light_brightness_pos_up"), "Taxi light off"],
  [/^strobes?( lights?)? on/, () => stepTo("posLight", 1, "laminar/B738/toggle_switch/position_light_up", "laminar/B738/toggle_switch/position_light_down"), "Strobes on"],
  [/^(strobes?( lights?)? off|position lights? steady)/, () => stepTo("posLight", -1, "laminar/B738/toggle_switch/position_light_up", "laminar/B738/toggle_switch/position_light_down"), "Position lights steady"],
  [/^position lights? off/, () => stepTo("posLight", 0, "laminar/B738/toggle_switch/position_light_up", "laminar/B738/toggle_switch/position_light_down"), "Position lights off"],
  [/^(beacon|anti collision)( lights?)? on/, () => onOff("beacon", true, "sim/lights/beacon_lights_on", "sim/lights/beacon_lights_off"), "Beacon on"],
  [/^(beacon|anti collision)( lights?)? off/, () => onOff("beacon", false, "sim/lights/beacon_lights_on", "sim/lights/beacon_lights_off"), "Beacon off"],
  [/^logo lights? on/, () => onOff("logo", true, "laminar/B738/switch/logo_light_on", "laminar/B738/switch/logo_light_off"), "Logo light on"],
  [/^logo lights? off/, () => onOff("logo", false, "laminar/B738/switch/logo_light_on", "laminar/B738/switch/logo_light_off"), "Logo light off"],
  [/^wing lights? on/, () => onOff("wing", true, "laminar/B738/switch/wing_light_on", "laminar/B738/switch/wing_light_off"), "Wing lights on"],
  [/^wing lights? off/, () => onOff("wing", false, "laminar/B738/switch/wing_light_on", "laminar/B738/switch/wing_light_off"), "Wing lights off"],
  [/^(runway turn ?off|turn ?off) lights? on/, async () => { cmd("laminar/B738/switch/rwy_light_left_on"); cmd("laminar/B738/switch/rwy_light_right_on"); await wait(400); return state.rwyL >= 1 && state.rwyR >= 1; }, "Runway turnoff lights on"],
  [/^(runway turn ?off|turn ?off) lights? off/, async () => { cmd("laminar/B738/switch/rwy_light_left_off"); cmd("laminar/B738/switch/rwy_light_right_off"); await wait(400); return !(state.rwyL >= 1) && !(state.rwyR >= 1); }, "Runway turnoff lights off"],
  [/^gear down/, async () => { cmd("laminar/B738/push_button/gear_down"); for (let i = 0; i < 8 && !(state.gearZibo > 0.9); i++) await wait(150); return state.gearZibo > 0.9; }, "Gear down"],
  [/^gear off/, async () => { cmd("laminar/B738/push_button/gear_off"); for (let i = 0; i < 8 && Math.abs((state.gearZibo ?? 0) - 0.5) > 0.2; i++) await wait(150); return Math.abs((state.gearZibo ?? 0) - 0.5) <= 0.2; }, "Gear off"],
];
const SIMPLE = [
  [/^l ?nav/, "laminar/B738/autopilot/lnav_press", "L NAV"], [/^v ?nav/, "laminar/B738/autopilot/vnav_press", "V NAV"],
  [/^(level change|flch|lvl chg)/, "laminar/B738/autopilot/lvl_chg_press", "Level change"],
  [/^heading select/, "laminar/B738/autopilot/hdg_sel_press", "Heading select"],
  [/^(command a|cmd a|autopilot (on|engage))/, "laminar/B738/autopilot/cmd_a_press", "Command A"],
];
// Every pilot command goes through one queue: one action at a time, "cancel" stops it, each has a time limit
const norm = (raw) => String(raw || "").toLowerCase().replace(/[!?]/g, "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
const queue = createQueue({ maxPending: 3 });
const LONG = /(checklist|flow|procedure)$/;
async function handleCommand(raw) {
  const t = norm(raw);
  if (/^(cancel|stop|disregard|belay that)$/.test(t)) {
    log("heard", t); const n = queue.cancel(); const text = n ? "Cancelled" : "Nothing to cancel"; say(text); return { ok: n > 0, text };
  }
  const res = await queue.run((token) => runCommand(raw, false, token), LONG.test(t) ? 120000 : 10000);
  // "Busy" and "Timed out" are spoken here. A cancelled checklist/flow already said "... cancelled" and a command
  // dropped from the queue was covered by the "Cancelled" answer to the pilot's cancel, so nothing is said twice.
  if (res.busy || res.timedOut) { if (res.busy) log("heard", t); say(res.text); }
  return res;
}
// After a timeout the pilot already heard "Timed out": do not also say "... cancelled"
const cancelledRes = (what, token) => { if (!token?.timedOut) say(`${what} cancelled`); return { ok: false, text: `${what} cancelled`, cancelled: true }; };

async function runCommand(raw, quiet = false, token = { cancelled: false }) {
  const t = norm(raw);
  if (!quiet) log("heard", t);
  const r = (text, ok) => { if (!quiet) say(text); return { ok, text }; };
  if (!fresh()) return r("Unable, no data from the simulator", false);
  let m;
  if ((m = t.match(/^(.+) (checklist)$/))) return runChecklist(m[1], token);
  if ((m = t.match(/^(?:do the |run the )?(.+?) (flow|procedure)$/))) return runFlow(m[1], token);
  if ((m = t.match(/^flaps? (.+)$/))) {
    const d = parseFlaps(m[1]); if (d === null) return r(`Unable, flaps ${m[1]}`, false);
    const ok = await flapsTo(d); return r(ok ? `Flaps ${d === 0 ? "up" : d}` : "Flaps not confirmed", ok);
  }
  if (/^gear (up|retract)/.test(t)) {
    if (state.onGround >= 1) return r("Unable, on ground", false);
    cmd("laminar/B738/push_button/gear_up"); for (let i = 0; i < 8 && state.gearZibo > 0.1; i++) await wait(150);
    return r(state.gearZibo <= 0.1 ? "Gear up" : "Gear not confirmed", state.gearZibo <= 0.1);
  }
  for (const [re, act, readback] of ZIBO) if (re.test(t)) { const ok = await act(); return r(ok ? readback : `${readback}, not confirmed`, ok); }
  if ((m = t.match(/^(?:set )?speed (.+)$/))) { const n = numberFrom(m[1]); if (!(n >= 100 && n <= 340)) return r("Unable, speed", false); setRef(REFS.mcpSpd, n); const ok = await until(near("mcpSpd", n)); return r(ok ? `Speed ${n} set` : "Speed not confirmed", ok); }
  if ((m = t.match(/^(?:set )?heading (.+)$/))) { const n = numberFrom(m[1]); if (!(n >= 0 && n <= 360)) return r("Unable, heading", false); setRef(REFS.mcpHdg, n % 360); const ok = await until(() => Math.abs((((state.mcpHdg ?? NaN) - (n % 360)) % 360 + 540) % 360 - 180) <= 0.5); return r(ok ? `Heading ${String(n).padStart(3, "0")} set` : "Heading not confirmed", ok); }
  if ((m = t.match(/^(?:climb |descend )?(?:to )?(?:flight level|fl) (.+)$/))) { const n = numberFrom(m[1]); if (!(n >= 10 && n <= 410)) return r("Unable, flight level", false); setRef(REFS.mcpAlt, n * 100); const ok = await until(near("mcpAlt", n * 100, 1)); return r(ok ? `Flight level ${n} set` : "Altitude not confirmed", ok); }
  if ((m = t.match(/^(?:set )?altitude (.+)$/))) { const n = numberFrom(m[1]); if (!(n >= 0 && n <= 41000)) return r("Unable, altitude", false); const a = Math.round(n / 100) * 100; setRef(REFS.mcpAlt, a); const ok = await until(near("mcpAlt", a, 1)); return r(ok ? `Altitude ${a} set` : "Altitude not confirmed", ok); }
  if (/^parking brake (set|on)/.test(t)) { setRef(REFS.parkBrake, 1); const ok = await until(() => state.parkBrake > 0.5); return r(ok ? "Parking brake set" : "Parking brake not confirmed", ok); }
  if (/^parking brake (release|off)/.test(t)) { setRef(REFS.parkBrake, 0); const ok = await until(() => state.parkBrake < 0.1); return r(ok ? "Parking brake released" : "Parking brake not confirmed", ok); }
  if ((m = t.match(/^auto ?brakes? (.+)$/))) {
    const i = parseAutobrake(m[1]); if (i === null) return r("Unable, autobrake", false);
    const ok = await stepTo("autobrake", i, "laminar/B738/knob/autobrake_up", "laminar/B738/knob/autobrake_dn"); return r(ok ? `Autobrake ${AUTOBRAKE[i]}` : "Autobrake not confirmed", ok);
  }
  if ((m = t.match(/^(?:transponder|tcas) (.+)$/))) {
    const i = parseTransponder(m[1]); if (i === null) return r("Unable, transponder", false);
    const ok = await stepTo("xpdrPos", i, "laminar/B738/knob/transponder_mode_up", "laminar/B738/knob/transponder_mode_dn"); return r(ok ? `Transponder ${XPDR[i]}` : "Transponder not confirmed", ok);
  }
  if ((m = t.match(/^squawk (.+)$/))) { const n = numberFrom(m[1]); if (!/^[0-7]{4}$/.test(String(n).padStart(4, "0"))) return r("Unable, squawk", false); setRef(REFS.squawk, n); const ok = await until(near("squawk", n)); return r(ok ? `Squawk ${String(n).padStart(4, "0")}` : "Squawk not confirmed", ok); }
  if ((m = t.match(/^seat ?belts?( signs?)? (on|off|auto)/))) {
    const i = SEAT.indexOf(m[2].toUpperCase()); const ok = await stepTo("seatbelt", i, "laminar/B738/toggle_switch/seatbelt_sign_dn", "laminar/B738/toggle_switch/seatbelt_sign_up"); return r(ok ? `Seatbelts ${SEAT[i].toLowerCase()}` : "Seatbelts not confirmed", ok);
  }
  if (/^(arm )?speed ?brakes? arm/.test(t) || /^arm (the )?speed ?brakes?/.test(t)) { setRef(REFS.sbLever, 0.0889); await wait(400); return r(sbArmed() ? "Speedbrake armed" : "Speedbrake not confirmed", sbArmed()); }
  if (/^speed ?brakes? (down|stow|retract)/.test(t)) { setRef(REFS.sbLever, 0); await wait(400); return r((state.sbLever ?? 1) < 0.02 ? "Speedbrake down" : "Speedbrake not confirmed", (state.sbLever ?? 1) < 0.02); }
  if (/^(altimeters? |set )?(standard|std|two nine nine two standard)$/.test(t) || /^altimeters? standard/.test(t)) {
    if (!(state.baroStd >= 1)) { cmd("laminar/B738/EFIS_control/capt/push_button/std_press"); cmd("laminar/B738/EFIS_control/fo/push_button/std_press"); }
    const ok = await until(() => state.baroStd >= 1); return r(ok ? "Standard set" : "Standard not confirmed", ok);
  }
  if ((m = t.match(/^(?:set )?(?:altimeters?|qnh|baro) (.+)$/))) {
    const p = parseAltimeter(numberFrom(m[1])); if (!p) return r("Unable, altimeter", false); // 2992 = inHg, 1013 = hPa
    if (state.baroStd >= 1) { cmd("laminar/B738/EFIS_control/capt/push_button/std_press"); cmd("laminar/B738/EFIS_control/fo/push_button/std_press"); await wait(300); }
    setRef(REFS.baro, p.inhg); setRef("laminar/B738/EFIS/baro_sel_in_hg_copilot", p.inhg);
    const ok = await until(() => !(state.baroStd >= 1) && Math.abs((state.baro ?? 0) - p.inhg) < 0.006);
    return r(ok ? `${altimeterReadback(p)} set` : "Altimeter not confirmed", ok);
  }
  if ((m = t.match(/^(?:set )?(?:minimums|minima|decision height|da) (.+)$/))) { const n = numberFrom(m[1]); if (!(n >= 0 && n <= 9000)) return r("Unable, minimums", false); setRef(REFS.dh, n); const ok = await until(near("dh", n)); return r(ok ? `Minimums ${n} set` : "Minimums not confirmed", ok); }
  if (/^(start (the )?apu|apu start)/.test(t)) {
    // APU switch (Zibo): 0 OFF, 1 ON, 2 START, spring-loaded back to ON. Two clicks down go OFF > ON > START.
    if (!(state.apu >= 1)) { cmd("laminar/B738/spring_toggle_switch/APU_start_pos_dn"); await until(() => state.apu >= 1, 800); }
    cmd("laminar/B738/spring_toggle_switch/APU_start_pos_dn");
    const ok = await until(() => state.apu >= 1); return r(ok ? "APU starting" : "APU start not confirmed", ok);
  }
  if ((m = t.match(/^(?:fmc|cdu) (?:type )?(.+)$/))) { await cduType(m[1].toUpperCase().replace(/ /g, "")); return r("Typed", true); }
  for (const [re, c, readback] of SIMPLE) if (re.test(t)) { cmd(c); return r(readback, true); }
  return r("Say again", false);
}

// ---------- CDU ----------
const CDU_KEYS = new Set(["1L", "2L", "3L", "4L", "5L", "6L", "1R", "2R", "3R", "4R", "5R", "6R", ..."0123456789".split(""), "period", "minus", "slash", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), "SP", "clr", "del", "prev_page", "next_page", "init_ref", "menu", "n1_lim", "rte", "legs", "fix", "clb", "crz", "des", "dep_app", "hold", "prog", "exec"]);
// MCP buttons and knobs: only these Zibo commands (from the b738_cockpit.obj manipulators) are accepted
const MCP_CMDS = new Set(["n1_press","speed_press","vnav_press","lvl_chg_press","hdg_sel_press","lnav_press","vorloc_press","app_press","alt_hld_press","vs_press",
  "cmd_a_press","cmd_b_press","cws_a_press","cws_b_press","autothrottle_arm_toggle","flight_director_toggle","disconnect_toggle","change_over_press","spd_interv","alt_interv",
  "heading_up","heading_dn","altitude_up","altitude_dn","course_pilot_up","course_pilot_dn","bank_angle_up","bank_angle_dn","left_toga_press","left_at_dis_press","capt_disco_press"]);
const MCP_SIM = { spd_up: "sim/autopilot/airspeed_up", spd_dn: "sim/autopilot/airspeed_down", vs_up: "sim/autopilot/vertical_speed_up", vs_dn: "sim/autopilot/vertical_speed_down" };
function mcpAction(b) {
  const n = Math.max(1, Math.min(50, Number(b.times) || 1));
  if (MCP_CMDS.has(b.action)) { for (let i = 0; i < n; i++) cmd(`laminar/B738/autopilot/${b.action}`); return true; }
  if (MCP_SIM[b.action]) { for (let i = 0; i < n; i++) cmd(MCP_SIM[b.action]); return true; }
  const v = Number(b.value);
  if (b.set === "spd" && v >= 100 && v <= 400) { setRef("sim/cockpit2/autopilot/airspeed_dial_kts_mach", v); return true; }
  if (b.set === "hdg" && v >= 0 && v <= 360) { setRef("laminar/B738/autopilot/mcp_hdg_dial", v % 360); return true; }
  if (b.set === "alt" && v >= 0 && v <= 41000) { setRef("laminar/B738/autopilot/mcp_alt_dial", Math.round(v / 100) * 100); return true; }
  if (b.set === "vs" && v >= -7900 && v <= 6000) { setRef("sim/cockpit2/autopilot/vvi_dial_fpm", Math.round(v / 100) * 100); return true; }
  return false;
}
function cduKey(k) { if (!CDU_KEYS.has(k)) return false; cmd(`laminar/B738/button/fmc1_${k}`); return true; }
async function cduType(text) {
  for (const ch of text) { const k = ch === "." ? "period" : ch === "-" ? "minus" : ch === "/" ? "slash" : ch === " " ? "SP" : ch; if (cduKey(k)) await wait(120); }
}

// ---------- Checklists (Boeing 737NG style, verified against the sim) ----------
const yes = (ok, good, bad) => ({ ok, text: ok ? good : bad });
const CHECKLISTS = {
  "before start": [
    ["Parking brake", () => yes(state.parkBrake > 0.5, "Set", "Not set")],
    ["Passenger signs", () => yes(state.seatbelt >= 1, SEAT[Math.round(state.seatbelt)], "Seatbelts off")],
    ["Fuel", () => ({ ok: true, text: `${Math.round(state.fuel ?? 0)} kilograms` })],
    ["MCP", () => ({ ok: true, text: `Speed ${Math.round(state.mcpSpd)}, heading ${String(Math.round(state.mcpHdg)).padStart(3, "0")}, altitude ${Math.round(state.mcpAlt)}` })],
    ["Takeoff speeds", () => yes(state.v1 > 0 && state.vr > 0, `V1 ${Math.round(state.v1)}, VR ${Math.round(state.vr)}, V2 ${Math.round(state.v2)}`, "Not set in the FMC")],
    ["Stabilizer trim", () => ({ ok: true, text: state.trimCalc > 0 ? `FMC ${state.trimCalc.toFixed(1)} units, check set` : "Check set" })],
    ["Beacon", () => yes(state.beacon >= 1, "On", "Off")],
  ],
  "before takeoff": [
    ["Flaps", () => { const f = flapsAt(); return yes(f > 0 && f <= 25 && f === flapsNow(), `${f}, green light`, f === null || f !== flapsNow() ? flapsText() : f === 0 ? "Up, not set for takeoff" : `${f}, check`); }],
    ["Stabilizer trim", () => ({ ok: true, text: state.trimCalc > 0 ? `FMC ${state.trimCalc.toFixed(1)} units, check set` : "Check set" })],
    ["Autobrake", () => yes(Math.round(state.autobrake) === 0, "RTO", AUTOBRAKE[Math.round(state.autobrake)] ?? "Check")],
    ["Speedbrake", () => yes((state.sbLever ?? 0) < 0.02, "Down detent", sbArmed() ? "Armed, should be down" : "Not down")],
    ["Transponder", () => yes(Math.round(state.xpdrPos) === 5, "TA RA", XPDR[Math.round(state.xpdrPos)] ?? "Check")],
    ["Landing lights", () => yes(landingOn(), "On", "Off")],
    ["Position and strobe", () => yes(Math.round(state.posLight) === 1, "Strobe and steady", Math.round(state.posLight) === -1 ? "Steady only" : "Off")],
  ],
  "approach": [
    ["Altimeters", () => yes(!(state.baroStd >= 1), `${(state.baro ?? 0).toFixed(2)} set`, "Still on standard")],
    ["Minimums", () => yes(state.dh > 0, `${Math.round(state.dh)} set`, "Not set")],
    ["Autobrake", () => yes(Math.round(state.autobrake) >= 2, AUTOBRAKE[Math.round(state.autobrake)], AUTOBRAKE[Math.round(state.autobrake)] ?? "Check")],
    ["Vref", () => yes(state.vref > 0, `${Math.round(state.vref)}`, "Not set in the FMC")],
  ],
  "landing": [
    ["Speedbrake", () => yes(sbArmed(), state.speedbrakeArmed >= 1 ? "Armed, green light" : "Armed", "Not armed")],
    ["Landing gear", () => { const g = gearReal(); return yes(g === "down", "Down, three green", g === "transit" ? "In transit" : state.gearZibo > 0.9 ? "Lever down, not three green" : state.gearZibo > 0.4 ? "Off" : "Up"); }],
    ["Flaps", () => { const f = flapsAt(); return yes(f >= 15 && f === flapsNow(), `${f}, green light`, f === null || f !== flapsNow() ? flapsText() : `${f}, not landing flaps`); }],
  ],
  "shutdown": [
    ["Parking brake", () => yes(state.parkBrake > 0.5, "Set", "Not set")],
    ["Engines", () => yes((state.n1L ?? 0) < 5 && (state.n1R ?? 0) < 5, "Cutoff", "Still running")],
    ["Seatbelts", () => yes(Math.round(state.seatbelt) === 0, "Off", SEAT[Math.round(state.seatbelt)])],
    ["Beacon", () => yes(!(state.beacon >= 1), "Off", "On")],
  ],
};
// Runs inside the command queue, so only one checklist or flow at a time; "cancel" stops it between items
async function runChecklist(nameRaw, token = { cancelled: false }) {
  const name = Object.keys(CHECKLISTS).find((k) => nameRaw.includes(k));
  if (!name) { say("Unable, checklist"); return { ok: false, text: "Unknown checklist" }; }
  const results = [];
  say(`${name} checklist`);
  for (const [item, check] of CHECKLISTS[name]) {
    if (token.cancelled) return { ...cancelledRes(`${name} checklist`, token), results };
    const res = check(); results.push({ item, ...res });
    say(`${item}. ${res.text}${res.ok ? "" : ". Check."}`);
    await wait(1500);
  }
  if (token.cancelled) return { ...cancelledRes(`${name} checklist`, token), results };
  const bad = results.filter((x) => !x.ok).length;
  say(bad ? `${name} checklist, ${bad} item${bad > 1 ? "s" : ""} to check` : `${name} checklist complete`);
  return { ok: results.every((x) => x.ok), text: `${name} checklist`, results };
}

// Live (silent) evaluation for the visual checklist in the app. Items marked manual need a pilot tick.
const MANUAL = { "before start": ["Flight deck preparation", "Doors closed"], "before takeoff": ["Takeoff briefing", "Cabin secure"], approach: ["Approach briefing"], landing: ["Cabin secure"], shutdown: ["APU or external power"] };
function evaluateChecklist(name) {
  if (!CHECKLISTS[name]) return null;
  return { name, items: [...(MANUAL[name] || []).map((item) => ({ item, manual: true })), ...CHECKLISTS[name].map(([item, check]) => { try { return { item, ...check() }; } catch { return { item, ok: false, text: "No data" }; } })] };
}

// Flight track for the map. A new flight starts a new track (newFlight below): trackId changes so the app clears
// its map, and trackBase counts points dropped from the front so the app's "from" index stays valid.
const track = []; let trackId = 1, trackBase = 0, flightSaved = false, lastStart = 0;
function newFlight(why) {
  if (Date.now() - lastStart < 30000) return; // one reset per event (jump + engine start can come together)
  lastStart = Date.now(); track.length = 0; trackBase = 0; trackId++; flightSaved = false; log("info", `New flight track (${why})`);
}
// GPX export (opens in Google Earth, Little Navmap, etc.). Altitude in metres as GPX requires; time from the PC clock.
function trackGpx() {
  const name = route ? `${route.orig}-${route.dest}` : "Zibo flight";
  const pts = track.map(([la, lo, alt, ts]) => `<trkpt lat="${la}" lon="${lo}"><ele>${Math.round(alt * 0.3048)}</ele>${ts ? `<time>${new Date(ts * 1000).toISOString()}</time>` : ""}</trkpt>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Zibo Copilot" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${name}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
}
// Logbook: after each landing the flight is saved to flights/<date>_<route>.gpx (folder set in config.json)
function saveFlight() {
  if (track.length < 10) return;
  const dir = CFG.flightsDir; fs.mkdirSync(dir, { recursive: true });
  const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  const file = path.join(dir, `${stamp}_${route ? route.orig + route.dest : "voo"}.gpx`);
  fs.writeFileSync(file, trackGpx()); flightSaved = true; log("info", `Flight saved: ${path.basename(file)}`);
}
setInterval(() => {
  if (!state.connected || state.paused || !(state.lat || state.lon)) return;
  let last = track[track.length - 1];
  // New flight: the aircraft was moved (new airport/situation loaded: > ~10 km in one 2 s sample, impossible in flight),
  // or, after the last flight was saved, engines start again (turnaround) or a takeoff roll begins.
  const engines = (state.n1L ?? 0) > 15 || (state.n1R ?? 0) > 15;
  if (last && Math.hypot(last[0] - state.lat, last[1] - state.lon) > 0.1) newFlight("aircraft moved");
  else if (flightSaved && engines && !track.engines) newFlight("engine start");
  else if (flightSaved && co.phase === "takeoff") newFlight("takeoff");
  track.engines = engines; last = track[track.length - 1];
  if ((state.gs ?? 0) < 1 && last) return;
  if (!last || Math.hypot(last[0] - state.lat, last[1] - state.lon) > 0.0005) track.push([+state.lat.toFixed(5), +state.lon.toFixed(5), Math.round(state.alt ?? 0), Math.round(Date.now() / 1000)]);
  if (track.length > 20000) { trackBase += track.length - 20000; track.splice(0, track.length - 20000); }
}, 2000);

// ---------- Flows (copilot acts) ----------
const FLOWS = {
  "before start": ["seatbelts on", "beacon on", "transponder stby"],
  "before taxi": ["taxi light on", "autobrake rto"],
  "before takeoff": ["transponder ta/ra", "landing lights on", "strobes on", "taxi light off"],
  "after takeoff": ["gear up", "autobrake off"],
  "approach": ["autobrake 2", "seatbelts on"],
  "after landing": ["speedbrake down", "flaps up", "strobes off", "landing lights off", "taxi light on", "transponder stby", "autobrake off", "start apu"],
  "shutdown": ["parking brake set", "beacon off", "seatbelts off", "taxi light off"],
};
async function runFlow(nameRaw, token = { cancelled: false }) {
  const name = Object.keys(FLOWS).find((k) => nameRaw.includes(k));
  if (!name) { say("Unable, flow"); return { ok: false, text: "Unknown flow" }; }
  say(`${name} flow`);
  const results = [];
  for (const step of FLOWS[name]) {
    if (token.cancelled) return { ...cancelledRes(`${name} flow`, token), results };
    const res = await runCommand(step, true, token); results.push({ item: step, ...res }); await wait(300);
  }
  const bad = results.filter((x) => !x.ok).map((x) => x.item);
  say(bad.length ? `${name} flow complete, check ${bad.join(", ")}` : `${name} flow complete`);
  return { ok: !bad.length, text: `${name} flow`, results };
}

// ---------- Approach callouts (PM duties the Zibo GPWS does not do) ----------
// Stabilized criteria (typical 737 SOP): gear down, landing flaps, speed Vref-5..Vref+20, sink rate <= 1000 fpm.
function stabilityProblems() {
  const p = [], f = flapsAt(), ias = state.ias ?? 0, vref = state.vref ?? 0, vs = state.vs ?? 0;
  if (!gearDown()) p.push("gear");
  if (!(f === 30 || f === 40)) p.push("flaps");
  if (vref > 80 && (ias > vref + 20 || ias < vref - 5)) p.push(ias > vref + 20 ? "speed high" : "speed low");
  if (vs < -1000) p.push("sink rate");
  return p;
}
function approachCallouts(once) {
  const ra = state.ra ?? 9999, vs = state.vs ?? 0, descending = vs < -300;
  if (!descending || ra > 5000) return;
  if ((state.locValid ?? 0) > 0.5 && Math.abs(state.locDots ?? 9) < 2.4 && ra < 5000) once("loc", "Localizer alive");
  if ((state.gsValid ?? 0) > 0.5 && Math.abs(state.gsDots ?? 9) < 2.4 && ra < 5000) once("gs", "Glideslope alive");
  if (ra < 1050 && ra > 950) { const p = stabilityProblems(); once("st1000", p.length ? `One thousand, not stabilized, ${p.join(", ")}` : "One thousand, stabilized"); }
  if (ra < 550 && ra > 450) { const p = stabilityProblems(); once("st500", p.length ? `Five hundred, not stabilized, ${p.join(", ")}. Go around` : "Five hundred, stabilized"); }
  // continuous deviations below 1000 ft (each at most every 10 s)
  const nag = (k, text) => { if (!co.said.has(k)) { co.said.add(k); say(text); setTimeout(() => co.said.delete(k), 10000); } };
  if (ra < 1000 && ra > 50) {
    if (vs < -1200) nag("sink", "Sink rate");
    const vref = state.vref ?? 0, ias = state.ias ?? 0;
    if (vref > 80 && ias < vref - 5) nag("spdlo", "Speed");
    if ((state.gsValid ?? 0) > 0.5 && Math.abs(state.gsDots ?? 0) > 1) nag("gsdev", "Glideslope");
    if ((state.locValid ?? 0) > 0.5 && Math.abs(state.locDots ?? 0) > 1) nag("locdev", "Localizer");
  }
}

// ---------- PM callouts and monitoring ----------
const co = { phase: "idle", said: new Set(), lastGround: true, lastMcpAlt: 0 };
const FLAP_LIMIT = { 1: 250, 2: 250, 5: 250, 10: 210, 15: 200, 25: 190, 30: 175, 40: 162 };
setInterval(() => {
  if (!state.connected || state.paused) return;
  const g = state.onGround >= 1, ias = state.ias ?? 0, agl = (state.agl ?? 0) * 3.28084;
  const once = (k, text) => { if (!co.said.has(k)) { co.said.add(k); say(text); } };
  if (g && ias < 30) { co.said.clear(); co.phase = "ground"; }
  if (co.phase === "ground" && g && ias >= 40 && (state.n1L ?? 0) > 70) co.phase = "takeoff";
  if (co.phase === "takeoff") {
    if (ias >= 40 && (state.n1L ?? 0) > 80 && (state.n1R ?? 0) > 80) once("thrust", "Thrust set");
    if (ias >= 80) once("80", "Eighty knots");
    if (state.v1 > 80 && ias >= state.v1) once("v1", "V one");
    if (state.vr > 80 && ias >= state.vr) once("vr", "Rotate");
    if (!g && (state.vs ?? 0) > 300 && agl > 30) { once("pr", "Positive rate"); co.phase = "airborne"; }
  }
  if (!g) {
    // one thousand to go (climb or descent towards MCP altitude)
    if (Math.round(state.mcpAlt) !== co.lastMcpAlt) { co.said.delete("1000"); co.lastMcpAlt = Math.round(state.mcpAlt); }
    const diff = (state.mcpAlt ?? 0) - (state.alt ?? 0), vs = state.vs ?? 0;
    if (Math.abs(diff) < 1100 && Math.abs(diff) > 900 && Math.sign(diff) === Math.sign(vs) && Math.abs(vs) > 500) once("1000", "One thousand to go");
    // monitoring
    // placard speed of the flaps actually out (surface), the larger detent while they move
    const fr = flapsReal(), f = fr.inTransit ? Math.max(fr.detent ?? 0, flapsNow()) : fr.detent ?? flapsNow();
    if (f > 0 && ias > FLAP_LIMIT[f] + 5) { if (!co.said.has("flapspd")) { co.said.add("flapspd"); say("Flap overspeed"); setTimeout(() => co.said.delete("flapspd"), 15000); } }
    if (agl < 1000 && agl > 200 && (state.vs ?? 0) < -300 && !gearDown()) once("gear", "Gear not down");
    if (agl < 1500 && agl > 300 && (state.vs ?? 0) < -300 && gearDown() && Math.round(state.autobrake) <= 1) once("ab", "Autobrake not set");
    if (agl < 1500 && agl > 300 && (state.vs ?? 0) < -300 && gearDown() && !sbArmed()) once("sbarm", "Speedbrake not armed");
    approachCallouts(once);
  }
  if (co.phase === "airborne" && g && !co.lastGround && ias > 60) { co.phase = "landing"; setTimeout(() => say((state.sbLever ?? 0) > 0.5 || (state.speedbrake ?? 0) > 0.5 ? "Speedbrakes up" : "Speedbrakes not up"), 1200); }
  if (co.phase === "landing" && g && ias < 62) { once("60", "Sixty knots"); co.phase = "ground"; setTimeout(saveFlight, 60000); }
  co.lastGround = g;
}, 200);

// ---------- SimBrief and METAR ----------
let route = null;
async function fetchSimbrief() {
  if (!PILOT_ID) throw new Error("No SimBrief Pilot ID: set simbrief.pilotId in config.json");
  if (!XP_DIR) throw new Error("X-Plane folder not found: set xplane.dir in config.json");
  const j = await (await fetch(`https://www.simbrief.com/api/xml.fetcher.php?userid=${PILOT_ID}&json=1`)).json();
  if (j.fetch?.status !== "Success") throw new Error(j.fetch?.status || "SimBrief error");
  const orig = j.origin.icao_code, dest = j.destination.icao_code, name = orig + dest;
  const plans = path.join(XP_DIR, "Output", "FMS plans"); fs.mkdirSync(plans, { recursive: true });
  const xpe = j.fms_downloads.xpe?.link;
  if (xpe) fs.writeFileSync(path.join(plans, name + ".fms"), Buffer.from(await (await fetch(j.fms_downloads.directory + xpe)).arrayBuffer()));
  fs.writeFileSync(path.join(plans, name + ".xml"), await (await fetch(`https://www.simbrief.com/api/xml.fetcher.php?userid=${PILOT_ID}`)).text());
  // planned altitude and cumulative distance per fix, for the vertical profile
  let cum = 0;
  const fixes = [].concat(j.navlog?.fix || []).map((f) => ({ id: f.ident, lat: Number(f.pos_lat), lon: Number(f.pos_long), alt: Number(f.altitude_feet) || 0, nm: (cum += Number(f.distance) || 0) }));
  route = { name, orig, dest, airac: j.params.airac, route: j.general.route, cruise: j.general.initial_altitude,
    fuel: { ramp: j.fuel.plan_ramp, units: j.params.units }, zfw: j.weights.est_zfw, pax: j.weights.pax_count,
    points: [{ id: orig, lat: Number(j.origin.pos_lat), lon: Number(j.origin.pos_long), alt: Number(j.origin.elevation) || 0, nm: 0 }, ...fixes.filter((x) => x.id !== dest), { id: dest, lat: Number(j.destination.pos_lat), lon: Number(j.destination.pos_long), alt: Number(j.destination.elevation) || 0, nm: cum }] };
  log("simbrief", `${name} loaded: FMC RTE, CO ROUTE ${name}`);
  return route;
}
async function metar(ids) {
  const clean = String(ids).toUpperCase().split(/[,\s]+/).filter((x) => /^[A-Z0-9]{3,4}$/.test(x)).slice(0, 4).join(",");
  if (!clean) return [];
  const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${clean}&format=json&taf=true`);
  const j = await r.json();
  return j.map((x) => ({ id: x.icaoId, raw: x.rawOb, taf: x.rawTaf || "", altim: x.altim, wind: `${x.wdir}/${x.wspd}` }));
}

// ---------- HTTP ----------
const PUB = path.join(__dirname, "..", "public");
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
const body = async (req) => { let b = ""; for await (const c of req) b += c; return JSON.parse(b || "{}"); };
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/pair" && acesso.hostAllowed(req.headers.host)) {
      if (!acesso.sameCode(url.searchParams.get("code"), ACCESS)) return json(res, 401, { ok: false, text: "Wrong pairing code" });
      res.writeHead(302, { "set-cookie": acesso.pairCookie(ACCESS), location: "/" }); return res.end();
    }
    const access = acesso.check(req, ACCESS);
    // An unpaired phone may load the page itself (it then shows how to pair); everything under /api needs pairing
    const pageOnly = access.status === 401 && req.method === "GET" && !url.pathname.startsWith("/api/");
    if (!access.ok && !pageOnly) return json(res, access.status, { ok: false, text: access.text });
    // pairing links for the phone, only to this PC
    if (url.pathname === "/api/pairing") return acesso.isLoopback(req.socket.remoteAddress) ? json(res, 200, { urls: lanUrls() }) : json(res, 403, { ok: false });
    if (url.pathname === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      const iv = setInterval(() => res.write(`data: ${JSON.stringify({ ...state, fps: state.framePeriod ? 1 / state.framePeriod : 0, flaps: flapsNow(),
        fma: seenNonZero(state, ["pfdSpd", "pfdHdg", "pfdAlt"]) ? fma(state) : null, gear: gearReal(), flapsReal: flapsReal(),
        autobrakeTxt: AUTOBRAKE[Math.round(state.autobrake ?? 1)], xpdrTxt: XPDR[Math.round(state.xpdrPos ?? 1)], cdu: cduText(), events: events.slice(-10), simVersionTxt: compat.describeVersion(state.simVersion), voiceBackend: voice.backend })}\n\n`), 250);
      req.on("close", () => clearInterval(iv)); return;
    }
    if (url.pathname === "/api/cmd" && req.method === "POST") return json(res, 200, await handleCommand((await body(req)).text));
    if ((url.pathname === "/api/cdu" || url.pathname === "/api/mcp") && req.method === "POST" && !fresh()) return json(res, 503, { ok: false, text: "No data from the simulator" });
    if (url.pathname === "/api/cdu" && req.method === "POST") { const b = await body(req); if (b.type) await cduType(String(b.type).toUpperCase()); else cduKey(b.key); return json(res, 200, { ok: true }); }
    if (url.pathname === "/api/mcp" && req.method === "POST") { const ok = mcpAction(await body(req)); return json(res, ok ? 200 : 400, { ok }); }
    if (url.pathname === "/api/simbrief" && req.method === "POST") return json(res, 200, await fetchSimbrief());
    if (url.pathname === "/api/route") return json(res, 200, route || {});
    if (url.pathname === "/api/metar") return json(res, 200, await metar(url.searchParams.get("ids")));
    if (url.pathname === "/api/checklist") return json(res, 200, evaluateChecklist(url.searchParams.get("name")) || {});
    if (url.pathname === "/api/track.gpx") { res.writeHead(200, { "content-type": "application/gpx+xml", "content-disposition": `attachment; filename="${route ? route.orig + route.dest : "zibo-flight"}.gpx"` }); return res.end(trackGpx()); }
    if (url.pathname === "/api/track") { // ?from = absolute point index the app already has; id changes on a new flight
      const from = Math.max(0, Number(url.searchParams.get("from") || 0) - trackBase);
      return json(res, 200, { id: trackId, base: trackBase, points: track.slice(from) });
    }
    if (url.pathname === "/api/lists") return json(res, 200, { checklists: Object.keys(CHECKLISTS), flows: Object.keys(FLOWS) });
    const f = path.join(PUB, url.pathname === "/" ? "index.html" : path.normalize(url.pathname).replace(/^([\\/])+/, ""));
    if (!f.startsWith(PUB) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  } catch (e) { json(res, 500, { ok: false, text: e.message }); }
}).listen(PORT, CFG.bindAddress, () => {
  console.log(`Zibo Copilot on http://localhost:${PORT}  (listening on ${CFG.bindAddress})`);
  console.log(`X-Plane UDP ${XP.host}:${XP.port} | X-Plane folder: ${XP_DIR || "not found (set xplane.dir)"} | voice: ${voice.backend}`);
  if (CFG.bindAddress !== "127.0.0.1") console.log(`Phone (same Wi-Fi, open once to pair): ${lanUrls().join("  ") || "no network"}`);
});
