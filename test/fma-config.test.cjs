const test = require("node:test");
const assert = require("node:assert");
const { fma } = require("../src/lib/fma.cjs");
const { gearState, flapsActual } = require("../src/lib/configuracao.cjs");

test("FMA separates active and armed modes", () => {
  // takeoff roll with LNAV and VNAV armed: N1 / TO/GA, LNAV and VNAV armed
  assert.deepStrictEqual(fma({ pfdSpd: 2, pfdHdg: 0, pfdHdgArm: 3, pfdAlt: 11, pfdAltArm: 5, apFd: 1 }),
    { thrust: "N1", roll: "", rollArm: "LNAV", pitch: "TO/GA", pitchArm: "VNAV", ap: "FD" });
  // ILS approach: VOR/LOC armed before capture, G/S armed
  assert.deepStrictEqual(fma({ pfdSpd: 3, pfdHdg: 3, pfdHdgArm: 1, pfdAlt: 4, pfdAltArm: 1, apCmdA: 1 }),
    { thrust: "MCP SPD", roll: "LNAV", rollArm: "VOR/LOC", pitch: "ALT HOLD", pitchArm: "G/S", ap: "CMD" });
  // captured: VOR/LOC and G/S active, ROLLOUT and FLARE armed
  const cap = fma({ pfdSpd: 3, pfdHdg: 2, pfdHdgArm: 2, pfdAlt: 5, pfdAltArm: 3, apCmdA: 1, apCmdB: 1 });
  assert.strictEqual(cap.roll, "VOR/LOC"); assert.strictEqual(cap.rollArm, "ROLLOUT");
  assert.strictEqual(cap.pitch, "G/S"); assert.strictEqual(cap.pitchArm, "FLARE");
});

test("FMA: VNAV submodes and unknown values", () => {
  assert.strictEqual(fma({ pfdSpd: 4, pfdAlt: 9 }).pitch, "VNAV PTH");
  assert.strictEqual(fma({ pfdSpd: 4, pfdAlt: 8 }).pitch, "VNAV SPD");
  assert.strictEqual(fma({ pfdSpd: 99, pfdAlt: 0 }).thrust, "");
  assert.strictEqual(fma({}), null);
});

test("gear: three green only with all legs down", () => {
  assert.strictEqual(gearState([1, 1, 1]), "down");
  assert.strictEqual(gearState([0, 0, 0]), "up");
  assert.strictEqual(gearState([1, 0.6, 1]), "transit");
  assert.strictEqual(gearState([1, undefined, 1]), "unknown");
});

test("flaps from the surface angle", () => {
  assert.deepStrictEqual(flapsActual(15), { detent: 15, deg: 15, inTransit: false });
  assert.deepStrictEqual(flapsActual(5.2), { detent: 5, deg: 5.2, inTransit: false });
  assert.strictEqual(flapsActual(12).inTransit, true);
  assert.strictEqual(flapsActual(undefined).detent, null);
});

test("a dataref counts only after it was seen non-zero", () => {
  const { createSeen } = require("../src/lib/configuracao.cjs");
  const seen = createSeen();
  assert.strictEqual(seen({ flapDeg: 0 }, ["flapDeg"]), false);
  assert.strictEqual(seen({}, ["flapDeg"]), false);
  assert.strictEqual(seen({ flapDeg: 5 }, ["flapDeg"]), true);
  assert.strictEqual(seen({ flapDeg: 0 }, ["flapDeg"]), true); // flaps up again: still trusted
  assert.strictEqual(seen({ gearDep0: 0, gearDep1: 1 }, ["gearDep0", "gearDep1"]), true);
});
