const test = require("node:test");
const assert = require("node:assert");
const { buildChecklists, runChecklist } = require("../src/lib/checklists.cjs");

// io with scripted pilot answers; records what the copilot says
function io(answers = []) {
  const said = [], token = { cancelled: false };
  return { said, token, say: (t) => said.push(t), wait: async () => {}, answer: async () => (answers.length ? answers.shift() : null) };
}
const items = (s) => [
  { item: "Door", manual: "Closed and locked" },
  { item: "Beacon", check: () => ({ ok: s.beacon >= 1, text: s.beacon >= 1 ? "On" : "Off" }) },
];

test("manual item waits for the pilot; verified item is read from the sim", async () => {
  const x = io(["closed and locked"]);
  const r = await runChecklist("before start", items({ beacon: 1 }), x);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(x.said, ["before start checklist", "Door", "Beacon. On", "before start checklist complete"]);
});

test("repeat reads the item again; no answer leaves it open", async () => {
  const x = io(["say again", null]);
  const r = await runChecklist("before start", items({ beacon: 1 }), x);
  assert.deepStrictEqual(x.said.slice(0, 3), ["before start checklist", "Door", "Door"]);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.results[0].text, "No answer");
  assert.match(x.said.at(-1), /1 open: Door/);
});

test("a failed item: the pilot fixes it and says checked, the copilot reads the sim again", async () => {
  const s = { beacon: 0 }, x = io(["checked", "checked"]);
  let n = 0; x.answer = async () => { if (++n === 2) s.beacon = 1; return "checked"; }; // 1st answer: door; 2nd: beacon fixed
  const r = await runChecklist("before start", items(s), x);
  assert.strictEqual(r.ok, true);
  assert.ok(x.said.includes("Beacon. Off. Check.")); assert.ok(x.said.includes("On"));
});

test("skip leaves a failed item open", async () => {
  const x = io(["checked", "skip"]);
  const r = await runChecklist("before start", items({ beacon: 0 }), x);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.results[1].text, "Skipped");
});

test("cancel returns where it stopped; resume starts there", async () => {
  const x = io(); x.answer = async () => { x.token.cancelled = true; return null; };
  const r = await runChecklist("before start", items({ beacon: 1 }), x);
  assert.strictEqual(r.cancelled, true); assert.strictEqual(r.at, 0);
  const y = io(); const r2 = await runChecklist("before start", items({ beacon: 1 }), y, 1);
  assert.strictEqual(y.said[0], "before start checklist, resuming at Beacon"); assert.strictEqual(r2.ok, true);
});

test("the 737NG checklists read the Zibo switch positions", () => {
  const state = { genOffBus1: 0, genOffBus2: 1, probeA: 1, probeB: 1, isoValve: 1, starter1: 2, starter2: 2, autobrake: 0, mixture1: 1, mixture2: 1,
    bleed1: 1, bleed2: 1, packL: 1, packR: 2, gearZibo: 0.5, irsL: 0, irsR: 2, winLF: 0, winLS: 0, winRF: 0, winRS: 0 };
  const z = { state, SEAT: ["OFF", "AUTO", "ON"], AUTOBRAKE: ["RTO", "OFF", "1", "2", "3", "MAX"], XPDR: [], gear: () => "up", flapsAt: () => 0, flapsLever: () => 0,
    flapsText: () => "0", landingOn: () => false, sbArmed: () => false };
  const c = buildChecklists(z);
  const get = (list, item) => c[list].find((x) => x.item === item).check();
  assert.deepStrictEqual(get("before taxi", "Generators"), { ok: false, text: "Generator 2 off bus" });
  assert.deepStrictEqual(get("before taxi", "Isolation valve"), { ok: true, text: "Auto" });
  assert.deepStrictEqual(get("before taxi", "Engine start switches"), { ok: true, text: "Continuous" });
  assert.deepStrictEqual(get("after takeoff", "Packs"), { ok: true, text: "Auto" });
  assert.deepStrictEqual(get("after takeoff", "Landing gear"), { ok: true, text: "Up and off" });
  assert.deepStrictEqual(get("secure", "IRSs"), { ok: false, text: "On" });
  assert.deepStrictEqual(get("secure", "Window heat"), { ok: true, text: "Off" });
  assert.deepStrictEqual(Object.keys(c), ["before start", "before taxi", "before takeoff", "after takeoff", "descent", "approach", "landing", "shutdown", "secure"]);
});
