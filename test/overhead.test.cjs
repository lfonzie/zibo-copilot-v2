const test = require("node:test");
const assert = require("node:assert");
const OVH = require("../src/lib/overhead.cjs");

test("every switch has a panel, positions or an action, and a way to move or read it", () => {
  for (const [id, sw] of Object.entries(OVH.SWITCHES)) {
    assert.ok(sw.panel && sw.label, id);
    assert.ok(sw.pos || sw.action, id);
    const need = { toggle: ["cmd", "key"], dref: ["key"], updn: ["up", "dn", "key"], knob: ["pos1", "neg", "key"], moment: ["cmd"], phrase: ["phrases"], readonly: ["key"] }[sw.kind];
    assert.ok(need, `${id}: kind ${sw.kind}`);
    for (const f of need) assert.ok(sw[f] !== undefined, `${id}: ${f}`);
  }
  for (const ids of Object.values(OVH.PANEL_LAMPS)) for (const id of ids) assert.ok(OVH.LAMPS[id] && OVH.REFS["lamp_" + id], id);
});

test("unsafe positions are refused", () => {
  assert.match(OVH.refuse("starter1", 0, {}), /GRD is not allowed/);
  assert.match(OVH.refuse("irsL", 3, {}), /ATT is not allowed/);
  assert.match(OVH.refuse("irsL", 0, { onGround: 0 }), /only on the ground/);
  assert.strictEqual(OVH.refuse("irsL", 0, { onGround: 1 }), null);
  assert.match(OVH.refuse("battery", 0, {}), /not moved from the app/);
  assert.strictEqual(OVH.refuse("starter1", 2, {}), null);
  assert.match(OVH.refuse("nope", 1, {}), /Unknown/);
});

test("view maps values to positions and lamps", () => {
  const v = OVH.view({ packL: 2, isoValve: 1, posLight: -1, taxiPos: 2, lamp_genOffBus1: 1, lamp_packLampL: 0.2, fltAlt: 35000.4 }, { landingOn: () => true });
  assert.strictEqual(v.switches.packL, 2); assert.strictEqual(v.switches.isoValve, 1);
  assert.strictEqual(v.switches.position, 0, "STEADY is value -1, index 0");
  assert.strictEqual(v.switches.taxi, 2); assert.strictEqual(v.switches.landing, 1);
  assert.strictEqual(v.switches.fuelL1, null, "no data");
  assert.strictEqual(v.lamps.genOffBus1, 1); assert.strictEqual(v.lamps.packLampL, 0);
  assert.strictEqual(v.fltAlt, 35000);
});

test("layout groups switches and lamps by panel, without commands", () => {
  const L = OVH.layout();
  assert.ok(L.Electrical.switches.some((s) => s.id === "gen1"));
  assert.ok(L.Fuel.lamps.some((l) => l.id === "crossfeedLamp"));
  assert.ok(!JSON.stringify(L).includes("laminar/"), "no datarefs or commands go to the browser");
});

test("spring switch preconditions (GRD PWR) and APU GEN on every tap", () => {
  assert.match(OVH.refuse("grdPwr", 0, { onGround: 0, lamp_grdPwrAvail: 1 }), /only on the ground/);
  assert.match(OVH.refuse("grdPwr", 0, { onGround: 1, lamp_grdPwrAvail: 0 }), /GRD POWER AVAILABLE is not lit/);
  assert.strictEqual(OVH.refuse("grdPwr", 0, { onGround: 1, lamp_grdPwrAvail: 1 }), null);
  // APU GEN is allowed with the engine generators on bus (normal shutdown: the APU takes over the buses)
  assert.strictEqual(OVH.refuse("apuGen1", 0, { lamp_genOffBus1: 0 }), null);
  assert.strictEqual(OVH.refuse("apuGen2", 0, { lamp_genOffBus2: 1 }), null);
  // the APU GEN OFF BUS lamp is shared by both sides, so it cannot confirm one side: no lamp short-cut
  assert.strictEqual(OVH.SWITCHES.apuGen1.lamp, null); assert.strictEqual(OVH.SWITCHES.apuGen2.lamp, null);
  assert.match(OVH.refuse("apu", 1, {}), /not allowed/);
  assert.match(OVH.refuse("packL", NaN, {}), /Invalid position/);
});
