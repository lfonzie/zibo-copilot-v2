// 737NG normal checklists (challenge / response, Boeing style) on the real Zibo switches.
// buildChecklists(z) gets helpers that read the sim and returns { name: [item] }.
// Each item: { item, check: () => ({ ok, text }) } verified by the copilot, or { item, manual: "Response" } that needs
// the pilot's answer ("checked", "set", ...). Switch values come from the Zibo cockpit animations (see
// tools/faixa-dataref-zibo.cjs): packs 0 OFF 1 AUTO 2 HIGH, isolation valve 0 CLOSE 1 AUTO 2 OPEN, engine start
// switches 0 GRD 1 OFF 2 CONT 3 FLT, IRS 0 OFF 1 ALIGN 2 NAV 3 ATT, start levers (mixture) 0 CUTOFF 1 IDLE.
const yes = (ok, good, bad) => ({ ok: !!ok, text: ok ? good : bad });
const PACK = ["Off", "Auto", "High"], ISO = ["Close", "Auto", "Open"], START = ["Ground", "Off", "Continuous", "Flight"];

function buildChecklists(z) {
  const s = z.state, r = (k) => Math.round(Number(s[k]) || 0), on = (k) => Number(s[k]) >= 0.5;
  const both = (a, b) => on(a) && on(b);
  const fuelPumps = ["fuelL1", "fuelL2", "fuelR1", "fuelR2", "fuelC1", "fuelC2"];
  const windows = ["winLF", "winLS", "winRF", "winRS"];
  const trimZero = () => Math.abs(s.rudderTrim ?? 0) < 0.02 && Math.abs(s.aileronTrim ?? 0) < 0.02;
  return {
    "before start": [
      { item: "Flight deck door", manual: "Closed and locked" },
      { item: "Fuel", check: () => ({ ok: true, text: `${Math.round(s.fuel ?? 0)} kilograms` }) },
      { item: "Passenger signs", check: () => yes(s.seatbelt >= 1 && s.noSmoking >= 1, `${z.SEAT[r("seatbelt")]}`, s.seatbelt >= 1 ? "No smoking off" : "Seatbelts off") },
      { item: "Windows", manual: "Locked" },
      { item: "MCP", check: () => ({ ok: true, text: `V2 ${Math.round(s.mcpSpd ?? 0)}, heading ${String(r("mcpHdg")).padStart(3, "0")}, altitude ${r("mcpAlt")}` }) },
      { item: "Takeoff speeds", check: () => yes(s.v1 > 0 && s.vr > 0, `V1 ${r("v1")}, VR ${r("vr")}, V2 ${r("v2")}`, "Not set in the FMC") },
      { item: "CDU preflight", manual: "Completed" },
      { item: "Rudder and aileron trim", check: () => yes(trimZero(), "Free and zero", "Not zero") },
      { item: "Taxi and takeoff briefing", manual: "Completed" },
      { item: "Anti collision light", check: () => yes(s.beacon >= 1, "On", "Off") },
    ],
    "before taxi": [
      { item: "Generators", check: () => yes(!on("genOffBus1") && !on("genOffBus2"), "On", on("genOffBus1") && on("genOffBus2") ? "Both off bus" : on("genOffBus1") ? "Generator 1 off bus" : "Generator 2 off bus") },
      { item: "Probe heat", check: () => yes(both("probeA", "probeB"), "On", "Off") },
      { item: "Anti-ice", check: () => ({ ok: true, text: on("wingHeat") || on("eng1Heat") || on("eng2Heat") ? `${on("eng1Heat") || on("eng2Heat") ? "Engine on" : "Engine off"}, wing ${on("wingHeat") ? "on" : "off"}` : "Off, as required" }) },
      { item: "Isolation valve", check: () => yes(r("isoValve") === 1, "Auto", ISO[r("isoValve")] ?? "Check") },
      { item: "Engine start switches", check: () => yes(r("starter1") === 2 && r("starter2") === 2, "Continuous", `${START[r("starter1")] ?? "?"}, ${START[r("starter2")] ?? "?"}`) },
      { item: "Recall", manual: "Checked" },
      { item: "Autobrake", check: () => yes(r("autobrake") === 0, "RTO", z.AUTOBRAKE[r("autobrake")] ?? "Check") },
      { item: "Engine start levers", check: () => yes(both("mixture1", "mixture2"), "Idle detent", "Cutoff") },
      { item: "Flight controls", manual: "Checked" },
      { item: "Ground equipment", manual: "Clear" },
    ],
    "before takeoff": [
      { item: "Flaps", check: () => { const f = z.flapsAt(); return yes(f > 0 && f <= 25 && f === z.flapsLever(), `${f}, green light`, f === null || f !== z.flapsLever() ? z.flapsText() : f === 0 ? "Up, not set for takeoff" : `${f}, check`); } },
      { item: "Stabilizer trim", check: () => ({ ok: true, text: s.trimCalc > 0 ? `FMC ${Number(s.trimCalc).toFixed(1)} units, check set` : "Check set" }) },
      { item: "Transponder", check: () => yes(r("xpdrPos") === 5, "TA RA", z.XPDR[r("xpdrPos")] ?? "Check") },
      { item: "Landing lights", check: () => yes(z.landingOn(), "On", "Off") },
    ],
    "after takeoff": [
      { item: "Engine bleeds", check: () => yes(both("bleed1", "bleed2"), "On", "Off") },
      { item: "Packs", check: () => yes(r("packL") >= 1 && r("packR") >= 1, "Auto", `${PACK[r("packL")]}, ${PACK[r("packR")]}`) },
      { item: "Landing gear", check: () => yes(z.gear() === "up" && Math.abs((s.gearZibo ?? 0) - 0.5) < 0.2, "Up and off", z.gear() === "up" ? "Up, lever not off" : z.gear() === "transit" ? "In transit" : "Down") },
      { item: "Flaps", check: () => yes(z.flapsAt() === 0 && !on("slatsTransit"), "Up, no lights", z.flapsText()) },
    ],
    "descent": [
      { item: "Pressurization", check: () => ({ ok: (s.landAlt ?? 0) !== 0, text: (s.landAlt ?? 0) !== 0 ? `Land altitude ${Math.round(s.landAlt)}` : "Land altitude not set" }) },
      { item: "Recall", manual: "Checked" },
      { item: "Autobrake", check: () => yes(r("autobrake") >= 2, z.AUTOBRAKE[r("autobrake")], z.AUTOBRAKE[r("autobrake")] ?? "Check") },
      { item: "Landing data", check: () => yes(s.vref > 0, `VREF ${r("vref")}, minimums ${r("dh")}`, "VREF not set in the FMC") },
      { item: "Approach briefing", manual: "Completed" },
    ],
    "approach": [
      { item: "Altimeters", check: () => yes(!(s.baroStd >= 1), `${Number(s.baro ?? 0).toFixed(2)} set`, "Still on standard") },
      { item: "Minimums", check: () => yes(s.dh > 0, `${r("dh")} set`, "Not set") },
    ],
    "landing": [
      { item: "Engine start switches", check: () => yes(r("starter1") >= 2 && r("starter2") >= 2, "Continuous", `${START[r("starter1")] ?? "?"}, ${START[r("starter2")] ?? "?"}`) },
      { item: "Speedbrake", check: () => yes(z.sbArmed(), s.speedbrakeArmed >= 1 ? "Armed, green light" : "Armed", "Not armed") },
      { item: "Landing gear", check: () => { const g = z.gear(); return yes(g === "down", "Down, three green", g === "transit" ? "In transit" : s.gearZibo > 0.9 ? "Lever down, not three green" : s.gearZibo > 0.4 ? "Off" : "Up"); } },
      { item: "Flaps", check: () => { const f = z.flapsAt(); return yes(f >= 15 && f === z.flapsLever(), `${f}, green light`, f === null || f !== z.flapsLever() ? z.flapsText() : `${f}, not landing flaps`); } },
    ],
    "shutdown": [
      { item: "Fuel pumps", check: () => yes(fuelPumps.every((k) => !on(k)), "Off", `${fuelPumps.filter(on).length} on`) },
      { item: "Probe heat", check: () => yes(!on("probeA") && !on("probeB"), "Off", "On") },
      { item: "Hydraulic panel", check: () => yes(!on("elecHyd1") && !on("elecHyd2"), "Set", "Electric pumps on") },
      { item: "Flaps", check: () => yes(z.flapsAt() === 0, "Up", z.flapsText()) },
      { item: "Parking brake", check: () => yes(s.parkBrake > 0.5, "Set", "Not set") },
      { item: "Engine start levers", check: () => yes(!on("mixture1") && !on("mixture2"), "Cutoff", "Idle") },
      { item: "Weather radar", manual: "Off" },
    ],
    "secure": [
      { item: "IRSs", check: () => yes(r("irsL") === 0 && r("irsR") === 0, "Off", "On") },
      { item: "Emergency exit lights", manual: "Off" },
      { item: "Window heat", check: () => yes(windows.every((k) => !on(k)), "Off", `${windows.filter(on).length} on`) },
      { item: "Packs", check: () => yes(r("packL") === 0 && r("packR") === 0, "Off", `${PACK[r("packL")]}, ${PACK[r("packR")]}`) },
    ],
  };
}

// Words the pilot uses to answer a challenge; "repeat" reads the item again, "skip" leaves it open
const RESPONSE = /^(checked|check|set|completed?|complete|closed?( and locked)?|locked|clear|confirmed?|on|off|done|yes|affirm(ative)?)$/;
const REPEAT = /^(repeat|say again|again)$/;
const SKIP = /^(skip|skip it|next|later)$/;

// Runs one checklist. io: { say, wait, answer(ms) -> Promise<text|null>, token }. from: index to start at (resume).
// Verified items that fail are read with "Check" and wait for the pilot: "checked" re-reads the sim, "skip" leaves it open.
async function runChecklist(name, items, io, from = 0) {
  const results = [];
  io.say(from ? `${name} checklist, resuming at ${items[from].item}` : `${name} checklist`);
  for (let i = from; i < items.length; i++) {
    if (io.token.cancelled) return { ok: false, cancelled: true, at: i, results, text: `${name} checklist cancelled` };
    const it = items[i];
    let res = it.manual ? null : it.check();
    let prompt = it.manual ? it.item : `${it.item}. ${res.text}${res.ok ? "" : ". Check."}`;
    let tries = 0;
    while (true) {
      io.say(prompt);
      if (!it.manual && res.ok) { await io.wait(1200); break; }
      const a = await io.answer(it.manual ? 30000 : 20000);
      if (io.token.cancelled) return { ok: false, cancelled: true, at: i, results, text: `${name} checklist cancelled` };
      if (a && REPEAT.test(a)) continue;
      if (!a || SKIP.test(a)) { res = { ok: false, text: a ? "Skipped" : "No answer", open: true }; break; }
      if (RESPONSE.test(a)) {
        if (it.manual) { res = { ok: true, text: it.manual }; break; }
        res = it.check(); // the pilot fixed it: read the sim again
        if (res.ok || ++tries >= 2) { if (!res.ok) res.open = true; io.say(res.ok ? res.text : `${res.text}, still open`); break; }
        prompt = `${it.item}. ${res.text}. Check.`;
      }
    }
    results.push({ item: it.item, ...res });
  }
  const open = results.filter((x) => !x.ok);
  io.say(open.length ? `${name} checklist, ${open.length} open: ${open.map((x) => x.item).join(", ")}` : `${name} checklist complete`);
  return { ok: !open.length, text: `${name} checklist`, results };
}

module.exports = { buildChecklists, runChecklist, RESPONSE, REPEAT, SKIP };
