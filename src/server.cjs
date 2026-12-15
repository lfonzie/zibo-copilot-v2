// Zibo Copilot (Zibo 737-800X, X-Plane 11 and 12): UDP 49000 <-> web app on http://localhost:8790
// Features: live state, moving map, English voice/typed commands, Zibo CDU mirror + keypad,
// verified checklists, copilot flows, PM callouts and monitoring, SimBrief, METAR.
// Settings: config.json (see config.example.json). Compatibility: src/compat.cjs and profiles/.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { loadConfig, findZiboDir, findXPlaneDirs, looksLikeXPlane, ROOT } = require("./config.cjs");
const SETTINGS = require("./lib/settings.cjs");
const UPDATE = require("./lib/update.cjs");
const compat = require("./compat.cjs");
const { createVoice } = require("./voice.cjs");
const { parseAltimeter, altimeterReadback } = require("./lib/altimetro.cjs");
const { fma } = require("./lib/fma.cjs");
const { gearState, flapsActual, createSeen } = require("./lib/configuracao.cjs");
const { createQueue } = require("./lib/fila.cjs");
const { needsConfirm, CONFIRM, NEGATIVE } = require("./lib/fala.cjs");
const { Logbook, totals, csv } = require("./lib/debrief.cjs");
const EFB = require("./lib/efb.cjs");
const TAXI = require("./lib/taxi.cjs");
let taxiRoute = null; // the last taxi clearance drawn on the map
// Zibo textures the app may show, read from the local X-Plane folder at runtime (never copied into git). DDS ones are
// converted to PNG once, in a worker thread, and cached in <cacheDir>.
const DDS = require("./lib/dds.cjs");
const ZIBO_TEX = { overhead2: "738cockpit_overhead2.png", glare: "738cockpit_pedestal_glare.dds", overhead: "738cockpit_overhead.dds" };
const { buildChecklists, runChecklist: runChecklistItems, RESPONSE: CK_RESPONSE, REPEAT: CK_REPEAT, SKIP: CK_SKIP } = require("./lib/checklists.cjs");
const { next: nextPhase, LABEL: PHASE_LABEL, SUGGEST: PHASE_SUGGEST } = require("./lib/fases.cjs");
const acesso = require("./lib/acesso.cjs");

// ZC_CONFIG_FILE: another settings file (tests); the default is config.json next to package.json
const CONFIG_FILE = process.env.ZC_CONFIG_FILE || path.join(ROOT, "config.json");
const CFG = loadConfig({ file: CONFIG_FILE });
// The start scripts (Start-Windows.cmd, Start-Mac.command) start the server again when it exits: Settings can then
// apply a change by restarting. Run with "npm start", the pilot restarts it.
const SUPERVISED = process.env.ZC_SUPERVISED === "1";
const PORT = CFG.httpPort;
const XP = { host: CFG.xplane.host, port: CFG.xplane.port };
const XP_DIR = CFG.xplane.dir;
const PILOT_ID = String(CFG.simbrief.pilotId || "").trim();
const voice = createVoice(CFG.voice);
// Logbook in <flightsDir>/logbook; ZC_LOGBOOK_DIR=":memory:" keeps it in memory (tests)
const logbook = new Logbook(process.env.ZC_LOGBOOK_DIR === ":memory:" ? null : process.env.ZC_LOGBOOK_DIR || path.join(CFG.flightsDir, "logbook"));
// Airport maps from the installed scenery: the index (37k airports, several seconds the first time) is built in a
// worker thread so the copilot keeps running, and cached in <cacheDir>/apt-index.json (rebuilt when scenery changes)
const AP = require("./lib/aeroportos.cjs");
let aptIndex = null;
setTimeout(() => {
  if (!XP_DIR) { log("info", "Airport maps off: choose the X-Plane folder in Settings"); return; }
  AP.loadIndexAsync(XP_DIR, path.join(CFG.cacheDir, "apt-index.json")).then((idx) => { aptIndex = idx; }, (e) => console.warn("Airport index:", e.message));
}, 2000);
let profile = { datarefs: {}, commands: {} }; let simMajor = null;
// Pairing code for other devices (phone). Kept in a local file, not in git; delete the file to unpair everything.
const ACCESS = acesso.loadOrCreateCode(CFG.accessFile);
const lanUrls = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => `http://${i.address}:${PORT}/pair?code=${ACCESS}`);
// The Zibo folder inside X-Plane (setting xplane.ziboDir, else found by its b738.acf), for the xlua helper and textures
const ZIBO_DIR = CFG.xplane.ziboDir || findZiboDir(XP_DIR);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Simulator connection: UDP (default, X-Plane 11 and 12) or the X-Plane 12 web API ----------
// (src/lib/sim-xp11.cjs, src/lib/sim-xp12.cjs; nothing else talks to the simulator directly)
if (!["udp", "webapi"].includes(CFG.xplane.transport)) console.warn(`xplane.transport "${CFG.xplane.transport}" is not "udp" or "webapi": using UDP`);
const sim = CFG.xplane.transport === "webapi"
  ? require("./lib/sim-xp12.cjs").createXp12({ host: XP.host, port: CFG.xplane.webApiPort, log: (t) => console.warn(t) })
  : require("./lib/sim-xp11.cjs").createXp11({ host: XP.host, port: XP.port });
const cmd = (c) => sim.cmd(compat.mapCommand(c, profile));
const setRef = (r, v) => sim.setRef(r, v);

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
  apFdFo: "laminar/B738/autopilot/flight_director_fo_pos", apCrsR: "laminar/B738/autopilot/course_copilot",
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
  paused: "sim/time/paused", framePeriod: "sim/time/framerate_period", flightTime: "sim/time/total_flight_time_sec",
  // FMA as the Zibo PFD shows it (values: PFD_* constants in B738.glaresheild.lua; see lib/fma.cjs)
  pfdSpd: "laminar/B738/autopilot/pfd_spd_mode", pfdHdg: "laminar/B738/autopilot/pfd_hdg_mode", pfdAlt: "laminar/B738/autopilot/pfd_alt_mode",
  pfdHdgArm: "laminar/B738/autopilot/pfd_hdg_mode_arm", pfdAltArm: "laminar/B738/autopilot/pfd_alt_mode_arm",
  // real gear legs and flap surface (the datarefs the Zibo reads; see lib/configuracao.cjs)
  gearDep0: "sim/aircraft/parts/acf_gear_deploy[0]", gearDep1: "sim/aircraft/parts/acf_gear_deploy[1]", gearDep2: "sim/aircraft/parts/acf_gear_deploy[2]",
  flapDeg: "sim/flightmodel2/wing/flap1_deg[0]",
  gNormal: "sim/flightmodel/forces/g_nrml",
  // push-to-talk held on a joystick button bound to copilot/push_to_talk (xlua helper)
  ptt: "copilot/ptt",
  // Zibo FMC: distance to T/D (9999 or 0 without one) and to destination (B738.a_fms.lua)
  fmcTd: "laminar/B738/fms/vnav_td_dist", fmcDist: "laminar/B738/fms/dist_to_dest",
  // 0 = the Zibo first officer says 80 knots, V1, rotate and positive rate itself (B738.a_AXP_4_FMOD_logic.lua)
  ziboFoOff: "laminar/b738/fmodpack/disable_fo_callout",
  // Overhead positions for the 737NG checklists (manipulators and animation ranges of b738_cockpit.obj,
  // listed with tools/manipuladores-zibo.cjs and faixa-dataref-zibo.cjs)
  noSmoking: "laminar/B738/toggle_switch/no_smoking_pos", rudderTrim: "sim/cockpit2/controls/rudder_trim", aileronTrim: "sim/cockpit2/controls/aileron_trim",
  genOffBus1: "laminar/B738/annunciator/gen_off_bus1", genOffBus2: "laminar/B738/annunciator/gen_off_bus2",
  probeA: "laminar/B738/toggle_switch/capt_probes_pos", probeB: "laminar/B738/toggle_switch/fo_probes_pos",
  wingHeat: "laminar/B738/ice/wing_heat_pos", eng1Heat: "laminar/B738/ice/eng1_heat_pos", eng2Heat: "laminar/B738/ice/eng2_heat_pos",
  isoValve: "laminar/B738/air/isolation_valve_pos", starter1: "laminar/B738/engine/starter1_pos", starter2: "laminar/B738/engine/starter2_pos",
  mixture1: "laminar/B738/engine/mixture_ratio1", mixture2: "laminar/B738/engine/mixture_ratio2",
  bleed1: "laminar/B738/toggle_switch/bleed_air_1_pos", bleed2: "laminar/B738/toggle_switch/bleed_air_2_pos",
  packL: "laminar/B738/air/l_pack_pos", packR: "laminar/B738/air/r_pack_pos", slatsTransit: "laminar/B738/annunciator/slats_transit",
  landAlt: "laminar/B738/pressurization/knobs/landing_alt",
  fuelL1: "laminar/B738/fuel/fuel_tank_pos_lft1", fuelL2: "laminar/B738/fuel/fuel_tank_pos_lft2", fuelR1: "laminar/B738/fuel/fuel_tank_pos_rgt1",
  fuelR2: "laminar/B738/fuel/fuel_tank_pos_rgt2", fuelC1: "laminar/B738/fuel/fuel_tank_pos_ctr1", fuelC2: "laminar/B738/fuel/fuel_tank_pos_ctr2",
  elecHyd1: "laminar/B738/toggle_switch/electric_hydro_pumps1_pos", elecHyd2: "laminar/B738/toggle_switch/electric_hydro_pumps2_pos",
  winLF: "laminar/B738/ice/window_heat_l_fwd_pos", winLS: "laminar/B738/ice/window_heat_l_side_pos",
  winRF: "laminar/B738/ice/window_heat_r_fwd_pos", winRS: "laminar/B738/ice/window_heat_r_side_pos",
};
// overhead panel datarefs and annunciators (src/lib/overhead.cjs), added to the base list so profiles can rename them;
// a dataref already subscribed under another name is not subscribed again: its value is copied to the alias
const OVH = require("./lib/overhead.cjs");
const ALIAS = {};
for (const [k, v] of Object.entries(OVH.REFS)) {
  if (k in BASE_REFS) continue;
  const owner = Object.keys(BASE_REFS).find((x) => BASE_REFS[x] === v);
  if (owner) (ALIAS[owner] ??= []).push(k); else BASE_REFS[k] = v;
}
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
// idx: < LEN_BASE state keys, LEN_BASE.. CDU line lengths (xlua helper), CDU_BASE.. one CDU character each
// (UDP only: the web API sends each CDU line whole, so the helper's lengths are not needed there)
const lenEntries = (hz) => (sim.kind === "xp11" ? CDU_LINES.map((l, li) => ({ idx: LEN_BASE + li, ref: `copilot/fmc1/len[${li}]`, hz })) : []);
function subscribe(on) {
  sim.subscribe([
    ...keys.map((k, i) => ({ idx: i, ref: REFS[k], hz: on ? 10 : 0 })),
    ...CDU_LINES.flatMap((l, li) => Array.from({ length: 24 }, (_, c) => ({ idx: CDU_BASE + li * 24 + c, ref: `laminar/B738/fmc1/${l}[${c}]`, hz: on ? 4 : 0 }))),
    ...lenEntries(on ? 4 : 0),
  ]);
}
sim.onValues = (pairs) => {
  for (const [idx, v] of pairs) {
    if (idx >= CDU_BASE) { const j = idx - CDU_BASE; const l = CDU_LINES[Math.floor(j / 24)]; if (l) cduBytes[l][j % 24] = v; }
    else if (idx >= LEN_BASE) { if (idx - LEN_BASE < cduLen.length) cduLen[idx - LEN_BASE] = v; }
    else { const k = keys[idx]; if (k) { state[k] = v; if (ALIAS[k]) for (const a of ALIAS[k]) state[a] = v; } }
  }
  state.connected = true; state.lastUpdate = Date.now();
  checkSimVersion();
};
// When the sim version is known, apply profiles/xp<major>.json and re-subscribe the datarefs it renames
function checkSimVersion() {
  const major = compat.majorFromInternal(state.simVersion);
  if (!major || major === simMajor) return;
  simMajor = major; profile = compat.loadProfile(major);
  const next = compat.applyProfile(BASE_REFS, profile); warnDuplicates(next);
  const changed = keys.map((k, i) => [k, i]).filter(([k]) => next[k] !== REFS[k]);
  if (changed.length) {
    sim.subscribe(changed.map(([k, i]) => ({ idx: i, ref: REFS[k], hz: 0 })));
    sim.subscribe(changed.map(([k, i]) => ({ idx: i, ref: next[k], hz: 10 })));
  }
  REFS = next;
  if (!compat.SUPPORTED.includes(major)) log("info", `X-Plane ${major} is not tested; use X-Plane 11 or 12`);
  log("info", `X-Plane ${compat.describeVersion(state.simVersion)} detected`);
}
const subscribeLen = () => sim.subscribe(lenEntries(4));
// A subscription made before a dataref exists stays dead: when X-Plane restarts, the copilot subscribes while the Zibo
// is still loading, and its laminar/* datarefs (CDU, overhead, FMA) never answer. So everything is subscribed again
// when the xlua helper appears (the Zibo finished loading, also after an aircraft reload), and 20, 60 and 120 s after
// X-Plane comes back, in case the helper is not installed.
const resub = { stale: true, helper: false, timers: [] };
sim.start(() => { subscribe(true); setInterval(() => {
  if (Date.now() - state.lastUpdate > 3000) { state.connected = false; resub.stale = true; subscribe(true); return; }
  // a new session: X-Plane came back, or an aircraft/situation was loaded (its flight time goes back to zero)
  const reloaded = state.flightTime != null && resub.flightTime != null && state.flightTime < resub.flightTime - 5;
  resub.flightTime = state.flightTime;
  if (resub.stale || reloaded) {
    if (reloaded) log("info", "Aircraft or situation loaded: subscribing again");
    resub.stale = false; resub.timers.forEach(clearTimeout); resub.timers = [20000, 60000, 120000].map((ms) => setTimeout(() => subscribe(true), ms));
  }
  if (sim.kind !== "xp11") return; // the web API sends CDU lines whole and finds late datarefs by itself
  const h = cduHelper();
  if (h && !resub.helper) { log("info", "Zibo loaded: subscribing again"); subscribe(true); }
  resub.helper = h;
  if (!h) { cduLen.fill(-1); subscribeLen(); } // helper dataref appears only after the Zibo finishes loading
}, 3000); });
const cduHelper = () => cduLen.some((n) => n > 0);
// Commands only go out with live data: X-Plane answers RREF at 10 Hz, so 2 s of silence means paused loading, crashed or closed
const STALE_MS = 2000;
const fresh = () => state.connected && Date.now() - state.lastUpdate < STALE_MS;
const cduText = () => Object.fromEntries(CDU_LINES.map((l, li) => [l, cduBytes[l].map((b, c) => (cduHelper() && c >= cduLen[li]) ? " " : (b >= 32 && b < 127 ? String.fromCharCode(b) : b === 0 ? " " : "*")).join("")]));

// ---------- Speech ----------
const events = [];
function log(kind, text) { events.push({ t: Date.now(), kind, text }); if (events.length > 60) events.shift(); }
// warnings and stability calls also go to the flight log for the debrief
const WARNING = /overspeed|gear not down|speedbrakes? not|autobrake not set|not stabilized|sink rate|glideslope$|localizer$/i;
function say(text) {
  if (WARNING.test(text)) logbook.event("warning", text);
  // checklist and flow lines (a challenge may wait for the pilot's answer) and "Confirm, ...?" are never dropped as stale
  voice.speak(text, { keep: !!ck.long || /^Confirm, /.test(text) }); log("say", text);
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
// Like stepTo, for switches whose command direction is not documented: if a step moves the switch away from the
// target, the two commands are swapped (only used where a passing position is harmless: packs, isolation valve)
async function stepToSafe(key, target, a, b, max = 8) {
  let up = a, dn = b;
  for (let i = 0; i < max; i++) {
    const cur = Math.round(state[key] ?? 0); if (cur === target) return true;
    cmd(cur < target ? up : dn); await wait(350);
    const now = Math.round(state[key] ?? 0);
    // not closer (moved away, or stuck at the end stop): the other command is the right one
    if (Math.abs(target - now) >= Math.abs(target - cur)) [up, dn] = [dn, up];
  }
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
  [/^gear off/, async (token, inFlow) => {
    // after "gear up", the lever goes to OFF only when the three legs are up: a flow waits for them (up to 15 s),
    // a single command refuses while they move. A cancel stops the wait and nothing is moved.
    if (state.onGround >= 1) return "ground";
    if (inFlow && (state.gearZibo ?? 0) > 0.9) return "notup"; // "gear up" did not happen: leave the lever down
    if ((state.gearZibo ?? 1) < 0.1 && gearReal() !== "up") {
      if (!inFlow) return "transit";
      for (let i = 0; i < 75 && gearReal() !== "up"; i++) { if (token?.cancelled) return "cancelled"; await wait(200); }
      if (token?.cancelled) return "cancelled";
    }
    cmd("laminar/B738/push_button/gear_off"); for (let i = 0; i < 8 && Math.abs((state.gearZibo ?? 0) - 0.5) > 0.2; i++) await wait(150); return Math.abs((state.gearZibo ?? 0) - 0.5) <= 0.2; }, "Gear off"],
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
let pendingConfirm = null; // { raw, t, at } a critical voice command heard with low confidence
async function handleCommand(raw, confidence) {
  let t = norm(raw);
  if (pendingConfirm && Date.now() - pendingConfirm.at > 10000) pendingConfirm = null;
  if (/^(cancel|stop|disregard|belay that)$/.test(t)) {
    pendingConfirm = null;
    // a checklist or flow announces its own "... cancelled"; anything else is confirmed here
    const long = ck.long; log("heard", t); const n = queue.cancel(); cancelWaitingChecklist(); voice.flush(); const text = n ? "Cancelled" : "Nothing to cancel"; if (!n || !long) say(text); return { ok: n > 0, text };
  }
  // an answer to the checklist item being read ("checked", "set", "repeat", "skip") goes straight to it
  if (ck.waiting && (CK_RESPONSE.test(t) || CK_REPEAT.test(t) || CK_SKIP.test(t))) { log("heard", t); ck.waiting(t); return { ok: true, text: "Answer taken" }; }
  if (/^(resume|continue)( the)?( checklist)?$/.test(t)) {
    pendingConfirm = null;
    if (!ck.last) { say("No checklist to resume"); return { ok: false, text: "No checklist to resume" }; }
    if (ck.long) { log("heard", t); const text = `Unable, ${ck.long} in progress`; say(text); return { ok: false, text, busy: true }; }
    const { name, at } = ck.last;
    const res = await queue.run((token) => runChecklist(name, token, at), 300000);
    if (res.busy || res.timedOut) { if (res.timedOut) cancelWaitingChecklist(); say(res.text); }
    return res;
  }
  // during a checklist or flow other commands are refused at once instead of waiting minutes in the queue
  if (ck.long) { pendingConfirm = null; log("heard", t); const text = `Unable, ${ck.long} in progress`; say(text); return { ok: false, text, busy: true }; }
  // a critical voice command heard with low confidence is read back as "Confirm, ...?" and runs only on "confirm"
  // a "confirm" heard while the question is still being spoken is most likely the microphone hearing the copilot
  if (pendingConfirm && CONFIRM.test(t) && voice.saying(`Confirm, ${pendingConfirm.t}?`)) { log("heard", `${t} (ignored: question still being asked)`); return { ok: false, text: "Wait for the question" }; }
  if (pendingConfirm && CONFIRM.test(t) && !(confidence < 0.7)) { log("heard", t); ({ raw, t } = pendingConfirm); pendingConfirm = null; }
  else if (pendingConfirm && NEGATIVE.test(t)) { pendingConfirm = null; log("heard", t); say("Disregard"); return { ok: false, text: "Disregarded" }; }
  else if (needsConfirm(t, confidence)) {
    pendingConfirm = { raw, t, at: Date.now() }; log("heard", `${t} (${Math.round(confidence * 100)}%)`);
    say(`Confirm, ${t}?`); return { ok: false, text: `Confirm, ${t}?`, confirm: true };
  } else pendingConfirm = null; // any other command drops a pending confirmation
  const res = await queue.run((token) => runCommand(raw, false, token), /checklist$/.test(t) ? 300000 : LONG.test(t) ? 120000 : 10000);
  // "Busy" and "Timed out" are spoken here. A cancelled checklist/flow already said "... cancelled" and a command
  // dropped from the queue was covered by the "Cancelled" answer to the pilot's cancel, so nothing is said twice.
  if (res.busy || res.timedOut) { if (res.busy) log("heard", t); if (res.timedOut) cancelWaitingChecklist(); say(res.text); }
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
  // ATC taxi clearance: route on the scenery taxi network (lib/taxi.cjs), shown on the map; it only draws, never moves the aircraft
  if (/^(clear|cancel|delete) (the )?taxi route$/.test(t)) { taxiRoute = null; return r("Taxi route cleared", true); }
  if (/^taxi (via|to) /.test(t)) {
    const p = TAXI.parseTaxi(t); if (!p) return r("Say again the taxi route", false);
    if (!aptIndex) return r("Unable, airport maps still loading", false);
    const near = AP.nearest(aptIndex, state.lat, state.lon, 1)[0]; if (!near || near.nm > 5) return r("Unable, no airport here", false);
    const ap = AP.readAirport(aptIndex, near.icao), names = [...new Set(ap.taxi.edges.map((e) => e[2]).filter(Boolean))];
    const via = TAXI.resolveNames(p.via, names, p.breaks), unknown = via.filter((v) => !names.includes(v));
    if (unknown.length) return r(`Unable, no taxiway ${unknown.join(", ")} at ${near.icao}`, false);
    const res = TAXI.findRoute(ap.taxi, [state.lat, state.lon], via, p.hold);
    if (!res.ok) return r(res.text, false);
    taxiRoute = { icao: near.icao, via, hold: p.hold, points: res.points, holdShort: res.holdShort, meters: res.meters, at: Date.now() };
    return r(`Taxi via ${via.join(", ")}${p.hold ? `, hold short runway ${p.hold}` : ""}`, true);
  }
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
  for (const [re, act, readback] of ZIBO) if (re.test(t)) {
    const ok = await act(token, quiet); // quiet = step of a flow
    if (ok === "transit") return r("Unable, gear in transit", false);
    if (ok === "ground") return r("Unable, on ground", false);
    if (ok === "notup") return r("Unable, gear lever not up", false);
    if (ok === "cancelled") return { ok: false, text: `${readback} cancelled`, cancelled: true };
    return r(ok ? readback : `${readback}, not confirmed`, ok);
  }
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
  // APU switch 0 OFF, 1 ON, 2 START (spring back to ON); "dn" moves towards START (B738.zz.sim_cockpit.lua reads it)
  if (/^(apu off|apu stop|stop (the )?apu|shut ?down (the )?apu)$/.test(t)) {
    const ok = await stepTo("apuSwitch", 0, "laminar/B738/spring_toggle_switch/APU_start_pos_dn", "laminar/B738/spring_toggle_switch/APU_start_pos_up", 3);
    return r(ok ? "APU off" : "APU switch not confirmed", ok);
  }
  // ---- overhead (Zibo commands from b738_cockpit.obj; positions verified after each step) ----
  const twoOn = async (keys, want, cmds) => { for (let i = 0; i < keys.length; i++) if ((state[keys[i]] >= 0.5) !== want) cmd(cmds[i]); for (let i = 0; i < 10 && !keys.every((k) => (state[k] >= 0.5) === want); i++) await wait(150); return keys.every((k) => (state[k] >= 0.5) === want); };
  const onOffWord = (w) => (/^(on|auto)$/.test(w) ? true : /^off$/.test(w) ? false : null);
  if ((m = t.match(/^probe heats? (on|off)$/))) { const want = m[1] === "on"; const ok = await twoOn(["probeA", "probeB"], want, ["laminar/B738/toggle_switch/capt_probes_pos", "laminar/B738/toggle_switch/fo_probes_pos"]); return r(ok ? `Probe heat ${m[1]}` : "Probe heat not confirmed", ok); }
  if ((m = t.match(/^(?:engine )?bleeds? (on|off)$/))) { const want = m[1] === "on"; const ok = await twoOn(["bleed1", "bleed2"], want, ["laminar/B738/toggle_switch/bleed_air_1", "laminar/B738/toggle_switch/bleed_air_2"]); return r(ok ? `Bleeds ${m[1]}` : "Bleeds not confirmed", ok); }
  if ((m = t.match(/^window heats? (on|off)$/))) { const want = m[1] === "on"; const ok = await twoOn(["winLF", "winLS", "winRF", "winRS"], want, ["laminar/B738/toggle_switch/window_heat_l_fwd", "laminar/B738/toggle_switch/window_heat_l_side", "laminar/B738/toggle_switch/window_heat_r_fwd", "laminar/B738/toggle_switch/window_heat_r_side"]); return r(ok ? `Window heat ${m[1]}` : "Window heat not confirmed", ok); }
  if ((m = t.match(/^electric hydraulic pumps? (on|off)$/))) { const want = m[1] === "on"; const ok = await twoOn(["elecHyd1", "elecHyd2"], want, ["laminar/B738/toggle_switch/electric_hydro_pumps1", "laminar/B738/toggle_switch/electric_hydro_pumps2"]); return r(ok ? `Electric hydraulic pumps ${m[1]}` : "Hydraulic pumps not confirmed", ok); }
  if ((m = t.match(/^(engine anti ?ice|wing anti ?ice) (on|off)$/))) {
    const want = m[2] === "on", eng = m[1].startsWith("engine");
    const ok = eng ? await twoOn(["eng1Heat", "eng2Heat"], want, ["laminar/B738/toggle_switch/eng1_heat", "laminar/B738/toggle_switch/eng2_heat"]) : await twoOn(["wingHeat"], want, ["laminar/B738/toggle_switch/wing_heat"]);
    return r(ok ? `${eng ? "Engine" : "Wing"} anti-ice ${m[2]}` : "Anti-ice not confirmed", ok);
  }
  if ((m = t.match(/^fuel pumps? (on|off)$/))) {
    // the fuel pump switches are ATTR_manip_toggle on the dataref itself, so they are written directly; centre pumps only on with centre fuel
    const want = m[1] === "on" ? 1 : 0, keys = ["fuelL1", "fuelL2", "fuelR1", "fuelR2", ...(want ? [] : ["fuelC1", "fuelC2"])];
    for (const k of keys) setRef(REFS[k], want);
    for (let i = 0; i < 10 && !keys.every((k) => Math.round(state[k] ?? -1) === want); i++) await wait(150);
    const ok = keys.every((k) => Math.round(state[k] ?? -1) === want); return r(ok ? `Fuel pumps ${m[1]}${want ? ", center as required" : ""}` : "Fuel pumps not confirmed", ok);
  }
  if ((m = t.match(/^isolation valve (close|closed|auto|open)$/))) {
    const want = { close: 0, closed: 0, auto: 1, open: 2 }[m[1]];
    const ok = await stepToSafe("isoValve", want, "laminar/B738/toggle_switch/iso_valve_up", "laminar/B738/toggle_switch/iso_valve_dn"); return r(ok ? `Isolation valve ${["closed", "auto", "open"][want]}` : "Isolation valve not confirmed", ok);
  }
  if ((m = t.match(/^packs? (off|auto|high)$/))) {
    const want = { off: 0, auto: 1, high: 2 }[m[1]];
    const a = await stepToSafe("packL", want, "laminar/B738/toggle_switch/l_pack_up", "laminar/B738/toggle_switch/l_pack_dn");
    const b = await stepToSafe("packR", want, "laminar/B738/toggle_switch/r_pack_up", "laminar/B738/toggle_switch/r_pack_dn");
    return r(a && b ? `Packs ${m[1]}` : "Packs not confirmed", a && b);
  }
  if ((m = t.match(/^engine start switch(?:es)? (off|continuous|cont|flight|flt)$/))) {
    // knob GRD 0, OFF 1, CONT 2, FLT 3 clockwise; never to GRD (that is the start position). In b738_cockpit.obj the
    // knob is ATTR_manip_command_knob eng1_start_right eng1_start_left: the first command is the positive direction
    // (same order as irs_L_right, whose lua handler increases the position), so "right" never steps towards GRD here
    const want = { off: 1, continuous: 2, cont: 2, flight: 3, flt: 3 }[m[1]];
    const a = await stepTo("starter1", want, "laminar/B738/knob/eng1_start_right", "laminar/B738/knob/eng1_start_left", 3);
    const b = await stepTo("starter2", want, "laminar/B738/knob/eng2_start_right", "laminar/B738/knob/eng2_start_left", 3);
    return r(a && b ? `Engine start switches ${["", "off", "continuous", "flight"][want]}` : "Engine start switches not confirmed", a && b);
  }
  if ((m = t.match(/^(?:irs|irss|ir s) (off|nav|align)$/))) {
    if (m[1] === "off" && !(state.onGround >= 1)) return r("Unable, IRS off in flight", false);
    const want = { off: 0, align: 1, nav: 2 }[m[1]];
    const a = await stepTo("irsL", want, "laminar/B738/toggle_switch/irs_L_right", "laminar/B738/toggle_switch/irs_L_left", 4);
    const b = await stepTo("irsR", want, "laminar/B738/toggle_switch/irs_R_right", "laminar/B738/toggle_switch/irs_R_left", 4);
    return r(a && b ? `IRS ${m[1]}` : "IRS not confirmed", a && b);
  }
  if ((m = t.match(/^(?:fmc|cdu) (?:type )?(.+)$/))) { await cduType(m[1].toUpperCase().replace(/ /g, "")); return r("Typed", true); }
  for (const [re, c, readback] of SIMPLE) if (re.test(t)) { cmd(c); return r(readback, true); }
  return r("Say again", false);
}

// ---------- Overhead panel from the app (lib/overhead.cjs): one switch at a time, confirmed by its position or lamp ----------
async function setSwitch(id, target) {
  const sw = OVH.SWITCHES[id], why = OVH.refuse(id, target, state);
  if (why) return { ok: false, text: why };
  const name = `${sw.label} ${sw.pos?.[target] ?? sw.action}`;
  const at = () => OVH.position(sw, state, { landingOn });
  const done = (ok) => ({ ok, text: ok ? name : `${name} not confirmed` });
  switch (sw.kind) {
    case "toggle": if (at() !== target) cmd(sw.cmd); for (let i = 0; i < 10 && at() !== target; i++) await wait(150); return done(at() === target);
    case "dref": setRef(REFS[sw.key], target); for (let i = 0; i < 10 && at() !== target; i++) await wait(150); return done(at() === target);
    case "updn": return done(await stepToSafe(sw.key, target, sw.up, sw.dn));
    case "knob": return done(await stepTo(sw.key, target, sw.pos1, sw.neg, 4));
    case "moment": {
      // spring switch with its own OFF BUS lamp (GEN 1/2): sent only while that lamp is lit, so a generator already on
      // the bus is not cycled; switches without a lamp (GRD PWR, APU GEN) are sent and reported as sent
      if (sw.lamp && !(state["lamp_" + sw.lamp] > 0.5)) return { ok: true, text: `${sw.label} already on bus` };
      cmd(sw.cmd);
      if (!sw.lamp) return { ok: true, text: `${name}, sent` };
      for (let i = 0; i < 12 && state["lamp_" + sw.lamp] > 0.5; i++) await wait(150);
      return done(!(state["lamp_" + sw.lamp] > 0.5));
    }
    case "phrase": { const ph = sw.phrases[String(sw.values ? sw.values[target] : target)]; return ph ? runCommand(ph, true) : { ok: false, text: "Not available" }; }
    default: return { ok: false, text: "Not available" };
  }
}

// ---------- CDU ----------
const CDU_KEYS = new Set(["1L", "2L", "3L", "4L", "5L", "6L", "1R", "2R", "3R", "4R", "5R", "6R", ..."0123456789".split(""), "period", "minus", "slash", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), "SP", "clr", "del", "prev_page", "next_page", "init_ref", "menu", "n1_lim", "rte", "legs", "fix", "clb", "crz", "des", "dep_app", "hold", "prog", "exec"]);
// MCP buttons and knobs: only these Zibo commands (from the b738_cockpit.obj manipulators) are accepted
const MCP_CMDS = new Set(["n1_press","speed_press","vnav_press","lvl_chg_press","hdg_sel_press","lnav_press","vorloc_press","app_press","alt_hld_press","vs_press",
  "cmd_a_press","cmd_b_press","cws_a_press","cws_b_press","autothrottle_arm_toggle","flight_director_toggle","disconnect_toggle","change_over_press","spd_interv","alt_interv",
  "heading_up","heading_dn","altitude_up","altitude_dn","course_pilot_up","course_pilot_dn","bank_angle_up","bank_angle_dn","left_toga_press","left_at_dis_press","capt_disco_press",
  // F/O side of the MCP (b738_cockpit.obj: First Officer Flight Director, First Officer HSI OBS)
  "flight_director_fo_toggle","course_copilot_up","course_copilot_dn"]);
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

// ---------- Checklists (737NG normal checklists, verified against the Zibo; lib/checklists.cjs) ----------
const CHECKLISTS = buildChecklists({ state, SEAT, AUTOBRAKE, XPDR, gear: gearReal, flapsAt, flapsLever: flapsNow, flapsText, landingOn, sbArmed });
// Interactive: the running checklist waits for the pilot's answer; handleCommand routes "checked", "repeat", "skip" here
const ck = { waiting: null, last: null, long: null }; // long: "checklist" or "flow" while one is running // waiting: resolve(answer); last: { name, at } of a cancelled checklist
function checklistAnswer(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { ck.waiting = null; resolve(null); }, ms);
    ck.waiting = (a) => { clearTimeout(timer); ck.waiting = null; resolve(a); };
  });
}
// Exact name only ("after landing" must never run "landing"); a leading "the" is allowed
const findByName = (list, nameRaw) => { const n = String(nameRaw || "").trim().replace(/^the /, ""); return Object.keys(list).find((k) => k === n); };
const findChecklist = (nameRaw) => findByName(CHECKLISTS, nameRaw);
// Runs inside the command queue, so only one checklist or flow at a time; "cancel" stops it between items
async function runChecklist(nameRaw, token = { cancelled: false }, from = 0) {
  const name = findChecklist(nameRaw);
  if (!name) { say("Unable, checklist"); return { ok: false, text: "Unknown checklist" }; }
  const io = { say, wait, token, answer: (ms) => (token.cancelled ? Promise.resolve(null) : checklistAnswer(ms)) };
  ck.long = "checklist";
  let res; try { res = await runChecklistItems(name, CHECKLISTS[name], io, from); } finally { ck.long = null; }
  ck.last = res.cancelled ? { name, at: res.at } : null;
  if (!res.cancelled) logbook.event("checklist", name, { ok: res.ok, open: (res.results || []).filter((x) => !x.ok).map((x) => x.item) });
  if (res.cancelled && !token.timedOut) say(res.text); // after a timeout the pilot already heard "Timed out"
  return res;
}
const cancelWaitingChecklist = () => { if (ck.waiting) ck.waiting(null); };

// Live (silent) evaluation for the visual checklist in the app. Manual items need a pilot tick in the app.
function evaluateChecklist(name) {
  if (!CHECKLISTS[name]) return null;
  return { name, items: CHECKLISTS[name].map((it) => { if (it.manual) return { item: it.item, manual: true, text: it.manual }; try { return { item: it.item, ...it.check() }; } catch { return { item: it.item, ok: false, text: "No data" }; } }) };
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
  "before taxi": ["probe heat on", "isolation valve auto", "engine start switches continuous", "taxi light on", "autobrake rto"],
  "before takeoff": ["transponder ta/ra", "landing lights on", "strobes on", "taxi light off"],
  "after takeoff": ["gear up", "gear off", "autobrake off", "engine start switches off", "packs auto"],
  "approach": ["autobrake 2", "seatbelts on"],
  "landing": ["engine start switches continuous", "speedbrake arm", "landing lights on"],
  "after landing": ["speedbrake down", "flaps up", "probe heat off", "strobes off", "landing lights off", "taxi light on", "transponder stby", "autobrake off", "engine start switches off", "start apu"],
  "shutdown": ["parking brake set", "fuel pumps off", "electric hydraulic pumps off", "beacon off", "seatbelts off", "taxi light off"],
  "secure": ["window heat off", "packs off", "irs off"],
};
async function runFlow(nameRaw, token = { cancelled: false }) {
  const name = findByName(FLOWS, nameRaw);
  if (!name) { say("Unable, flow"); return { ok: false, text: "Unknown flow" }; }
  ck.long = "flow"; try { return await flowSteps(name, token); } finally { ck.long = null; }
}
async function flowSteps(name, token) {
  say(`${name} flow`);
  const results = [];
  for (const step of FLOWS[name]) {
    if (token.cancelled) return { ...cancelledRes(`${name} flow`, token), results };
    const res = await runCommand(step, true, token); results.push({ item: step, ...res }); await wait(300);
  }
  if (token.cancelled) return { ...cancelledRes(`${name} flow`, token), results }; // cancel during the last step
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
  if (ra < 1050 && ra > 950) { const p = stabilityProblems(); once("st1000", p.length ? `Not stabilized, ${p.join(", ")}` : "Stabilized"); } // the Zibo GPWS already says "one thousand"
  if (ra < 550 && ra > 450) { const p = stabilityProblems(); once("st500", p.length ? `Not stabilized, ${p.join(", ")}. Go around` : "Stable"); } // and "five hundred"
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
// The flight phase (lib/fases.cjs) decides which callouts apply. The Zibo has its own first officer callouts
// (80 knots, V1, rotate, positive rate) when laminar/b738/fmodpack/disable_fo_callout is 0; then the copilot stays
// quiet on those so they are not said twice. Its "1000 to go" is commented out in the Zibo, so the copilot keeps it.
const co = { phase: "preflight", mem: {}, said: new Set(), lastMcpAlt: 0, events: [] };
const FLAP_LIMIT = { 1: 250, 2: 250, 5: 250, 10: 210, 15: 200, 25: 190, 30: 175, 40: 162 };
// foCallouts in config.json: "copilot" (default) = the copilot always says them; "zibo" = never; "auto" = follow the
// Zibo dataref. "auto" is not the default because a dataref missing in a Zibo build reads 0, which would mean
// nobody calls V1 or rotate.
const ziboSaysFoCallouts = () => CFG.foCallouts === "zibo" || (CFG.foCallouts === "auto" && state.ziboFoOff !== undefined && !(state.ziboFoOff >= 1));
function phaseInput() {
  const f = fma(state);
  return { onGround: state.onGround, ias: state.ias, gs: state.gs, vs: state.vs, agl: (state.agl ?? 0) * 3.28084, alt: state.alt,
    n1L: state.n1L, n1R: state.n1R, parkBrake: state.parkBrake, cruiseAlt: route ? Number(route.cruise) || 0 : 0,
    toga: f && !(state.onGround >= 1) && (f.thrust === "GA" || f.pitch === "TO/GA") ? 1 : 0 };
}
// ---------- Flight log for the debrief (src/lib/debrief.cjs, files in <flightsDir>/logbook) ----------
const kgOf = (v) => (v == null || v === "" ? null : route?.fuel?.units === "lbs" ? Number(v) * 0.4536 : Number(v));
const planOf = () => (route ? { orig: route.orig, dest: route.dest, route: route.route, airac: route.airac, cruise: Number(route.cruise) || null,
  ramp: kgOf(route.fuel?.ramp), trip: kgOf(route.fuel?.trip), landing: kgOf(route.fuel?.landing), profile: route.points } : {});
function flightLog(from, to) {
  const fuel = state.fuel ?? null, now = Date.now();
  if (!logbook.id && !["preflight", "shutdown"].includes(to)) { logbook.start(planOf()); log("info", "Flight log started"); }
  if (!logbook.id) return;
  logbook.event("phase", to, { from });
  const f = logbook.current;
  if ((to === "pushback" || to === "taxi_out") && f.block_out == null) logbook.set({ block_out: now, fuel_out: fuel });
  if (to === "climb" && from === "takeoff" && f.takeoff == null) logbook.set({ takeoff: now, fuel_off: fuel });
  if (to === "approach") logbook.event("vref", String(Math.round(state.vref ?? 0)));
  if (to === "taxi_in") logbook.set({ landing: now, fuel_on: fuel });
  if (to === "shutdown") {
    logbook.set({ block_in: now, fuel_in: fuel });
    const rep = logbook.finish(now, state.vref ?? 0);
    if (rep?.analysis?.grade) { log("info", `Debrief ready: flight ${rep.id}, overall ${rep.analysis.grade.overall}`); say("Flight saved. Debrief ready."); }
  }
}
function onPhase(from, to) {
  co.events.push({ t: Date.now(), from, to }); if (co.events.length > 200) co.events.shift();
  try { flightLog(from, to); } catch (e) { log("info", `Flight log error: ${e.message}`); }
  log("phase", PHASE_LABEL[to]);
  if (to === "taxi_out" || to === "preflight" || to === "pushback" || to === "takeoff") co.said.clear();
  if (to === "takeoff" || to === "shutdown") taxiRoute = null; // the taxi route is done
  if (to === "go_around") { co.said.clear(); say("Go around"); }
  if (to === "taxi_in") setTimeout(saveFlight, 60000);
}
setInterval(() => {
  if (!state.connected || state.paused) return;
  const g = state.onGround >= 1, ias = state.ias ?? 0, agl = (state.agl ?? 0) * 3.28084;
  const once = (k, text) => { if (!co.said.has(k)) { co.said.add(k); say(text); } };
  // no position yet (X-Plane loading, or at the menu): no phase changes and nothing logged
  if (!(state.lat || state.lon)) return;
  const p = nextPhase(co.phase, phaseInput(), co.mem);
  if (p !== co.phase) { const from = co.phase; co.phase = p; co.mem = {}; onPhase(from, p); }
  if (logbook.id) try {
    logbook.touchdown({ onGround: g, vs: state.vs, ias, g: state.gNormal });
    logbook.sample({ lat: state.lat, lon: state.lon, alt: state.alt, agl, ias, gs: (state.gs ?? 0) * 1.944, vs: state.vs, n1: state.n1L,
      flaps: flapsAt() ?? flapsNow(), gear: gearReal(), phase: co.phase, fuel: state.fuel });
  } catch (e) { /* the log never stops the callouts */ }
  if (co.phase === "takeoff") {
    if (ias >= 40 && (state.n1L ?? 0) > 80 && (state.n1R ?? 0) > 80) once("thrust", "Thrust set");
    if (!ziboSaysFoCallouts()) {
      if (ias >= 80) once("80", "Eighty knots");
      if (state.v1 > 80 && ias >= state.v1) once("v1", "V one");
      if (state.vr > 80 && ias >= state.vr) once("vr", "Rotate");
      if (!g && (state.vs ?? 0) > 300 && agl > 30) once("pr", "Positive rate");
    }
  }
  // speedbrake check just after touchdown (the landing phase starts at 100 ft, before it)
  if (co.phase === "landing" && g && !co.said.has("sbtd")) { co.said.add("sbtd"); setTimeout(() => say((state.sbLever ?? 0) > 0.5 || (state.speedbrake ?? 0) > 0.5 ? "Speedbrakes up" : "Speedbrakes not up"), 1200); }
  if (co.phase === "landing" && g && ias < 62 && ias > 30) once("60", "Sixty knots");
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
    approachCallouts(once); // as before phase 2: it checks the descent and the radio altitude itself
  }
}, 200);

// ---------- SimBrief and METAR ----------
// the last SimBrief plan is kept, so a server restart in the middle of a flight keeps the route, EFB and debrief plan
const ROUTE_FILE = process.env.ZC_ROUTE_FILE || path.join(CFG.cacheDir, "route.json");
// a plan saved more than 24 h ago belongs to another flight: it is not reloaded (it would drive phases and the debrief)
let route = (() => { try { if (Date.now() - fs.statSync(ROUTE_FILE).mtimeMs > 24 * 3600000) return null; return JSON.parse(fs.readFileSync(ROUTE_FILE, "utf8")); } catch { return null; } })();
async function fetchSimbrief() {
  if (!PILOT_ID) throw new Error("No SimBrief Pilot ID: add it in Settings (Status panel)");
  if (!XP_DIR) throw new Error("X-Plane folder not found: choose it in Settings (Status panel)");
  const j = await (await fetch(`https://www.simbrief.com/api/xml.fetcher.php?userid=${PILOT_ID}&json=1`)).json();
  if (j.fetch?.status !== "Success") throw new Error(j.fetch?.status || "SimBrief error");
  const orig = j.origin.icao_code, dest = j.destination.icao_code, name = orig + dest;
  const plans = path.join(XP_DIR, "Output", "FMS plans"); fs.mkdirSync(plans, { recursive: true });
  const xpe = j.fms_downloads.xpe?.link;
  if (xpe) fs.writeFileSync(path.join(plans, name + ".fms"), Buffer.from(await (await fetch(j.fms_downloads.directory + xpe)).arrayBuffer()));
  fs.writeFileSync(path.join(plans, name + ".xml"), await (await fetch(`https://www.simbrief.com/api/xml.fetcher.php?userid=${PILOT_ID}`)).text());
  // planned altitude and cumulative distance per fix, for the vertical profile
  let cum = 0;
  // planned fuel on board per fix (kg), for fuel planned vs actual
  const kg = (v) => (v == null || v === "" ? null : j.params.units === "lbs" ? Number(v) * 0.4536 : Number(v));
  const navlog = [].concat(j.navlog?.fix || []);
  const fixes = navlog.map((f) => ({ id: f.ident, lat: Number(f.pos_lat), lon: Number(f.pos_long), alt: Number(f.altitude_feet) || 0, nm: (cum += Number(f.distance) || 0), fuel: kg(f.fuel_plan_onboard) }));
  const procs = () => [...new Set(navlog.filter((f) => f.is_sid_star === "1" && f.via_airway && f.via_airway !== "DCT").map((f) => f.via_airway))];
  route = { name, orig, dest, airac: j.params.airac, route: j.general.route, cruise: j.general.initial_altitude,
    fuel: { ramp: j.fuel.plan_ramp, trip: j.fuel.enroute_burn, landing: j.fuel.plan_landing, reserve: j.fuel.reserve, alternate: j.fuel.alternate_burn, units: j.params.units }, zfw: j.weights.est_zfw, pax: j.weights.pax_count,
    briefing: { origRwy: j.origin.plan_rwy || null, destRwy: j.destination.plan_rwy || null, alternate: j.alternate?.icao_code || null,
      procedures: procs(), enrouteSec: Number(j.times?.est_time_enroute) || null, costIndex: j.general.costindex || null },
    points: [{ id: orig, lat: Number(j.origin.pos_lat), lon: Number(j.origin.pos_long), alt: Number(j.origin.elevation) || 0, nm: 0, fuel: kg(j.fuel.plan_takeoff) },
      ...fixes.filter((x) => x.id !== dest), { id: dest, lat: Number(j.destination.pos_lat), lon: Number(j.destination.pos_long), alt: Number(j.destination.elevation) || 0, nm: cum, fuel: kg(j.fuel.plan_landing) }] };
  log("simbrief", `${name} loaded: FMC RTE, CO ROUTE ${name}`);
  try { fs.mkdirSync(path.dirname(ROUTE_FILE), { recursive: true }); fs.writeFileSync(ROUTE_FILE, JSON.stringify(route)); } catch {}
  return route;
}
async function metar(ids) {
  const clean = String(ids).toUpperCase().split(/[,\s]+/).filter((x) => /^[A-Z0-9]{3,4}$/.test(x)).slice(0, 4).join(",");
  if (!clean) return [];
  const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${clean}&format=json&taf=true`, { signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  return j.map((x) => ({ id: x.icaoId, raw: x.rawOb, taf: x.rawTaf || "", altim: x.altim, wind: `${x.wdir}/${x.wspd}`, decoded: EFB.decodeMetar(x) }));
}

// ---------- Diagnostics ----------
const STARTED = Date.now();
const HELPER_SRC = path.join(__dirname, "..", "aircraft", "xlua", "copilot_cdu", "copilot_cdu.lua");
const HELPER_DST = ZIBO_DIR ? path.join(ZIBO_DIR, "plugins", "xlua", "scripts", "copilot_cdu", "copilot_cdu.lua") : null;
const sha = (f) => { try { return require("node:crypto").createHash("sha1").update(fs.readFileSync(f)).digest("hex"); } catch { return null; } };
// The xlua helper (CDU line lengths, joystick push-to-talk) lives inside the Zibo folder: a Zibo update deletes it
const HELPER_SHA = sha(HELPER_SRC);
function helperStatus() { if (!HELPER_DST) return "nozibo"; const dst = sha(HELPER_DST); return dst == null ? "missing" : dst === HELPER_SHA ? "installed" : "outdated"; }
function installHelper() {
  // only into a real Zibo folder (a mistyped xplane.ziboDir must not create folders)
  if (!fs.existsSync(path.join(ZIBO_DIR, "b738.acf"))) throw new Error(`No b738.acf in ${ZIBO_DIR}: check xplane.ziboDir`);
  if (helperStatus() === "installed") return "installed";
  fs.mkdirSync(path.dirname(HELPER_DST), { recursive: true });
  // a backup per install, to the second, so a second install on the same day keeps the first backup
  if (fs.existsSync(HELPER_DST)) fs.copyFileSync(HELPER_DST, `${HELPER_DST}.bak-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}`);
  fs.copyFileSync(HELPER_SRC, HELPER_DST); return helperStatus();
}
let voiceListenerSeen = 0;
function health() {
  const age = state.lastUpdate ? Date.now() - state.lastUpdate : null, helper = helperStatus();
  // live check (not latched): over UDP a missing dataref reads 0, and the Zibo MCP altitude window is never 0
  const zibo = fresh() && Number(state.mcpAlt) > 0;
  const airports = aptIndex ? Object.keys(aptIndex).length : 0;
  const items = [
    { id: "sim", label: "X-Plane data", ok: fresh(), text: fresh() ? `${sim.kind === "xp12" ? "web API" : "UDP"}, ${compat.describeVersion(state.simVersion)}, ${Math.round(state.framePeriod ? 1 / state.framePeriod : 0)} fps` : age == null ? "no data yet: is X-Plane running?" : `no data for ${Math.round(age / 1000)} s` },
    // over UDP a missing dataref reads 0, so the Zibo counts as loaded while its MCP altitude reads non-zero (to verify at cold and dark)
    { id: "zibo", label: "Zibo loaded", ok: zibo, text: zibo ? `Zibo datarefs answering${ZIBO_DIR ? ` (${path.basename(ZIBO_DIR)})` : ""}` : "no Zibo datarefs (another aircraft, or still loading)" },
    { id: "helper", label: "Copilot xlua helper", ok: helper === "installed", text: { installed: "installed in the Zibo", missing: "missing (a Zibo update removes it): CDU and joystick PTT need it", outdated: "older version in the Zibo", nozibo: "Zibo folder not found: check the X-Plane folder in Settings" }[helper], fix: ["missing", "outdated"].includes(helper) ? "helper" : null },
    // the PC listener exists only on Windows: elsewhere it is shown but does not count against the status
    { id: "voice", label: "PC voice listener", ok: Date.now() - voiceListenerSeen < 5000, optional: process.platform !== "win32",
      text: Date.now() - voiceListenerSeen < 5000 ? "listening" : process.platform === "win32" ? "not running (scripts/windows/start.cmd or voice-ptt.ps1)" : "Windows only; use the push-to-talk button in the app" },
    { id: "airports", label: "Airport maps", ok: airports > 0, text: aptIndex ? (airports ? `${airports} airports indexed` : "no airports found: check the X-Plane folder in Settings") : XP_DIR ? "building the index" : "off: choose the X-Plane folder in Settings" },
    { id: "plan", label: "SimBrief plan", ok: !!route, text: route ? `${route.orig}-${route.dest}` : "none loaded" },
  ];
  return { ok: items.every((x) => x.ok || x.optional), uptimeMin: Math.round((Date.now() - STARTED) / 60000), adapter: sim.kind, items, airac: AIRAC,
    speaking: voice.speaking(), logbook: logbook.list(1)[0]?.id ?? 0 };
}

// ---------- EFB: progress, ETA, T/D, fuel, briefing, AIRAC (lib/efb.cjs) ----------
// only the header of earth_fix.dat (the file is tens of MB)
const AIRAC = (() => { try {
  if (!XP_DIR) return [];
  const fd = fs.openSync(path.join(XP_DIR, "Custom Data", "earth_fix.dat"), "r"), b = Buffer.alloc(600);
  try { return EFB.airacRegions(b.toString("latin1", 0, fs.readSync(fd, b, 0, 600, 0))); } finally { fs.closeSync(fd); }
} catch { return []; } })();
function efbNow() {
  const pos = { lat: state.lat, lon: state.lon }, prog = route ? EFB.progress(route.points, pos) : null;
  const gsKt = (state.gs ?? 0) * 1.944;
  // the FMC values when the Zibo has them (vnav_td_dist is 9999 or 0 without a T/D)
  const fmcTd = state.fmcTd > 0 && state.fmcTd < 9000 ? +Number(state.fmcTd).toFixed(1) : null;
  const fmcDist = state.fmcDist > 0 && state.fmcDist < 20000 ? +Number(state.fmcDist).toFixed(1) : null;
  const remaining = fmcDist ?? prog?.remaining ?? null;
  const destElev = route?.points?.at(-1)?.alt ?? 0;
  const planned = prog ? EFB.plannedFuelAt(route.points, prog.along) : null, actual = state.fuel ?? null;
  return { route: route ? `${route.orig}-${route.dest}` : null, along: prog?.along ?? null, remaining, remainingSource: fmcDist != null ? "FMC" : prog ? "route" : null,
    next: prog?.next ?? null, offTrack: prog?.offTrack ?? null, eta: EFB.eta(remaining, gsKt),
    tod: fmcTd ?? (co.phase === "climb" || co.phase === "cruise" ? EFB.todEstimate(remaining, state.alt, destElev) : null), todSource: fmcTd != null ? "FMC" : "3:1 estimate",
    fuel: { actual: actual == null ? null : Math.round(actual), planned: planned == null ? null : Math.round(planned), diff: actual != null && planned != null ? Math.round(actual - planned) : null,
      landingPlanned: route?.points?.at(-1)?.fuel != null ? Math.round(route.points.at(-1).fuel) : null }, airac: AIRAC };
}
// Departure and arrival briefing: airport data from the installed scenery, runway, wind components, transition
async function briefing() {
  if (!route) return null;
  const wx = await metar(`${route.orig},${route.dest}`).catch(() => []);
  const side = (icao, rwyId) => {
    const a = aptIndex ? AP.readAirport(aptIndex, icao) : null, w = wx.find((x) => x.id === icao)?.decoded || null;
    const rwys = (a?.runways || []).map(EFB.runwayInfo);
    const pick = rwys.find((r) => r.ids.includes(rwyId));
    const end = pick ? pick.ids.indexOf(rwyId) : -1;
    return { icao, name: a?.name ?? null, elev: a?.elev ?? null, transAlt: a?.transAlt ?? null, transLevel: a?.transLevel ?? null, runway: rwyId,
      runwayInfo: pick ? { hdg: pick.hdg[end], lengthM: pick.lengthM, widthM: pick.widthM } : null,
      wind: pick && w ? EFB.windComponents(pick.hdg[end], w.wind.dir, w.wind.kt, w.wind.gust) : null, metar: w, runways: rwys };
  };
  return { departure: side(route.orig, route.briefing?.origRwy), arrival: side(route.dest, route.briefing?.destRwy), alternate: route.briefing?.alternate,
    procedures: route.briefing?.procedures || [], enrouteMin: route.briefing?.enrouteSec ? Math.round(route.briefing.enrouteSec / 60) : null, cruise: route.cruise,
    fuel: route.fuel, costIndex: route.briefing?.costIndex };
}

// ---------- Update from the app (Settings): newest commit of the repository in package.json ----------
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const REPO = UPDATE.repoOf(PKG.repository);
const STAMP = path.join(ROOT, "runtime", "version.json");
const GH_HEADERS = { "user-agent": "zibo-copilot", accept: "application/vnd.github+json" };
let updating = false;
async function updateCheck() {
  const current = UPDATE.readStamp(STAMP);
  if (fs.existsSync(path.join(ROOT, ".git"))) return { ok: false, current, text: "This copy is a git clone: update it with git pull" };
  if (!REPO) return { ok: false, current, text: "No GitHub repository in package.json" };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.name}/commits/main`, { headers: GH_HEADERS, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return { ok: false, current, text: `GitHub answered ${r.status}: try again later` };
    const j = await r.json();
    const latest = { sha: j.sha, date: j.commit?.committer?.date || j.commit?.author?.date || "", title: String(j.commit?.message || "").split("\n")[0] };
    return { ok: true, current, latest, available: current?.sha !== latest.sha };
  } catch (e) { return { ok: false, current, text: `No answer from GitHub (${e.message})` }; }
}
async function updateApply(res, b) {
  const sha = String(b.sha || "");
  if (!/^[0-9a-f]{40}$/.test(sha)) return json(res, 400, { ok: false, text: "Check for updates first" });
  if (fs.existsSync(path.join(ROOT, ".git"))) return json(res, 409, { ok: false, text: "This copy is a git clone: update it with git pull" });
  if (!REPO) return json(res, 409, { ok: false, text: "No GitHub repository in package.json" });
  if (updating) return json(res, 409, { ok: false, text: "An update is already running" });
  updating = true;
  try {
    const r = await fetch(`https://codeload.github.com/${REPO.owner}/${REPO.name}/tar.gz/${sha}`, { headers: { "user-agent": "zibo-copilot" }, signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`download failed (${r.status})`);
    const files = UPDATE.plan(UPDATE.parseTar(UPDATE.gunzip(Buffer.from(await r.arrayBuffer()))));
    const n = UPDATE.apply(ROOT, files);
    UPDATE.writeStamp(STAMP, { sha, date: String(b.date || ""), installed: new Date().toISOString() });
    log("info", `Copilot updated (${n} files)`);
    if (!SUPERVISED) return json(res, 200, { ok: true, restart: false, text: "Updated. Close the copilot window and start it again." });
    json(res, 200, { ok: true, restart: true, text: "Updated. The copilot is restarting..." });
    setTimeout(() => process.exit(0), 500);
  } catch (e) { json(res, 500, { ok: false, text: `Update failed: ${e.message}. Your settings and flights were not touched.` }); }
  finally { updating = false; }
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
        phase: co.phase, phaseLabel: PHASE_LABEL[co.phase], suggest: PHASE_SUGGEST[co.phase], ovh: OVH.view(state, { landingOn }), taxi: taxiRoute,
        autobrakeTxt: AUTOBRAKE[Math.round(state.autobrake ?? 1)], xpdrTxt: XPDR[Math.round(state.xpdrPos ?? 1)], cdu: cduText(), events: events.slice(-10), simVersionTxt: compat.describeVersion(state.simVersion), voiceBackend: voice.backend })}\n\n`), 250);
      req.on("close", () => clearInterval(iv)); return;
    }
    if (url.pathname === "/api/cmd" && req.method === "POST") { const b = await body(req); return json(res, 200, await handleCommand(b.text, b.confidence == null || !Number.isFinite(Number(b.confidence)) ? undefined : Number(b.confidence))); }
    if (url.pathname === "/api/health") return json(res, 200, health());
    // Zibo textures for the app's CDU and overhead look, read from the local X-Plane install at runtime (never copied
    // into the repository: they belong to the Zibo/Laminar). Only these files are served.
    const tm = url.pathname.match(/^\/api\/zibo\/texture\/([a-z0-9]+)$/);
    if (tm && Object.hasOwn(ZIBO_TEX, tm[1])) {
      const src = ZIBO_DIR ? path.join(ZIBO_DIR, "objects", ZIBO_TEX[tm[1]]) : null;
      if (!src || !fs.existsSync(src)) return json(res, 404, { ok: false, text: "Zibo texture not found" });
      let f = src;
      try { if (src.endsWith(".dds")) f = await DDS.ddsAsPngAsync(src, path.join(CFG.cacheDir, `zibo-${tm[1]}.png`)); } catch (e) { return json(res, 500, { ok: false, text: e.message }); }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=86400" }); return fs.createReadStream(f).pipe(res);
    }
    if (url.pathname === "/api/helper/install" && req.method === "POST") {
      if (!acesso.isLoopback(req.socket.remoteAddress)) return json(res, 403, { ok: false, text: "Only from this PC" });
      if (!ZIBO_DIR) return json(res, 404, { ok: false, text: "Zibo folder not found: check the X-Plane folder in Settings (Status panel)" });
      try { const st = installHelper(); return json(res, 200, { ok: st === "installed", text: st === "installed" ? "Helper installed. Reload the aircraft in X-Plane to load it." : st }); } catch (e) { return json(res, 500, { ok: false, text: e.message }); }
    }
    // Settings (SimBrief Pilot ID, X-Plane folder, phone access), only from this PC: they are saved in config.json
    if (url.pathname === "/api/settings") {
      if (!acesso.isLoopback(req.socket.remoteAddress)) return json(res, 403, { ok: false, text: "Settings only from the PC running the copilot" });
      if (req.method === "GET") return json(res, 200, { ...SETTINGS.current(CFG, SETTINGS.readUser(CONFIG_FILE)), detected: XP_DIR, found: findXPlaneDirs(),
        firstRun: !fs.existsSync(CONFIG_FILE), supervised: SUPERVISED });
      if (req.method === "POST") {
        const v = SETTINGS.validate(await body(req), (d) => looksLikeXPlane(d));
        if (!v.ok) return json(res, 400, v);
        SETTINGS.save(CONFIG_FILE, v.value);
        log("info", "Settings saved in config.json");
        if (!SUPERVISED) return json(res, 200, { ok: true, restart: false, text: "Saved. Close the copilot window and start it again to apply." });
        json(res, 200, { ok: true, restart: true, text: "Saved. The copilot is restarting..." });
        setTimeout(() => process.exit(0), 500); return;
      }
    }
    // Update from the app, only from this PC and only when the pilot asks (lib/update.cjs)
    if (url.pathname === "/api/update/check" || url.pathname === "/api/update/apply") {
      if (!acesso.isLoopback(req.socket.remoteAddress)) return json(res, 403, { ok: false, text: "Updates only from the PC running the copilot" });
      if (url.pathname === "/api/update/check") return json(res, 200, await updateCheck());
      if (req.method === "POST") return updateApply(res, await body(req));
    }
    // for the PC voice listener: is the copilot talking (ignore what the microphone hears) and is the joystick PTT held
    if (url.pathname === "/api/voice-state") voiceListenerSeen = Date.now();
    if (url.pathname === "/api/voice-state") return json(res, 200, { speaking: voice.speaking(), ptt: state.ptt >= 1, recent: voice.recent().map((x) => x.toLowerCase().replace(/[!?.,]/g, "").replace(/\s+/g, " ").trim()) });
    if (url.pathname === "/api/overhead/layout") return json(res, 200, OVH.layout());
    if (url.pathname === "/api/efb") return json(res, 200, efbNow());
    if (url.pathname === "/api/briefing") return json(res, route ? 200 : 404, (await briefing()) || { ok: false, text: "Load a SimBrief plan first" });
    if (url.pathname === "/api/airport/near") return aptIndex ? json(res, 200, AP.nearest(aptIndex, Number(url.searchParams.get("lat")), Number(url.searchParams.get("lon")), 5)) : json(res, 503, { ok: false, text: "Airport index not ready" });
    const am = url.pathname.match(/^\/api\/airport\/([A-Za-z0-9]{3,7})$/);
    if (am) { if (!aptIndex) return json(res, 503, { ok: false, text: "Airport index not ready" }); const a = AP.readAirport(aptIndex, am[1]); return a ? json(res, 200, a) : json(res, 404, { ok: false }); }
    if ((url.pathname === "/api/cdu" || url.pathname === "/api/mcp" || url.pathname === "/api/overhead") && req.method === "POST" && !fresh()) return json(res, 503, { ok: false, text: "No data from the simulator" });
    if (url.pathname === "/api/cdu" && req.method === "POST") { const b = await body(req); if (b.type) await cduType(String(b.type).toUpperCase()); else cduKey(b.key); return json(res, 200, { ok: true }); }
    if (url.pathname === "/api/overhead" && req.method === "POST") {
      // like voice commands: refused at once during a checklist or flow, never queued to move a switch minutes later
      if (ck.long) return json(res, 409, { ok: false, text: `Unable, ${ck.long} in progress`, busy: true });
      const b = await body(req); const r = await queue.run(() => setSwitch(String(b.id), Number(b.to)), 10000);
      if (r.text) log("info", `Overhead: ${r.text}`); return json(res, r.ok ? 200 : 409, r);
    }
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
    if (url.pathname === "/api/logbook/totals") return json(res, 200, totals(logbook.all()));
    if (url.pathname === "/api/logbook.csv") { res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="zibo-copilot-logbook.csv"' }); return res.end("\ufeff" + csv(logbook.all())); }
    if (url.pathname === "/api/flights") return json(res, 200, logbook.list(Number(url.searchParams.get("limit")) || 50));
    const fm = url.pathname.match(/^\/api\/flights\/(\d+)$/);
    if (fm) { const rep = logbook.report(Number(fm[1])); return rep ? json(res, 200, rep) : json(res, 404, { ok: false }); }
    if (url.pathname === "/api/lists") return json(res, 200, { checklists: Object.keys(CHECKLISTS), flows: Object.keys(FLOWS) });
    const f = path.join(PUB, url.pathname === "/" ? "index.html" : path.normalize(url.pathname).replace(/^([\\/])+/, ""));
    if (!f.startsWith(PUB) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  } catch (e) { json(res, 500, { ok: false, text: e.message }); }
}).listen(PORT, CFG.bindAddress, () => {
  console.log(`Zibo Copilot on http://localhost:${PORT}  (listening on ${CFG.bindAddress})`);
  console.log(`X-Plane ${sim.kind === "xp11" ? `UDP ${XP.host}:${XP.port}` : `web API ${XP.host}:${CFG.xplane.webApiPort}`} | X-Plane folder: ${XP_DIR || "not found (choose it in the app: Status, Settings)"} | voice: ${voice.backend}`);
  if (CFG.bindAddress !== "127.0.0.1") console.log(`Phone (same Wi-Fi, open once to pair): ${lanUrls().join("  ") || "no network"}`);
});
