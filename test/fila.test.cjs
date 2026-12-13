const test = require("node:test");
const assert = require("node:assert");
const { createQueue } = require("../src/lib/fila.cjs");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("commands run one at a time, in order", async () => {
  const q = createQueue(), log = [];
  const job = (name, ms) => async () => { log.push(`start ${name}`); await wait(ms); log.push(`end ${name}`); return { ok: true, text: name }; };
  const r = await Promise.all([q.run(job("a", 40)), q.run(job("b", 10)), q.run(job("c", 5))]);
  assert.deepStrictEqual(log, ["start a", "end a", "start b", "end b", "start c", "end c"]);
  assert.deepStrictEqual(r.map((x) => x.text), ["a", "b", "c"]);
  assert.strictEqual(q.pending, 0);
});

test("a full queue answers busy at once", async () => {
  const q = createQueue({ maxPending: 2 });
  const a = q.run(() => wait(30).then(() => ({ ok: true, text: "a" }))), b = q.run(() => ({ ok: true, text: "b" }));
  assert.deepStrictEqual(await q.run(() => ({ ok: true, text: "c" })), { ok: false, text: "Unable, busy", busy: true });
  assert.strictEqual((await a).text, "a"); assert.strictEqual((await b).text, "b");
});

test("cancel stops the running flow between steps and drops the waiting ones", async () => {
  const q = createQueue(), steps = [];
  const flow = q.run(async (tok) => { for (let i = 0; i < 10; i++) { if (tok.cancelled) return { ok: false, text: "Flow cancelled" }; steps.push(i); await wait(20); } return { ok: true, text: "done" }; }, 5000);
  const waiting = q.run(() => ({ ok: true, text: "should not run" }));
  await wait(50);
  assert.strictEqual(q.cancel(), 2);
  assert.strictEqual((await flow).text, "Flow cancelled");
  assert.deepStrictEqual(await waiting, { ok: false, text: "Cancelled", cancelled: true });
  assert.ok(steps.length < 10);
  // the queue keeps working after a cancel
  assert.strictEqual((await q.run(() => ({ ok: true, text: "next" }))).text, "next");
});

test("a stuck command times out and the next one runs", async () => {
  const q = createQueue(); let seen = null;
  const stuck = q.run((tok) => new Promise(() => { seen = tok; }), 50);
  const next = q.run(() => ({ ok: true, text: "next" }));
  assert.deepStrictEqual(await stuck, { ok: false, text: "Timed out", timedOut: true });
  assert.strictEqual(seen.cancelled, true);
  assert.strictEqual(seen.timedOut, true);
  assert.strictEqual((await next).text, "next");
});

test("an exception does not break the queue", async () => {
  const q = createQueue();
  const bad = await q.run(() => { throw new Error("boom"); });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual((await q.run(() => ({ ok: true, text: "fine" }))).text, "fine");
});

test("after a timeout the next command waits until the slow one has stopped", async () => {
  const q = createQueue(), log = [];
  const slow = q.run(async (tok) => { log.push("slow start"); while (!tok.cancelled) await wait(5); await wait(30); log.push("slow end"); return { ok: false, text: "stopped" }; }, 40);
  const next = q.run(() => { log.push("next"); return { ok: true, text: "next" }; });
  assert.strictEqual((await slow).text, "Timed out");
  await next;
  assert.deepStrictEqual(log, ["slow start", "slow end", "next"]);
});
