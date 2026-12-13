// Flight debrief: records each flight in a local logbook (plain JSON files) and analyses it.
// The grade looks at the whole flight (procedures, approach stability, speed control, configuration, touchdown),
// not only at how soft the landing was.


// ---------- analysis (pure) ----------
// samples: [{t, agl, ias, vs, flaps, gear, phase, ...}], events: [{t, kind, text, data}], vref (kt)
function stableAt(s, vref) {
  const p = [];
  if (s.gear !== "down") p.push("gear");
  if (!(s.flaps === 30 || s.flaps === 40)) p.push("flaps");
  if (vref > 80 && (s.ias > vref + 20 || s.ias < vref - 5)) p.push(s.ias > vref + 20 ? "speed high" : "speed low");
  if (s.vs < -1000) p.push("sink rate");
  return p;
}

const EXPECTED_CHECKLISTS = ["before start", "before taxi", "before takeoff", "after takeoff", "descent", "approach", "landing", "shutdown"];

function analyze({ samples = [], events = [], vref = 0, flight = {} }) {
  const r = { approach: null, touchdown: null, speed: null, config: null, procedures: null, fuel: null, times: null, goArounds: 0, grade: null };
  r.goArounds = events.filter((e) => e.kind === "phase" && e.text === "go_around").length;

  // final approach: last descent below 1000 ft AGL before the touchdown
  const td = events.filter((e) => e.kind === "touchdown").pop();
  const final = samples.filter((s) => s.agl <= 1000 && s.agl > 30 && (s.phase === "approach" || s.phase === "landing") && (!td || s.t <= td.t));
  if (final.length) {
    const lastStart = final.reduce((acc, s, i) => (i && s.t - final[i - 1].t > 60000 ? i : acc), 0); // after a go-around, the last approach only
    const fa = final.slice(lastStart);
    const at = (ft) => fa.find((s) => s.agl <= ft);
    const s1000 = at(1000), s500 = at(500);
    const unstable = fa.filter((s) => stableAt(s, vref).length);
    r.approach = {
      stableAt1000: s1000 ? !stableAt(s1000, vref).length : null, stableAt500: s500 ? !stableAt(s500, vref).length : null,
      problemsAt500: s500 ? stableAt(s500, vref) : [], unstablePct: Math.round((100 * unstable.length) / fa.length),
      maxSink: Math.round(Math.min(...fa.map((s) => s.vs))),
    };
    if (vref > 80) {
      const dev = fa.map((s) => s.ias - vref);
      r.speed = { vref, maxAbove: Math.round(Math.max(...dev)), maxBelow: Math.round(Math.min(...dev)), meanDev: Math.round(dev.reduce((a, b) => a + b, 0) / dev.length) };
    }
  }
  if (td) r.touchdown = { fpm: Math.round(td.data?.fpm ?? 0), g: Number((td.data?.g ?? 0).toFixed(2)), ias: Math.round(td.data?.ias ?? 0) };
  const overspeed = events.filter((e) => e.kind === "warning" && /overspeed/i.test(e.text)).length;
  const configWarn = events.filter((e) => e.kind === "warning" && /gear not down|speedbrake not armed|autobrake not set/i.test(e.text)).map((e) => e.text);
  r.config = { flapOverspeeds: overspeed, warnings: configWarn };
  const done = new Map();
  for (const e of events.filter((x) => x.kind === "checklist")) done.set(e.text, done.get(e.text) || (e.data?.ok ?? false));
  r.procedures = { done: EXPECTED_CHECKLISTS.filter((n) => done.has(n)), complete: EXPECTED_CHECKLISTS.filter((n) => done.get(n) === true), missing: EXPECTED_CHECKLISTS.filter((n) => !done.has(n)) };
  const f = flight;
  if (f.fuel_out != null && f.fuel_in != null) {
    const used = f.fuel_out - f.fuel_in, trip = f.fuel_off != null && f.fuel_on != null ? f.fuel_off - f.fuel_on : null;
    r.fuel = { block: Math.round(used), trip: trip == null ? null : Math.round(trip), planTrip: f.plan_trip ? Math.round(f.plan_trip) : null,
      tripDiff: trip != null && f.plan_trip ? Math.round(trip - f.plan_trip) : null, landing: f.fuel_on != null ? Math.round(f.fuel_on) : null, planLanding: f.plan_landing ? Math.round(f.plan_landing) : null };
  }
  if (f.block_out != null && f.block_in != null) r.times = { block: Math.round((f.block_in - f.block_out) / 60000), air: f.takeoff != null && f.landing != null ? Math.round((f.landing - f.takeoff) / 60000) : null };
  // a flight in progress gets no grade: procedures and landing are not done yet
  r.grade = flight.ended || flight.block_in != null ? grade(r) : null;
  return r;
}

// Each area 0..100; the overall grade is the weighted mean of the areas that have data
function grade(r) {
  const areas = {};
  if (r.procedures) areas.procedures = Math.round((100 * (r.procedures.complete.length + 0.5 * (r.procedures.done.length - r.procedures.complete.length))) / EXPECTED_CHECKLISTS.length);
  if (r.approach) areas.approach = Math.max(0, (r.approach.stableAt1000 === false ? 70 : 100) - (r.approach.stableAt500 === false ? 60 : 0) - Math.min(30, r.approach.unstablePct / 2));
  if (r.speed) areas.speed = Math.max(0, 100 - 4 * Math.max(0, r.speed.maxAbove - 10) - 8 * Math.max(0, -r.speed.maxBelow - 5));
  if (r.config) areas.configuration = Math.max(0, 100 - 25 * r.config.flapOverspeeds - 20 * r.config.warnings.length);
  if (r.touchdown) { const v = Math.abs(r.touchdown.fpm), g = r.touchdown.g; areas.touchdown = v < 60 ? 85 : v <= 360 ? 100 : v <= 600 ? 70 : 30; if (g > 1.8) areas.touchdown = Math.min(areas.touchdown, 40); }
  const w = { procedures: 0.25, approach: 0.3, speed: 0.15, configuration: 0.15, touchdown: 0.15 };
  const keys = Object.keys(areas); if (!keys.length) return null;
  const total = keys.reduce((a, k) => a + areas[k] * w[k], 0) / keys.reduce((a, k) => a + w[k], 0);
  for (const k of keys) areas[k] = Math.round(areas[k]);
  return { overall: Math.round(total), areas, goAroundNote: r.goArounds ? "A go-around is a good decision when the approach is not stable; it does not lower the grade." : null };
}

// ---------- logbook ----------
// Plain files, Node standard library only (works on every supported Node version):
//   <dir>/<id>.json   the flight record (times, fuel, plan, final report)
//   <dir>/<id>.jsonl  one line per sample or event, appended during the flight
// dir null = kept in memory only (tests).
const fs = require("node:fs");
const path = require("node:path");

class Logbook {
  constructor(dir) {
    this.dir = dir; this.mem = new Map(); // id -> { flight, lines } when dir is null
    if (dir) fs.mkdirSync(dir, { recursive: true });
    this.id = null; this.flight = null; this.lastSample = 0; this.air = null; this.maxG = 0;
  }
  ids() {
    if (!this.dir) return [...this.mem.keys()];
    return [...new Set(fs.readdirSync(this.dir).map((f) => f.match(/^(\d+)\.jsonl?$/)).filter(Boolean).map((m) => Number(m[1])))];
  }
  save() {
    if (!this.dir) { this.mem.get(this.id).flight = { ...this.flight }; return; }
    const f = path.join(this.dir, `${this.id}.json`);
    fs.writeFileSync(f + ".tmp", JSON.stringify(this.flight)); fs.renameSync(f + ".tmp", f); // never a half-written file
  }
  append(line) {
    if (!this.dir) { this.mem.get(this.id).lines.push(line); return; }
    fs.appendFileSync(path.join(this.dir, `${this.id}.jsonl`), JSON.stringify(line) + "\n");
  }
  start(plan = {}, now = Date.now()) {
    this.id = Math.max(0, ...this.ids()) + 1;
    this.flight = { id: this.id, started: now, ended: null, orig: plan.orig ?? null, dest: plan.dest ?? null, route: plan.route ?? null,
      airac: plan.airac ?? null, cruise: plan.cruise ?? null, block_out: null, takeoff: null, landing: null, block_in: null,
      fuel_out: null, fuel_off: null, fuel_on: null, fuel_in: null, plan_ramp: plan.ramp ?? null, plan_trip: plan.trip ?? null,
      plan_landing: plan.landing ?? null, plan_profile: plan.profile ?? null, report: null };
    if (!this.dir) this.mem.set(this.id, { flight: null, lines: [] });
    else fs.writeFileSync(path.join(this.dir, `${this.id}.jsonl`), ""); // a leftover file with this id is not inherited
    this.save(); return this.id;
  }
  get current() { return this.flight; }
  event(kind, text, data = null, now = Date.now()) { if (this.id) this.append({ e: 1, t: now, kind, text, data }); }
  set(fields) { if (!this.id) return; Object.assign(this.flight, fields); this.save(); }
  sample(s, now = Date.now(), every = 2000) {
    if (!this.id || now - this.lastSample < every) return; this.lastSample = now;
    const { lat = null, lon = null, alt = null, agl = null, ias = null, gs = null, vs = null, n1 = null, flaps = null, gear = null, phase = null, fuel = null } = s;
    this.append({ s: 1, t: now, lat, lon, alt, agl, ias, gs, vs, n1, flaps, gear, phase, fuel });
  }
  // touchdown: call every tick; on the air->ground edge it stores the sink rate just before contact and the peak G
  touchdown(s, now = Date.now()) {
    if (!this.id) return;
    if (!s.onGround) { this.air = { fpm: s.vs, ias: s.ias }; this.tdAt = null; return; }
    if (this.air && !this.tdAt) { this.tdAt = now; this.maxG = s.g ?? 0; this.tdData = { fpm: this.air.fpm, ias: this.air.ias }; this.air = null; }
    if (this.tdAt) {
      this.maxG = Math.max(this.maxG, s.g ?? 0);
      if (now - this.tdAt > 1500 && this.tdData) { this.event("touchdown", "Touchdown", { ...this.tdData, g: this.maxG }, this.tdAt); this.tdData = null; }
    }
  }
  finish(now = Date.now(), vref = 0) {
    if (!this.id) return null;
    this.set({ ended: now });
    const rep = this.report(this.id, vref);
    this.set({ report: rep.analysis });
    const id = this.id; this.id = null; this.flight = null; return { id, ...rep };
  }
  // The flight record only (cheap: the list never reads the samples). null when missing or unreadable.
  readFlight(id) {
    if (!this.dir) return this.mem.get(id)?.flight ?? null;
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, `${id}.json`), "utf8")); } catch { return null; }
  }
  read(id) {
    if (!this.dir) { const m = this.mem.get(id); return m ? { flight: m.flight, lines: m.lines } : null; }
    const flight = this.readFlight(id);
    if (!flight) return null;
    let lines = [];
    try { lines = fs.readFileSync(path.join(this.dir, `${id}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch {}
    return { flight, lines };
  }
  report(id, vref = 0) {
    const r = this.read(Number(id));
    if (!r || !r.flight) return null;
    const samples = r.lines.filter((l) => l.s).map(({ s, ...x }) => x);
    const events = r.lines.filter((l) => l.e).map(({ e, ...x }) => x);
    const v = vref || Number(events.filter((e) => e.kind === "vref").pop()?.text) || 0;
    return { flight: { ...r.flight, report: undefined }, samples, events, analysis: analyze({ samples, events, vref: v, flight: r.flight }) };
  }
  list(limit = 50) {
    return this.ids().sort((a, b) => b - a).slice(0, limit).map((id) => this.readFlight(id)).filter(Boolean)
      .map(({ id, started, ended, orig, dest, block_out, block_in, report }) => ({ id, started, ended, orig, dest, block_out, block_in, grade: report?.grade?.overall ?? null }));
  }
}

module.exports = { Logbook, analyze, grade, stableAt, EXPECTED_CHECKLISTS };
