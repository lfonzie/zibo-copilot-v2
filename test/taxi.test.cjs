const test = require("node:test");
const assert = require("node:assert");
const { parseTaxi, resolveNames, findRoute } = require("../src/lib/taxi.cjs");

test("ATC taxi phrases, spoken or typed", () => {
  assert.deepStrictEqual(parseTaxi("taxi via alpha bravo hold short two seven right"), { via: ["A", "B"], breaks: [], hold: "27R" });
  assert.deepStrictEqual(parseTaxi("Taxi via A, B1, CC hold short of runway 09L"), { via: ["A", "B1", "CC"], breaks: [1, 2], hold: "09L" });
  assert.deepStrictEqual(parseTaxi("taxi to runway 27R via alpha one bravo"), { via: ["A1", "B"], breaks: [], hold: "27R" });
  assert.deepStrictEqual(parseTaxi("taxi via charlie charlie"), { via: ["C", "C"], breaks: [], hold: null });
  assert.strictEqual(parseTaxi("taxi light on"), null);
});

test("spoken letters joined into the airport's taxiway names", () => {
  assert.deepStrictEqual(resolveNames(["C", "C", "B"], ["CC", "B", "A"]), ["CC", "B"]);
  assert.deepStrictEqual(resolveNames(["A", "B"], ["A", "B", "AB"]), ["AB"]);
  assert.deepStrictEqual(resolveNames(["N", "4", "W"], ["N4W"]), ["N4W"]);
});

// A small airport: ramp node r -> taxiway A (a1..a3) -> taxiway B (b1, b2) -> hold short of 27R (edge b2-h is in the 27R zone)
const taxi = {
  nodes: { r: [0, 0], a1: [0, 0.001], a2: [0, 0.002], a3: [0, 0.003], b1: [0.001, 0.003], b2: [0.002, 0.003], h: [0.0025, 0.003], z: [0, 0.004] },
  edges: [["r", "a1", ""], ["a1", "a2", "A"], ["a2", "a3", "A"], ["a3", "z", "A"], ["a3", "b1", "B"], ["b1", "b2", "B"], ["b2", "h", "B", ["09L,27R"]], ["a1", "b2", "C"]],
};

test("route follows the taxiways in order and stops at the hold short line", () => {
  const r = findRoute(taxi, [0, -0.0002], ["A", "B"], "27R");
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.points, [[0, 0], [0, 0.001], [0, 0.002], [0, 0.003], [0.001, 0.003], [0.002, 0.003]]);
  assert.deepStrictEqual(r.holdShort, [0.002, 0.003]);
  assert.ok(r.meters > 540 && r.meters < 570, String(r.meters)); // 5 legs of about 111 m
});

test("a shortcut on a taxiway not in the clearance is not used; an impossible route says so", () => {
  assert.ok(!findRoute(taxi, [0, 0], ["A", "B"], "27R").points.some((p) => p[0] === 0 && p[1] === 0.004), "does not wander onto A beyond B");
  const r = findRoute(taxi, [0, 0], ["B", "A"], "27R");
  assert.strictEqual(r.ok, false); assert.match(r.text, /Unable to find a route via B, A/);
});

test("taxi parsing: typed digits, 'to' inside the route, commas keep taxiways apart", () => {
  const { parseTaxi: P, resolveNames: N } = require("../src/lib/taxi.cjs");
  assert.deepStrictEqual(P("taxi via A 1 B").via, ["A1", "B"]);
  assert.deepStrictEqual(P("taxi via alpha to bravo hold short two seven").via, ["A", "B"]);
  const p = P("taxi via a, b");
  assert.deepStrictEqual(N(p.via, ["AB", "A", "B"], p.breaks), ["A", "B"]);
  const q = P("taxi via a b");
  assert.deepStrictEqual(N(q.via, ["AB", "A", "B"], q.breaks), ["AB"]);
});
