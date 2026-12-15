const test = require("node:test");
const assert = require("node:assert");
const { Logbook, analyze } = require("../src/lib/debrief.cjs");

const stableSample = (t, agl) => ({ t, agl, ias: 145, vs: -700, flaps: 30, gear: "down", phase: "approach" });
const ENDED = { ended: 1 };

test("a stable approach and a normal landing grade high", () => {
  const samples = []; for (let i = 0; i < 40; i++) samples.push(stableSample(i * 2000, 1200 - i * 30));
  const events = [{ t: 80000, kind: "touchdown", data: { fpm: -180, g: 1.25, ias: 138 } },
    ...["before start", "before taxi", "before takeoff", "after takeoff", "descent", "approach", "landing", "shutdown"].map((n) => ({ kind: "checklist", text: n, data: { ok: true } }))];
  const r = analyze({ samples, events, vref: 140, flight: ENDED });
  assert.strictEqual(r.approach.stableAt1000, true); assert.strictEqual(r.approach.stableAt500, true);
  assert.deepStrictEqual(r.touchdown, { fpm: -180, g: 1.25, ias: 138 });
  assert.ok(r.grade.overall >= 95, JSON.stringify(r.grade));
});

test("a soft landing does not hide an unstable approach", () => {
  const samples = []; for (let i = 0; i < 40; i++) samples.push({ ...stableSample(i * 2000, 1200 - i * 30), ias: i < 30 ? 175 : 150, flaps: i < 25 ? 15 : 30 });
  const r = analyze({ samples, events: [{ t: 80000, kind: "touchdown", data: { fpm: -90, g: 1.1 } }], vref: 140, flight: ENDED });
  assert.strictEqual(r.approach.stableAt1000, false); assert.strictEqual(r.approach.stableAt500, false);
  assert.ok(r.approach.problemsAt500.includes("speed high"));
  assert.strictEqual(r.grade.areas.touchdown, 100);
  assert.ok(r.grade.overall < 70, JSON.stringify(r.grade));
  assert.strictEqual(r.procedures.missing.length, 8);
});

test("only the last approach counts after a go-around; go-arounds are counted, not punished", () => {
  const first = []; for (let i = 0; i < 10; i++) first.push({ ...stableSample(i * 2000, 900 - i * 50), gear: "up" });
  const second = []; for (let i = 0; i < 30; i++) second.push(stableSample(200000 + i * 2000, 1000 - i * 30));
  const r = analyze({ samples: [...first, ...second], events: [{ kind: "phase", text: "go_around" }, { t: 260000, kind: "touchdown", data: { fpm: -200, g: 1.2 } }], vref: 140, flight: ENDED });
  assert.strictEqual(r.goArounds, 1); assert.strictEqual(r.approach.stableAt1000, true);
  assert.ok(r.grade.goAroundNote);
});

test("a flight in progress has no grade", () => {
  assert.strictEqual(analyze({ samples: [], events: [], flight: {} }).grade, null);
});

test("logbook records a flight, touchdown and fuel", () => {
  const lb = new Logbook(null);
  lb.start({ orig: "SBGR", dest: "SBRJ", trip: 2500, landing: 4000, ramp: 6800 }, 0);
  lb.set({ block_out: 0, fuel_out: 6700, takeoff: 600000, fuel_off: 6550 });
  lb.touchdown({ onGround: 0, vs: -210, ias: 139 }, 3000000);
  lb.touchdown({ onGround: 1, g: 1.31 }, 3000200);
  lb.touchdown({ onGround: 1, g: 1.18 }, 3001800);
  lb.set({ landing: 3000200, fuel_on: 4150, block_in: 3400000, fuel_in: 4000 });
  lb.event("checklist", "landing", { ok: true }, 2900000);
  const rep = lb.finish(3500000, 140);
  assert.deepStrictEqual(rep.analysis.touchdown, { fpm: -210, g: 1.31, ias: 139 });
  assert.deepStrictEqual(rep.analysis.fuel, { block: 2700, trip: 2400, planTrip: 2500, tripDiff: -100, landing: 4150, planLanding: 4000 });
  assert.deepStrictEqual(rep.analysis.times, { block: 57, air: 40 });
  assert.strictEqual(lb.list()[0].orig, "SBGR");
  assert.strictEqual(typeof lb.list()[0].grade, "number");
});

test("logbook files survive a restart and list newest first", () => {
  const dir = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "logbook-"));
  try {
    const a = new Logbook(dir);
    a.start({ orig: "SBGR", dest: "SBRJ" }, 0); a.sample({ agl: 500, ias: 140, phase: "approach" }, 2500); a.event("checklist", "landing", { ok: true }, 2600); a.finish(3000);
    a.start({ orig: "SBRJ", dest: "SBSP" }, 4000);
    const b = new Logbook(dir); // a new server process reads the same folder
    assert.deepStrictEqual(b.list().map((f) => f.orig), ["SBRJ", "SBGR"]);
    const rep = b.report(1);
    assert.strictEqual(rep.samples.length, 1); assert.strictEqual(rep.samples[0].agl, 500);
    assert.deepStrictEqual(rep.events.map((e) => e.kind), ["checklist"]);
    assert.strictEqual(b.report(99), null);
  } finally { require("node:fs").rmSync(dir, { recursive: true, force: true }); }
});

test("a corrupt flight file does not break the list; a leftover samples file is not reused", () => {
  const fs = require("node:fs"), path = require("node:path");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "logbook-"));
  try {
    const lb = new Logbook(dir);
    lb.start({ orig: "SBGR" }, 0); lb.finish(10);
    lb.start({ orig: "SBRJ" }, 20); lb.finish(30);
    fs.writeFileSync(path.join(dir, "2.json"), "{bad");
    assert.deepStrictEqual(lb.list().map((f) => f.orig), ["SBGR"]);
    assert.strictEqual(lb.report(2), null);
    fs.writeFileSync(path.join(dir, "7.jsonl"), JSON.stringify({ s: 1, t: 1, agl: 1 }) + "\n"); // no 7.json
    assert.strictEqual(lb.start({ orig: "SBSP" }, 40), 8);
    assert.strictEqual(lb.report(8).samples.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("logbook totals by month and CSV export", () => {
  const { totals, csv } = require("../src/lib/debrief.cjs");
  const H = 3600000, t0 = Date.UTC(2026, 10, 30, 22, 0); // 30 Nov 2026 22:00 UTC
  const flights = [
    { id: 1, orig: "SBGR", dest: "SBRJ", block_out: t0, takeoff: t0 + 0.25 * H, landing: t0 + 1.25 * H, block_in: t0 + 1.5 * H, fuel_out: 9000, fuel_in: 6500,
      report: { grade: { overall: 90 }, touchdown: { fpm: -180, g: 1.2 } } },
    { id: 2, orig: "SBRJ", dest: "=cmd", block_out: t0 + 24 * H, takeoff: t0 + 24.2 * H, landing: t0 + 25 * H, block_in: t0 + 25.2 * H,
      report: { grade: { overall: 70 }, touchdown: { fpm: -420, g: 1.5 } } },
    { id: 3, orig: "SBGR", dest: "SBKP", block_out: t0 + 48 * H, block_in: null }, // still flying: not counted
    { id: 4, orig: "SBKP", dest: "SBGR", block_out: t0 + 50 * H, block_in: t0 + 50.5 * H, report: null }, // returned to the gate
  ];
  const utcMonth = (t) => new Date(t).toISOString().slice(0, 7);
  const r = totals(flights, utcMonth);
  assert.deepStrictEqual(r.months.map((m) => [m.month, m.flights, m.blockMin, m.airMin, m.landings, m.avgGrade, m.avgFpm, m.softestFpm]),
    [["2026-12", 2, 102, 48, 1, 70, -420, -420], ["2026-11", 1, 90, 60, 1, 90, -180, -180]]);
  assert.deepStrictEqual([r.total.flights, r.total.blockMin, r.total.landings, r.total.avgGrade, r.total.avgFpm, r.total.softestFpm], [3, 192, 2, 80, -300, -180]);
  assert.deepStrictEqual(totals([]).total, { flights: 0, blockMin: 0, airMin: 0, landings: 0, avgGrade: null, avgFpm: null, softestFpm: null });

  const lines = csv(flights).trimEnd().split("\r\n");
  assert.equal(lines.length, 4, "header and the three finished flights");
  assert.equal(lines[1], "1,SBGR,SBRJ,2026-11-30 22:00,2026-11-30 22:15,2026-11-30 23:15,2026-11-30 23:30,1:30,1:00,2500,-180,1.2,90");
  assert.match(lines[2], /^2,SBRJ,'=cmd,/, "text a spreadsheet would run as a formula is neutralized");
  assert.match(lines[3], /^4,SBKP,SBGR,.*,0:30,,,,,$/);
  const evil = csv([{ id: 9, orig: '=HYPERLINK("http://x","a")', dest: "\t=1+1", block_out: t0, block_in: t0 + H }]).split("\r\n")[1];
  assert.ok(evil.startsWith(`9,"'=HYPERLINK(""http://x"",""a"")",'\t=1+1,`), evil);
});
