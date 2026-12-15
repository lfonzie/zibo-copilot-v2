// The server starts with its default settings (no test-only switches) and serves an empty logbook.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

test("server starts with the default logbook folder", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copilot-start-"));
  const port = 19300 + Math.floor(Math.random() * 500);
  let err = "";
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.cjs")], {
    env: { ...process.env, ZC_HTTP_PORT: String(port), ZC_XP_PORT: "1", ZC_VOICE: "none", ZC_FLIGHTS_DIR: tmp, ZC_CACHE_DIR: path.join(tmp, "cache"), ZC_ACCESS_FILE: path.join(tmp, "access.txt"), ZC_XP_DIR: tmp },
    stdio: ["ignore", "ignore", "pipe"] });
  srv.stderr.on("data", (d) => { err += d; });
  t.after(() => { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });
  let flights = null;
  for (let i = 0; i < 50 && !flights; i++) {
    try { flights = await (await fetch(`http://127.0.0.1:${port}/api/flights`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  assert.deepStrictEqual(flights, [], err);
  assert.ok(fs.existsSync(path.join(tmp, "logbook")));
});

test("settings from the app are saved in the config file, only from this PC", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copilot-set-"));
  const xp = path.join(tmp, "X-Plane 12"); fs.mkdirSync(path.join(xp, "Resources"), { recursive: true });
  const file = path.join(tmp, "config.json");
  const port = 19800 + Math.floor(Math.random() * 500);
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.cjs")], {
    env: { ...process.env, ZC_CONFIG_FILE: file, ZC_HTTP_PORT: String(port), ZC_XP_PORT: "1", ZC_VOICE: "none", ZC_FLIGHTS_DIR: tmp, ZC_CACHE_DIR: path.join(tmp, "cache"), ZC_ACCESS_FILE: path.join(tmp, "access.txt"), ZC_XP_DIR: tmp, ZC_SUPERVISED: "" },
    stdio: ["ignore", "ignore", "ignore"] });
  t.after(() => { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}/api/settings`;
  let s = null;
  for (let i = 0; i < 50 && !s; i++) { try { s = await (await fetch(base)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
  assert.equal(s.firstRun, true); assert.equal(s.supervised, false); assert.equal(s.pilotId, "");
  const send = (b, headers = {}) => fetch(base, { method: "POST", body: JSON.stringify(b), headers });
  assert.equal((await send({ pilotId: "x1" })).status, 400);
  assert.equal((await send({ xplaneDir: path.join(tmp, "nothing") })).status, 400);
  assert.equal((await send({}, { origin: "http://example.com" })).status, 403, "other web pages cannot change settings");
  const r = await (await send({ pilotId: "123", xplaneDir: xp, phoneAccess: false })).json();
  assert.equal(r.ok, true); assert.equal(r.restart, false, "not restarted when run without the start scripts");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { simbrief: { pilotId: "123" }, xplane: { dir: xp } });
  assert.equal((await (await fetch(base)).json()).firstRun, false);
});
