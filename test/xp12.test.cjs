// The real server with xplane.transport "webapi" against a fake X-Plane 12 web API
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path"), os = require("node:os"), fs = require("node:fs");
const { spawn } = require("node:child_process");
const { startFakeXPlane12 } = require("./fake-xplane12.cjs");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BARO = "laminar/B738/EFIS/baro_sel_in_hg_pilot", STD = "laminar/B738/EFIS/baro_set_std_pilot";

test("copilot server on the X-Plane 12 web API", { skip: typeof WebSocket !== "function" && "needs Node 22+ (built-in WebSocket)" }, async (t) => {
  const sim = await startFakeXPlane12({
    datarefs: {
      [BARO]: { type: "float", value: 30.1 }, [STD]: { type: "int", value: 1 }, "laminar/B738/EFIS/baro_sel_in_hg_copilot": { type: "float", value: 30.1 },
      "sim/flightmodel/position/latitude": { type: "double", value: -23.43 }, "sim/flightmodel/position/longitude": { type: "double", value: -46.47 },
      "sim/flightmodel/failures/onground_any": { type: "int", value: 1 },
      "sim/flightmodel/engine/ENGN_N1_": { type: "float_array", value: [21.5, 22.5, 0, 0, 0, 0, 0, 0] },
      "laminar/B738/fmc1/Line00_L": { type: "data", value: "      IDENT" },
      "laminar/B738/fmc1/Line_entry": { type: "data", value: "SCRATCH" }, // last CDU line: its lookup batch holds unknown names
    },
    commands: { "laminar/B738/EFIS_control/capt/push_button/std_press": ({ value, set }) => set(STD, value(STD) >= 1 ? 0 : 1), "laminar/B738/EFIS_control/fo/push_button/std_press": () => {} },
  });
  const port = 19300 + Math.floor(Math.random() * 400), acc = path.join(os.tmpdir(), `xp12-acc-${process.pid}.txt`);
  const cache = path.join(os.tmpdir(), `xp12-cache-${process.pid}`);
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.cjs")], { env: { ...process.env, ZC_XP_TRANSPORT: "webapi", ZC_XP_WEBAPI_PORT: String(sim.port), ZC_HTTP_PORT: String(port),
    ZC_VOICE: "none", ZC_LOGBOOK_DIR: ":memory:", ZC_ACCESS_FILE: acc, ZC_CACHE_DIR: cache, ZC_XP_DIR: os.tmpdir() }, stdio: "ignore" });
  t.after(() => { srv.kill(); sim.close(); fs.rmSync(acc, { force: true }); fs.rmSync(cache, { recursive: true, force: true }); });
  const stream = async () => {
    const ctrl = new AbortController(), r = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ctrl.signal }); const rd = r.body.getReader(); let s = "";
    while (!s.includes("\n\n")) s += new TextDecoder().decode((await rd.read()).value); ctrl.abort(); return JSON.parse(s.slice(s.indexOf("data: ") + 6, s.indexOf("\n\n")));
  };
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/lists`)).ok) break; } catch {} await wait(100); }
  await wait(1500);

  await t.test("values arrive: scalars, array elements and the CDU string", async () => {
    const s = await stream();
    assert.strictEqual(s.connected, true);
    assert.ok(Math.abs(s.baro - 30.1) < 1e-6); assert.strictEqual(s.n1L, 21.5); assert.strictEqual(s.n1R, 22.5);
    assert.strictEqual(s.cdu.Line00_L, "      IDENT             ");
    // most datarefs of the server are unknown to this fake: the failed batches were retried name by name
    assert.ok(sim.lookups.failed > 0); assert.strictEqual(s.cdu.Line_entry, "SCRATCH                 ");
  });

  await t.test("commands and dataref writes go through the WebSocket and are confirmed by the readback", async () => {
    const r = await (await fetch(`http://127.0.0.1:${port}/api/cmd`, { method: "POST", body: JSON.stringify({ text: "altimeter 2992" }) })).json();
    assert.deepStrictEqual(r, { ok: true, text: "Altimeter 29.92 set" });
    assert.ok(Math.abs(sim.value(BARO) - 29.92) < 1e-6);
    assert.strictEqual(sim.value(STD), 0);
    assert.ok(sim.received.cmd.includes("laminar/B738/EFIS_control/capt/push_button/std_press"));
  });
});
