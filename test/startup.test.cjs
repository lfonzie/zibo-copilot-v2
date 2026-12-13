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
