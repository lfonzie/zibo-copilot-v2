const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const compat = require("../src/compat.cjs");
const { loadConfig, detectXPlaneDir, deepMerge } = require("../src/config.cjs");
const { pickBackend } = require("../src/voice.cjs");

test("X-Plane version detection", () => {
  assert.equal(compat.majorFromInternal(115500), 11);
  assert.equal(compat.majorFromInternal(120100), 12);
  assert.equal(compat.majorFromInternal(121400), 12);
  assert.equal(compat.majorFromInternal(0), null);
  assert.equal(compat.describeVersion(115500), "11.55");
  assert.equal(compat.describeVersion(120100), "12.01");
  assert.equal(compat.describeVersion(undefined), "unknown");
});

test("profiles exist for every supported version and are valid JSON", () => {
  for (const v of compat.SUPPORTED) {
    const p = compat.loadProfile(v);
    assert.equal(typeof p.datarefs, "object");
    assert.equal(typeof p.commands, "object");
  }
  assert.deepEqual(compat.loadProfile(null), { datarefs: {}, commands: {} });
});

test("profile overrides rename datarefs and commands without changing keys", () => {
  const base = { a: "x/old", b: "x/keep" };
  const prof = { datarefs: { a: "x/new", unknown: "x/ignored" }, commands: { "c/old": "c/new" } };
  const out = compat.applyProfile(base, prof);
  assert.deepEqual(Object.keys(out), Object.keys(base));
  assert.equal(out.a, "x/new");
  assert.equal(out.b, "x/keep");
  assert.equal(compat.mapCommand("c/old", prof), "c/new");
  assert.equal(compat.mapCommand("c/other", prof), "c/other");
});

test("config: defaults, file and environment, in that order", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zc-"));
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, JSON.stringify({ httpPort: 9000, xplane: { dir: "/xp" }, simbrief: { pilotId: "123" } }));
  const cfg = loadConfig({ file, env: { ZC_XP_PORT: "49001", ZC_VOICE: "none" } });
  assert.equal(cfg.httpPort, 9000);
  assert.equal(cfg.xplane.host, "127.0.0.1");
  assert.equal(cfg.xplane.port, 49001);
  assert.equal(cfg.xplane.dir, "/xp");
  assert.equal(cfg.simbrief.pilotId, "123");
  assert.equal(cfg.voice.backend, "none");
  assert.equal(cfg.bindAddress, "127.0.0.1");
});

test("config: X-Plane folder auto-detect prefers 12, then 11", () => {
  const seen = (want) => (p) => p.startsWith(want);
  assert.equal(detectXPlaneDir(seen("C:\\X-Plane 12"), "win32", "C:\\Users\\a"), "C:\\X-Plane 12");
  assert.equal(detectXPlaneDir(seen("C:\\X-Plane 11"), "win32", "C:\\Users\\a"), "C:\\X-Plane 11");
  assert.equal(detectXPlaneDir(() => false, "linux", "/home/a"), "");
  assert.deepEqual(deepMerge({ a: { b: 1, c: 2 } }, { a: { c: 3 } }), { a: { b: 1, c: 3 } });
});

test("voice backend per platform", () => {
  assert.equal(pickBackend("auto", "win32"), "windows");
  assert.equal(pickBackend("auto", "darwin"), "macos");
  assert.equal(pickBackend("auto", "linux", () => true), "linux");
  assert.equal(pickBackend("auto", "linux", () => false), "browser");
  assert.equal(pickBackend("none", "win32"), "none");
});

test("no personal data or machine-specific paths in the code", () => {
  const root = path.join(__dirname, "..");
  const dir = (d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.(cjs|ps1|lua|cmd|command|sh|html)$/.test(f)).map((f) => d === "." ? f : `${d}/${f}`);
  const files = [".", "src", "src/lib", "public", "tools", "tools/xp11-navdata", "scripts/windows", "scripts/unix", "aircraft/xlua/copilot_cdu"].flatMap(dir)
    .filter((f) => f !== "src/config.cjs"); // config.cjs lists the usual install folders for auto-detect on purpose
  for (const f of files) {
    const s = fs.readFileSync(path.join(root, f), "utf8");
    assert.doesNotMatch(s, /C:\\+Users\\+|\/Users\/[a-z]|\/home\/[a-z]|AppData\\+Local\\+Temp/i, `${f}: personal machine path`);
    assert.doesNotMatch(s, /userid=\d|(pilot|simbrief)_?id\s*[:=]\s*["']?\d/i, `${f}: hard-coded SimBrief Pilot ID (use config.json)`);
    assert.doesNotMatch(s, /C:\\\\X-Plane 11"/, f);
    assert.doesNotMatch(s, /C:\\\\X-Plane 1[12]\\\\/, `${f}: fixed X-Plane folder (use config.json)`);
  }
  for (const f of ["config.example.json", "src/config.cjs"]) assert.match(fs.readFileSync(path.join(root, f), "utf8"), /pilotId"?:\s*""/, `${f}: Pilot ID must ship empty`);
  assert.ok(!fs.existsSync(path.join(root, "tools", "simbrief-usuario.txt")));
});

test("simulator transport: udp by default, web API from config or env", () => {
  const { loadConfig } = require("../src/config.cjs");
  const none = () => false;
  const d = loadConfig({ file: "/nonexistent/config.json", env: {}, exists: none });
  assert.equal(d.xplane.transport, "udp"); assert.equal(d.xplane.webApiPort, 8086); assert.equal(d.xplane.port, 49000);
  const e = loadConfig({ file: "/nonexistent/config.json", env: { ZC_XP_TRANSPORT: "webapi", ZC_XP_WEBAPI_PORT: "8087" }, exists: none });
  assert.equal(e.xplane.transport, "webapi"); assert.equal(e.xplane.webApiPort, 8087); assert.equal(e.xplane.port, 49000, "other xplane settings kept");
});
