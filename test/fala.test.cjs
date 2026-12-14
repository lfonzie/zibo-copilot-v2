const test = require("node:test");
const assert = require("node:assert");
const { createSpeechQueue, priorityOf, needsConfirm, CONFIRM, NEGATIVE } = require("../src/lib/fala.cjs");

test("warnings jump the queue, then callouts, then readbacks in order", () => {
  const q = createSpeechQueue();
  q.push("Landing lights on", 0); q.push("Taxi light off", 0); q.push("One thousand to go", 0); q.push("Sink rate", 0);
  assert.deepStrictEqual([q.next(10), q.next(10), q.next(10), q.next(10)].map((x) => x.text), ["Sink rate", "One thousand to go", "Landing lights on", "Taxi light off"]);
  assert.strictEqual(q.next(10), null);
});

test("stale readbacks are dropped, warnings never; a waiting warning is not queued twice", () => {
  const q = createSpeechQueue();
  q.push("Landing lights on", 0); q.push("Gear not down", 0); q.push("Gear not down", 100); q.push("Rotate", 0);
  const out = []; let x; while ((x = q.next(20000))) out.push(x.text);
  assert.deepStrictEqual(out, ["Gear not down"]);
});

test("priorities", () => {
  assert.strictEqual(priorityOf("Not stabilized, gear. Go around"), 3);
  assert.strictEqual(priorityOf("V one"), 2);
  assert.strictEqual(priorityOf("Flaps 5"), 1);
});

test("critical voice commands with low confidence need a confirmation", () => {
  assert.strictEqual(needsConfirm("gear up", 0.62), true);
  assert.strictEqual(needsConfirm("gear up", 0.91), false);
  assert.strictEqual(needsConfirm("gear up", undefined), false, "typed");
  assert.strictEqual(needsConfirm("landing lights on", 0.6), false);
  assert.strictEqual(needsConfirm("flaps 15", 0.7), true);
  assert.ok(CONFIRM.test("affirmative") && NEGATIVE.test("negative") && !CONFIRM.test("negative"));
});

test("system voice speaks one line at a time, a warning first, and reports what it said", () => {
  const { EventEmitter } = require("node:events");
  const { createVoice } = require("../src/voice.cjs");
  const spawned = [];
  const spawnFn = (bin, args) => { const p = new EventEmitter(); p.args = args; spawned.push(p); return p; };
  const v = createVoice({ backend: "macos" }, { spawnFn, which: () => false });
  v.speak("Landing lights on"); v.speak("Taxi light off"); v.speak("Sink rate");
  assert.strictEqual(spawned.length, 1, "one line at a time");
  assert.deepStrictEqual(spawned[0].args, ["Landing lights on"]);
  assert.strictEqual(v.speaking(), true);
  spawned[0].emit("exit", 0);
  assert.deepStrictEqual(spawned[1].args, ["Sink rate"], "the warning jumps the queue");
  spawned[1].emit("exit", 0); spawned[2].emit("exit", 0);
  assert.strictEqual(v.speaking(), false);
  assert.deepStrictEqual(v.recent(), ["Landing lights on", "Sink rate", "Taxi light off"]);
  const none = createVoice({ backend: "none" }, { spawnFn, which: () => false }); none.speak("Flaps 5");
  assert.strictEqual(spawned.length, 3, "text only backend spawns nothing"); assert.strictEqual(none.speaking(), false);
});

test("Windows voice: tts.ps1 answers done after each line", () => {
  const { EventEmitter } = require("node:events");
  const { createVoice } = require("../src/voice.cjs");
  const lines = []; let proc;
  const spawnFn = (bin, args) => {
    proc = new EventEmitter(); proc.args = args; proc.stdout = new EventEmitter();
    proc.stdin = Object.assign(new EventEmitter(), { write: (s) => lines.push(s) }); return proc;
  };
  const v = createVoice({ backend: "windows" }, { spawnFn, which: () => false });
  assert.ok(proc === undefined);
  v.speak("Flaps 5"); v.speak("Gear down");
  assert.ok(proc.args.includes("auto"), "default windowsVoice is auto");
  assert.deepStrictEqual(lines, ["Flaps 5\n"]);
  proc.stdout.emit("data", "done\r\n");
  assert.deepStrictEqual(lines, ["Flaps 5\n", "Gear down\n"]);
  proc.emit("exit", 1); // tts.ps1 died while speaking: the line is given up and the next one starts a new process
  assert.strictEqual(v.speaking(), false);
});

test("kept lines (checklist challenges, confirmation questions) are never dropped as stale", () => {
  const q = createSpeechQueue();
  q.push("Recall", 0, undefined, true); q.push("Taxi light off", 0);
  const out = []; let x; while ((x = q.next(60000))) out.push(x.text);
  assert.deepStrictEqual(out, ["Recall"]);
  assert.strictEqual(priorityOf("Glideslope alive"), 2, "alive calls are callouts, not warnings");
  assert.strictEqual(priorityOf("Glideslope"), 3);
});

test("voice watchdog: a stuck line is given up, its late end does not start a second line at once", async () => {
  const { EventEmitter } = require("node:events");
  const { createVoice } = require("../src/voice.cjs");
  const spawned = [];
  const spawnFn = (bin, args) => { const p = new EventEmitter(); p.args = args; p.kill = () => { p.killed = true; }; spawned.push(p); return p; };
  const v = createVoice({ backend: "macos" }, { spawnFn, which: () => false, watchdogMs: 100 });
  v.speak("One"); v.speak("Two", { keep: true }); v.speak("Three", { keep: true });
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(spawned[0].killed, "stuck speaker stopped");
  assert.deepStrictEqual(spawned[1].args, ["Two"]);
  spawned[0].emit("exit", 0); // late end of the first line
  assert.strictEqual(spawned.length, 2, "Three waits for Two");
  spawned[1].emit("exit", 0);
  assert.deepStrictEqual(spawned[2].args, ["Three"]);
  spawned[2].emit("exit", 0);
});

test("flows with critical steps need a confirmation too; flush keeps warnings; saying()", () => {
  assert.strictEqual(needsConfirm("after takeoff flow", 0.7), true);
  assert.strictEqual(needsConfirm("do the shutdown flow", 0.7), true);
  assert.strictEqual(needsConfirm("secure procedure", 0.7), true);
  assert.strictEqual(needsConfirm("before taxi flow", 0.7), false);
  const q = createSpeechQueue(); q.push("Recall", 0, undefined, true); q.push("Sink rate", 0); q.push("Flaps 5", 0);
  q.flush(); assert.deepStrictEqual([q.next(1)?.text, q.next(1)], ["Sink rate", null]);
  const { EventEmitter } = require("node:events");
  const { createVoice } = require("../src/voice.cjs");
  const spawned = []; const spawnFn = (bin, args) => { const p = new EventEmitter(); p.args = args; spawned.push(p); return p; };
  const v = createVoice({ backend: "macos" }, { spawnFn, which: () => false });
  v.speak("Landing lights on"); v.speak("Confirm, gear up?", { keep: true });
  assert.strictEqual(v.saying("Confirm, gear up?"), true, "queued");
  spawned[0].emit("exit", 0); assert.strictEqual(v.saying("Confirm, gear up?"), true, "being spoken");
  spawned[1].emit("exit", 0); assert.strictEqual(v.saying("Confirm, gear up?"), false, "done");
  assert.strictEqual(createVoice({ backend: "none" }).saying("x"), false);
});
