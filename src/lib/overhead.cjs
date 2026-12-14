// 737NG overhead panel on the real Zibo datarefs. One table drives the server (what can be moved, how, and how it is
// confirmed) and the app (what is drawn). Commands and position datarefs come from b738_cockpit.obj
// (tools/manipuladores-zibo.cjs), position ranges from its animations (faixa-dataref-zibo.cjs), lamps from the
// annunciator datarefs the cockpit objects use. The meaning of each position follows the order of the real switch.
//
// kinds: toggle  = one command flips 0/1            { cmd }
//        dref    = the cockpit writes the dataref     (fuel pumps)
//        updn    = two commands, direction found on the first step (harmless passing positions) { up, dn }
//        knob    = two commands, first one positive (ATTR_manip_command_knob order) { pos, neg }
//        moment  = spring switch: one command, confirmed by a lamp going out { cmd, lamp }
//        phrase  = handled by the voice command of the same name (lights and signs) { on, off }
// Positions not allowed from the app are left out of `allow` (engine start GRD, IRS ATT); `ground` = only on ground.
const R = "laminar/B738/";
const REFS = {
  battery: R + "electric/battery_pos", stbyPwr: R + "electric/standby_bat_pos", crossTie: "sim/cockpit2/electrical/cross_tie",
  engHyd1: R + "toggle_switch/hydro_pumps1_pos", engHyd2: R + "toggle_switch/hydro_pumps2_pos",
  apuBleed: R + "toggle_switch/bleed_air_apu_pos", recircL: R + "air/l_recirc_fan_pos", recircR: R + "air/r_recirc_fan_pos",
  trimAir: R + "air/trim_air_pos", crossFeed: R + "knobs/cross_feed", fltAlt: "sim/cockpit2/pressurization/actuators/max_allowable_altitude_ft",
  apuSwitch: R + "spring_toggle_switch/APU_start_pos",
};
const A = R + "annunciator/";
const LAMPS = {
  transBusOff1: ["TRANSFER BUS OFF 1", "amber"], transBusOff2: ["TRANSFER BUS OFF 2", "amber"], sourceOff1: ["SOURCE OFF 1", "amber"], sourceOff2: ["SOURCE OFF 2", "amber"],
  genOffBus1: ["GEN OFF BUS 1", "blue"], genOffBus2: ["GEN OFF BUS 2", "blue"], apuGenOffBus: ["APU GEN OFF BUS", "blue"], grdPwrAvail: ["GRD POWER AVAILABLE", "blue"],
  stbyPwrOff: ["STANDBY PWR OFF", "amber"], drive1: ["DRIVE 1", "amber"], drive2: ["DRIVE 2", "amber"], batDischarge: ["BAT DISCHARGE", "amber"], elec: ["ELEC", "amber"],
  apuFault: ["APU FAULT", "amber"], apuLowOil: ["APU LOW OIL PRESSURE", "amber"],
  lowFuelL1: ["L FWD LOW PRESSURE", "amber"], lowFuelL2: ["L AFT LOW PRESSURE", "amber"], lowFuelC1: ["CTR L LOW PRESSURE", "amber"],
  lowFuelC2: ["CTR R LOW PRESSURE", "amber"], lowFuelR1: ["R FWD LOW PRESSURE", "amber"], lowFuelR2: ["R AFT LOW PRESSURE", "amber"], crossfeedLamp: ["VALVE OPEN", "blue"],
  hydPressA: ["HYD A ENG LOW PRESSURE", "amber"], hydPressB: ["HYD B ENG LOW PRESSURE", "amber"], hydElPressA: ["HYD A ELEC LOW PRESSURE", "amber"], hydElPressB: ["HYD B ELEC LOW PRESSURE", "amber"],
  packLampL: ["PACK L", "amber"], packLampR: ["PACK R", "amber"], bleedTrip1: ["BLEED TRIP OFF 1", "amber"], bleedTrip2: ["BLEED TRIP OFF 2", "amber"], dualBleed: ["DUAL BLEED", "amber"],
  wingBodyOvhtL: ["WING-BODY OVERHEAT L", "amber"], wingBodyOvhtR: ["WING-BODY OVERHEAT R", "amber"],
  winOnLS: ["L SIDE ON", "green"], winOnLF: ["L FWD ON", "green"], winOnRF: ["R FWD ON", "green"], winOnRS: ["R SIDE ON", "green"],
  pitotOffC: ["CAPT PITOT", "amber"], pitotOffF: ["F/O PITOT", "amber"],
  wingIceL: ["L VALVE OPEN", "blue"], wingIceR: ["R VALVE OPEN", "blue"], cowlIceOn1: ["COWL VALVE OPEN 1", "blue"], cowlIceOn2: ["COWL VALVE OPEN 2", "blue"],
  cowlIce1: ["COWL ANTI-ICE 1", "amber"], cowlIce2: ["COWL ANTI-ICE 2", "amber"],
};
const LAMP_REFS = {
  transBusOff1: "trans_bus_off1", transBusOff2: "trans_bus_off2", sourceOff1: "source_off1", sourceOff2: "source_off2", genOffBus1: "gen_off_bus1", genOffBus2: "gen_off_bus2",
  apuGenOffBus: "apu_gen_off_bus", grdPwrAvail: "ground_power_avail", stbyPwrOff: "standby_pwr_off", drive1: "drive1", drive2: "drive2", batDischarge: "bat_discharge", elec: "elec",
  apuFault: "apu_fault", apuLowOil: "apu_low_oil", lowFuelL1: "low_fuel_press_l1", lowFuelL2: "low_fuel_press_l2", lowFuelC1: "low_fuel_press_c1", lowFuelC2: "low_fuel_press_c2",
  lowFuelR1: "low_fuel_press_r1", lowFuelR2: "low_fuel_press_r2", crossfeedLamp: "crossfeed", hydPressA: "hyd_press_a", hydPressB: "hyd_press_b", hydElPressA: "hyd_el_press_a",
  hydElPressB: "hyd_el_press_b", packLampL: "pack_left", packLampR: "pack_right", bleedTrip1: "bleed_trip_1", bleedTrip2: "bleed_trip_2", dualBleed: "dual_bleed",
  wingBodyOvhtL: "wing_body_ovht_left", wingBodyOvhtR: "wing_body_ovht_right", winOnLS: "window_heat_l_side", winOnLF: "window_heat_l_fwd", winOnRF: "window_heat_r_fwd",
  winOnRS: "window_heat_r_side", pitotOffC: "capt_pitot_off", pitotOffF: "fo_pitot_off", wingIceL: "wing_ice_on_L", wingIceR: "wing_ice_on_R", cowlIceOn1: "cowl_ice_on_0",
  cowlIceOn2: "cowl_ice_on_1", cowlIce1: "cowl_ice_0", cowlIce2: "cowl_ice_1",
};
for (const [k, v] of Object.entries(LAMP_REFS)) REFS["lamp_" + k] = A + v;

const OFFON = ["OFF", "ON"], T = R + "toggle_switch/";
// key: state key the server reads (server REFS or the REFS above)
const SWITCHES = {
  // electrical
  battery: { panel: "Electrical", label: "BATTERY", key: "battery", pos: OFFON, kind: "readonly" },
  // animation range -1, 0, 1: BAT, OFF, AUTO as on the real switch
  stbyPwr: { panel: "Electrical", label: "STANDBY POWER", key: "stbyPwr", pos: ["BAT", "OFF", "AUTO"], values: [-1, 0, 1], kind: "readonly" },
  grdPwr: { panel: "Electrical", label: "GRD PWR", kind: "moment", cmd: T + "gpu_dn", lamp: null, action: "ON", ground: [0], needLamps: ["grdPwrAvail"], note: "Spring switch: connects ground power" },
  gen1: { panel: "Electrical", label: "GEN 1", kind: "moment", cmd: T + "gen1_dn", lamp: "genOffBus1", action: "ON" },
  apuGen1: { panel: "Electrical", label: "APU GEN 1", kind: "moment", cmd: T + "apu_gen1_dn", lamp: null, action: "ON", note: "Spring switch: puts the APU on bus 1 (also to take over from an engine generator before shutdown)" },
  apuGen2: { panel: "Electrical", label: "APU GEN 2", kind: "moment", cmd: T + "apu_gen2_dn", lamp: null, action: "ON", note: "Spring switch: puts the APU on bus 2 (also to take over from an engine generator before shutdown)" },
  gen2: { panel: "Electrical", label: "GEN 2", kind: "moment", cmd: T + "gen2_dn", lamp: "genOffBus2", action: "ON" },
  // APU
  apu: { panel: "APU", label: "APU", key: "apuSwitch", pos: ["OFF", "ON", "START"], kind: "phrase", allow: [0, 2], phrases: { 0: "apu off", 2: "start apu" } },
  // fuel
  fuelL1: { panel: "Fuel", label: "L FWD", key: "fuelL1", pos: OFFON, kind: "dref" }, fuelL2: { panel: "Fuel", label: "L AFT", key: "fuelL2", pos: OFFON, kind: "dref" },
  fuelC1: { panel: "Fuel", label: "CTR L", key: "fuelC1", pos: OFFON, kind: "dref" }, fuelC2: { panel: "Fuel", label: "CTR R", key: "fuelC2", pos: OFFON, kind: "dref" },
  fuelR1: { panel: "Fuel", label: "R FWD", key: "fuelR1", pos: OFFON, kind: "dref" }, fuelR2: { panel: "Fuel", label: "R AFT", key: "fuelR2", pos: OFFON, kind: "dref" },
  crossFeed: { panel: "Fuel", label: "CROSSFEED", key: "crossFeed", pos: ["CLOSED", "OPEN"], kind: "knob", pos1: T + "crossfeed_valve_on", neg: T + "crossfeed_valve_off" },
  // hydraulics (system A: ENG 1 and ELEC 2; system B: ENG 2 and ELEC 1)
  engHyd1: { panel: "Hydraulics", label: "ENG 1", key: "engHyd1", pos: OFFON, kind: "toggle", cmd: T + "hydro_pumps1" },
  elecHyd2: { panel: "Hydraulics", label: "ELEC 2", key: "elecHyd2", pos: OFFON, kind: "toggle", cmd: T + "electric_hydro_pumps2" },
  elecHyd1: { panel: "Hydraulics", label: "ELEC 1", key: "elecHyd1", pos: OFFON, kind: "toggle", cmd: T + "electric_hydro_pumps1" },
  engHyd2: { panel: "Hydraulics", label: "ENG 2", key: "engHyd2", pos: OFFON, kind: "toggle", cmd: T + "hydro_pumps2" },
  // air conditioning and bleed
  recircL: { panel: "Air and bleed", label: "L RECIRC FAN", key: "recircL", pos: OFFON, kind: "toggle", cmd: T + "l_recirc_fan" },
  recircR: { panel: "Air and bleed", label: "R RECIRC FAN", key: "recircR", pos: OFFON, kind: "toggle", cmd: T + "r_recirc_fan" },
  trimAir: { panel: "Air and bleed", label: "TRIM AIR", key: "trimAir", pos: OFFON, kind: "toggle", cmd: T + "trim_air" },
  packL: { panel: "Air and bleed", label: "L PACK", key: "packL", pos: ["OFF", "AUTO", "HIGH"], kind: "updn", up: T + "l_pack_up", dn: T + "l_pack_dn" },
  isoValve: { panel: "Air and bleed", label: "ISOLATION VALVE", key: "isoValve", pos: ["CLOSE", "AUTO", "OPEN"], kind: "updn", up: T + "iso_valve_up", dn: T + "iso_valve_dn" },
  packR: { panel: "Air and bleed", label: "R PACK", key: "packR", pos: ["OFF", "AUTO", "HIGH"], kind: "updn", up: T + "r_pack_up", dn: T + "r_pack_dn" },
  bleed1: { panel: "Air and bleed", label: "BLEED 1", key: "bleed1", pos: OFFON, kind: "toggle", cmd: T + "bleed_air_1" },
  apuBleed: { panel: "Air and bleed", label: "APU BLEED", key: "apuBleed", pos: OFFON, kind: "toggle", cmd: T + "bleed_air_apu" },
  bleed2: { panel: "Air and bleed", label: "BLEED 2", key: "bleed2", pos: OFFON, kind: "toggle", cmd: T + "bleed_air_2" },
  // anti-ice
  winLS: { panel: "Anti-ice", label: "WINDOW L SIDE", key: "winLS", pos: OFFON, kind: "toggle", cmd: T + "window_heat_l_side" },
  winLF: { panel: "Anti-ice", label: "WINDOW L FWD", key: "winLF", pos: OFFON, kind: "toggle", cmd: T + "window_heat_l_fwd" },
  winRF: { panel: "Anti-ice", label: "WINDOW R FWD", key: "winRF", pos: OFFON, kind: "toggle", cmd: T + "window_heat_r_fwd" },
  winRS: { panel: "Anti-ice", label: "WINDOW R SIDE", key: "winRS", pos: OFFON, kind: "toggle", cmd: T + "window_heat_r_side" },
  probeA: { panel: "Anti-ice", label: "PROBE HEAT A", key: "probeA", pos: OFFON, kind: "toggle", cmd: T + "capt_probes_pos" },
  probeB: { panel: "Anti-ice", label: "PROBE HEAT B", key: "probeB", pos: OFFON, kind: "toggle", cmd: T + "fo_probes_pos" },
  wingHeat: { panel: "Anti-ice", label: "WING ANTI-ICE", key: "wingHeat", pos: OFFON, kind: "toggle", cmd: T + "wing_heat" },
  eng1Heat: { panel: "Anti-ice", label: "ENG 1 ANTI-ICE", key: "eng1Heat", pos: OFFON, kind: "toggle", cmd: T + "eng1_heat" },
  eng2Heat: { panel: "Anti-ice", label: "ENG 2 ANTI-ICE", key: "eng2Heat", pos: OFFON, kind: "toggle", cmd: T + "eng2_heat" },
  // engine start and IRS
  starter1: { panel: "Engine start and IRS", label: "ENG 1 START", key: "starter1", pos: ["GRD", "OFF", "CONT", "FLT"], allow: [1, 2, 3], kind: "knob", pos1: R + "knob/eng1_start_right", neg: R + "knob/eng1_start_left" },
  starter2: { panel: "Engine start and IRS", label: "ENG 2 START", key: "starter2", pos: ["GRD", "OFF", "CONT", "FLT"], allow: [1, 2, 3], kind: "knob", pos1: R + "knob/eng2_start_right", neg: R + "knob/eng2_start_left" },
  irsL: { panel: "Engine start and IRS", label: "IRS L", key: "irsL", pos: ["OFF", "ALIGN", "NAV", "ATT"], allow: [0, 1, 2], ground: [0], kind: "knob", pos1: T + "irs_L_right", neg: T + "irs_L_left" },
  irsR: { panel: "Engine start and IRS", label: "IRS R", key: "irsR", pos: ["OFF", "ALIGN", "NAV", "ATT"], allow: [0, 1, 2], ground: [0], kind: "knob", pos1: T + "irs_R_right", neg: T + "irs_R_left" },
  // lights and signs (voice commands already confirm them)
  landing: { panel: "Lights and signs", label: "LANDING", kind: "phrase", pos: OFFON, read: "landingOn", phrases: { 0: "landing lights off", 1: "landing lights on" } },
  rwyTurnoff: { panel: "Lights and signs", label: "RWY TURNOFF", key: "rwyL", pos: OFFON, kind: "phrase", phrases: { 0: "runway turnoff lights off", 1: "runway turnoff lights on" } },
  taxi: { panel: "Lights and signs", label: "TAXI", key: "taxiPos", pos: ["OFF", "", "ON"], allow: [0, 2], kind: "phrase", phrases: { 0: "taxi light off", 2: "taxi light on" } },
  logo: { panel: "Lights and signs", label: "LOGO", key: "logo", pos: OFFON, kind: "phrase", phrases: { 0: "logo light off", 1: "logo light on" } },
  position: { panel: "Lights and signs", label: "POSITION", key: "posLight", pos: ["STEADY", "OFF", "STROBE & STEADY"], values: [-1, 0, 1], kind: "phrase", phrases: { "-1": "position lights steady", 0: "position lights off", 1: "strobes on" } },
  beacon: { panel: "Lights and signs", label: "ANTI COLLISION", key: "beacon", pos: OFFON, kind: "phrase", phrases: { 0: "beacon off", 1: "beacon on" } },
  wing: { panel: "Lights and signs", label: "WING", key: "wing", pos: OFFON, kind: "phrase", phrases: { 0: "wing lights off", 1: "wing lights on" } },
  seatbelt: { panel: "Lights and signs", label: "FASTEN BELTS", key: "seatbelt", pos: ["OFF", "AUTO", "ON"], kind: "phrase", phrases: { 0: "seatbelts off", 1: "seatbelts auto", 2: "seatbelts on" } },
};
const PANEL_LAMPS = {
  Electrical: ["transBusOff1", "sourceOff1", "genOffBus1", "apuGenOffBus", "grdPwrAvail", "genOffBus2", "sourceOff2", "transBusOff2", "drive1", "drive2", "stbyPwrOff", "batDischarge", "elec"],
  APU: ["apuFault", "apuLowOil"], Fuel: ["lowFuelL1", "lowFuelL2", "lowFuelC1", "lowFuelC2", "lowFuelR1", "lowFuelR2", "crossfeedLamp"],
  Hydraulics: ["hydPressA", "hydElPressA", "hydElPressB", "hydPressB"], "Air and bleed": ["packLampL", "packLampR", "bleedTrip1", "bleedTrip2", "dualBleed", "wingBodyOvhtL", "wingBodyOvhtR"],
  "Anti-ice": ["winOnLS", "winOnLF", "winOnRF", "winOnRS", "pitotOffC", "pitotOffF", "wingIceL", "wingIceR", "cowlIceOn1", "cowlIceOn2", "cowlIce1", "cowlIce2"],
};

// Position index of a switch from the sim state (null without data)
function position(sw, s, helpers = {}) {
  if (sw.read) return helpers[sw.read] ? (helpers[sw.read]() ? 1 : 0) : null;
  if (!sw.key || s[sw.key] === undefined) return null;
  const v = Math.round(Number(s[sw.key]));
  if (sw.values) { const i = sw.values.indexOf(v); return i < 0 ? null : i; }
  return v;
}
// What the app draws: switch positions and lit lamps
function view(s, helpers) {
  const switches = {}, lamps = {};
  for (const [id, sw] of Object.entries(SWITCHES)) switches[id] = position(sw, s, helpers);
  for (const id of Object.keys(LAMPS)) lamps[id] = Number(s["lamp_" + id]) > 0.5 ? 1 : 0;
  return { switches, lamps, fltAlt: s.fltAlt == null ? null : Math.round(s.fltAlt), landAlt: s.landAlt == null ? null : Math.round(s.landAlt) };
}
// Layout for the app (no commands sent to the browser)
function layout() {
  const panels = {};
  for (const [id, sw] of Object.entries(SWITCHES)) (panels[sw.panel] ??= { switches: [], lamps: [] }).switches.push({ id, label: sw.label, pos: sw.pos || [sw.action], allow: sw.allow ?? (sw.pos ? sw.pos.map((_, i) => i) : [0]), kind: sw.kind, note: sw.note });
  for (const [p, ids] of Object.entries(PANEL_LAMPS)) (panels[p] ??= { switches: [], lamps: [] }).lamps = ids.map((id) => ({ id, label: LAMPS[id][0], color: LAMPS[id][1] }));
  return panels;
}
// Can the app ask for this position now? Returns null when allowed, or the reason
function refuse(id, target, s) {
  const sw = SWITCHES[id]; if (!sw) return "Unknown switch";
  if (sw.kind === "readonly") return `${sw.label} is not moved from the app`;
  if (!Number.isInteger(target)) return "Invalid position";
  const allow = sw.allow ?? (sw.pos ? sw.pos.map((_, i) => i) : [0]);
  if (!allow.includes(target)) return `${sw.label} ${sw.pos?.[target] ?? target} is not allowed from the app`;
  if (sw.ground?.includes(target) && !(s.onGround >= 1)) return `${sw.label} ${sw.pos?.[target] ?? sw.action} only on the ground`;
  // spring switches with a precondition lamp (GRD PWR needs GRD POWER AVAILABLE)
  for (const l of sw.needLamps ?? []) if (!(s["lamp_" + l] > 0.5)) return `${sw.label} not needed: ${LAMPS[l][0]} is not lit`;
  return null;
}

module.exports = { SWITCHES, LAMPS, REFS, PANEL_LAMPS, view, layout, refuse, position };
