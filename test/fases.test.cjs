const test = require("node:test");
const assert = require("node:assert");
const { next } = require("../src/lib/fases.cjs");

// Runs a scripted flight: each step holds the given state for `sec` seconds, sampled every second
function fly(steps, start = "preflight") {
  let phase = start, t = 0; const mem = {}, seen = [start];
  for (const [sec, s] of steps) for (let i = 0; i < sec; i++) {
    t += 1000; const p = next(phase, s, mem, t);
    if (p !== phase) { phase = p; seen.push(p); }
  }
  return seen;
}
const GROUND = { onGround: 1, n1L: 0, n1R: 0, parkBrake: 1, gs: 0, ias: 0, vs: 0, agl: 0, alt: 2400 };

test("a normal flight goes through every phase in order", () => {
  const seen = fly([
    [5, GROUND],
    [40, { ...GROUND, parkBrake: 0, gs: 1 }],                    // pushback, engines off
    [10, { ...GROUND, parkBrake: 0, gs: 0, n1L: 20, n1R: 20 }],  // engines started
    [60, { ...GROUND, parkBrake: 0, gs: 8, n1L: 25, n1R: 25 }],  // taxi
    [20, { ...GROUND, parkBrake: 0, gs: 50, ias: 120, n1L: 95, n1R: 95 }],
    [30, { onGround: 0, ias: 180, vs: 2500, agl: 1500, alt: 4000, n1L: 90, n1R: 90, cruiseAlt: 35000 }],
    [60, { onGround: 0, ias: 280, vs: 0, agl: 33000, alt: 35000, n1L: 85, n1R: 85, cruiseAlt: 35000 }],
    [40, { onGround: 0, ias: 280, vs: -2000, agl: 20000, alt: 22000, n1L: 40, n1R: 40, cruiseAlt: 35000 }],
    [40, { onGround: 0, ias: 160, vs: -700, agl: 2000, alt: 4400, n1L: 55, n1R: 55, cruiseAlt: 35000 }],
    [3, { onGround: 0, ias: 140, vs: -700, agl: 50, alt: 2450, n1L: 50, n1R: 50 }],
    [10, { ...GROUND, parkBrake: 0, ias: 60, gs: 30, n1L: 60, n1R: 60 }],
    [10, { ...GROUND, parkBrake: 0, ias: 10, gs: 8, n1L: 25, n1R: 25 }],
    [20, { ...GROUND, parkBrake: 1, gs: 0, n1L: 2, n1R: 2 }],
  ]);
  assert.deepStrictEqual(seen, ["preflight", "pushback", "taxi_out", "takeoff", "climb", "cruise", "descent", "approach", "landing", "taxi_in", "shutdown"]);
});

test("go-around from the approach by TO/GA, then a new approach", () => {
  const seen = fly([
    [1, { onGround: 0, ias: 150, vs: -700, agl: 600, n1L: 55, n1R: 55 }],
    [1, { onGround: 0, ias: 150, vs: 200, agl: 550, n1L: 92, n1R: 92, toga: 1 }],
    [15, { onGround: 0, ias: 180, vs: 2000, agl: 2000, n1L: 90, n1R: 90 }],
    [25, { onGround: 0, ias: 210, vs: -900, agl: 2800, n1L: 50, n1R: 50 }],
  ], "approach");
  assert.deepStrictEqual(seen, ["approach", "go_around", "climb", "approach"]);
});

test("rejected takeoff goes back to taxi out", () => {
  const seen = fly([
    [5, { ...GROUND, parkBrake: 0, gs: 40, ias: 90, n1L: 95, n1R: 95 }],
    [5, { ...GROUND, parkBrake: 0, gs: 10, ias: 20, n1L: 30, n1R: 30 }],
  ], "taxi_out");
  assert.deepStrictEqual(seen, ["taxi_out", "takeoff", "taxi_out"]);
});

test("a short gust does not change the phase", () => {
  const seen = fly([
    [5, { onGround: 0, vs: -900, agl: 30000, alt: 35000, cruiseAlt: 35000 }],
    [60, { onGround: 0, vs: 0, agl: 33000, alt: 35000, cruiseAlt: 35000 }],
  ], "cruise");
  assert.deepStrictEqual(seen, ["cruise"]);
});

test("a flight loaded in the air starts in climb or cruise", () => {
  assert.deepStrictEqual(fly([[1, { onGround: 0, agl: 30000, vs: 0 }]]), ["preflight", "cruise"]);
  assert.deepStrictEqual(fly([[1, { onGround: 0, agl: 800, vs: 1500 }]]), ["preflight", "climb"]);
});

test("an airborne phase on the ground goes back to the ground phases", () => {
  const mem = {}; let t = 0;
  const parked = { onGround: 1, ias: 0, gs: 0, n1L: 0, n1R: 0 };
  for (const p of ["climb", "cruise", "descent", "approach"]) {
    const m = {};
    assert.strictEqual(next(p, parked, m, 0), p);
    assert.strictEqual(next(p, parked, m, 6000), "preflight", p);
  }
  assert.strictEqual(next("approach", { ...parked, n1L: 25 }, mem, t), "approach");
  assert.strictEqual(next("approach", { ...parked, n1L: 25 }, mem, t + 6000), "taxi_in");
});

test("preflight waits for the ground flag before deciding it started in the air", () => {
  assert.strictEqual(next("preflight", { ias: 0 }, {}, 0), "preflight");
  assert.strictEqual(next("preflight", { onGround: 0, agl: 5000 }, {}, 0), "cruise");
});

test("a -700 fpm approach low down is an approach (short hop, second approach after a go-around)", () => {
  const m = {};
  const ils = { onGround: 0, agl: 2500, vs: -700, ias: 150, n1L: 50, n1R: 50 };
  assert.strictEqual(next("climb", ils, m, 0), "climb");
  assert.strictEqual(next("climb", ils, m, 11000), "approach");
  assert.strictEqual(next("approach", { ...ils, agl: 80 }, {}, 0), "landing");
});
