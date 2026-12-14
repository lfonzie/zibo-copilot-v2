const test = require("node:test");
const assert = require("node:assert");
const dgram = require("node:dgram");
const { createXp11 } = require("../src/lib/sim-xp11.cjs");

test("UDP adapter: RREF, CMND and DREF packets as X-Plane expects them", async () => {
  const rx = dgram.createSocket("udp4"); await new Promise((r) => rx.bind(0, "127.0.0.1", r));
  const got = []; rx.on("message", (m) => got.push(m));
  const sim = createXp11({ host: "127.0.0.1", port: rx.address().port });
  const values = []; sim.onValues = (p) => values.push(...p);
  await new Promise((r) => sim.start(r));
  sim.subscribe([{ idx: 7, ref: "sim/a[2]", hz: 10 }]); sim.cmd("sim/b"); sim.setRef("sim/c", 1.5);
  for (let i = 0; i < 40 && got.length < 3; i++) await new Promise((r) => setTimeout(r, 25));
  const rref = got.find((m) => m.toString("latin1", 0, 4) === "RREF"), cmnd = got.find((m) => m.toString("latin1", 0, 4) === "CMND"), dref = got.find((m) => m.toString("latin1", 0, 4) === "DREF");
  assert.strictEqual(rref.length, 5 + 4 + 4 + 400); assert.strictEqual(rref.readInt32LE(5), 10); assert.strictEqual(rref.readInt32LE(9), 7);
  assert.strictEqual(rref.toString("latin1", 13, 21), "sim/a[2]");
  assert.strictEqual(cmnd.toString("latin1", 5), "sim/b");
  assert.strictEqual(dref.length, 5 + 4 + 500); assert.strictEqual(dref.readFloatLE(5), 1.5); assert.strictEqual(dref.toString("latin1", 9, 14), "sim/c");
  // an RREF answer from X-Plane: header, then (idx int32, value float32) pairs
  const ans = Buffer.alloc(5 + 16); ans.write("RREF,", 0, "latin1"); ans.writeInt32LE(7, 5); ans.writeFloatLE(2.5, 9); ans.writeInt32LE(8, 13); ans.writeFloatLE(-1, 17);
  // send it to the adapter's own port, found from the source port of its packets
  const src = await new Promise((r) => { rx.once("message", (m, info) => r(info.port)); sim.cmd("sim/ping"); });
  rx.send(ans, src, "127.0.0.1");
  for (let i = 0; i < 40 && !values.length; i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepStrictEqual(values, [[7, 2.5], [8, -1]]);
  rx.close(); sim.close();
});

test("web API adapter: connects when X-Plane starts after it, reconnects after a restart, finds datarefs loaded later", { skip: typeof WebSocket !== "function" && "needs Node 22+ (built-in WebSocket)" }, async () => {
  const { createXp12 } = require("../src/lib/sim-xp12.cjs");
  const { startFakeXPlane12 } = require("./fake-xplane12.cjs");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // a free port, closed again: X-Plane is not running yet
  const probe = await startFakeXPlane12(); const port = probe.port; probe.close(); await wait(100);
  const logs = [], seen = new Map();
  const sim = createXp12({ port, retryMs: 400, connectTimeoutMs: 1000, log: (t) => logs.push(t) });
  sim.onValues = (pairs) => { for (const [i, v] of pairs) seen.set(i, v); };
  await new Promise((r) => sim.start(r));
  const subs = [{ idx: 0, ref: "sim/time/framerate_period", hz: 10 }, { idx: 1, ref: "laminar/B738/EFIS/baro_sel_in_hg_pilot", hz: 10 }];
  sim.subscribe(subs); await wait(600); // refused: must not hang
  // X-Plane starts with a default aircraft: only sim/ datarefs exist
  let xp = await startFakeXPlane12({ port, datarefs: { "sim/time/framerate_period": { type: "float", value: 0.02 } } });
  sim.subscribe(subs); // what the server watchdog does while nothing arrives
  for (let i = 0; i < 40 && !seen.has(0); i++) await wait(50);
  assert.strictEqual(seen.get(0), 0.02);
  assert.ok(!seen.has(1));
  // the Zibo finishes loading while sim/ values keep arriving: found by the adapter's own retry
  xp.addDataref("laminar/B738/EFIS/baro_sel_in_hg_pilot", { type: "float", value: 29.92 });
  const added = Date.now();
  for (let i = 0; i < 40 && !seen.has(1); i++) await wait(25);
  assert.ok(Math.abs(seen.get(1) - 29.92) < 1e-6, "late dataref found");
  assert.ok(Date.now() - added < 750, `found within one retry period (400 ms), took ${Date.now() - added} ms`);
  assert.strictEqual(logs.filter((l) => /not found yet/.test(l)).length, 1, "one summary line");
  // X-Plane restarts (new ids): after the server re-subscribes, values come back
  xp.close(); await wait(300);
  xp = await startFakeXPlane12({ port, datarefs: { "sim/time/framerate_period": { type: "float", value: 0.03 }, "laminar/B738/EFIS/baro_sel_in_hg_pilot": { type: "float", value: 30.01 } } });
  for (let i = 0; i < 60 && seen.get(1) !== 30.01 && Math.abs(seen.get(1) - 30.01) > 1e-6; i++) { sim.subscribe(subs); await wait(100); }
  assert.ok(Math.abs(seen.get(1) - 30.01) < 1e-6, "values after the restart");
  sim.close(); xp.close();
});
