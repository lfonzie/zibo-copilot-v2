// End-to-end: the real server.cjs against the fake X-Plane (no sim, no voice).
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { startFakeXPlane } = require("./fake-xplane.cjs");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BARO = "laminar/B738/EFIS/baro_sel_in_hg_pilot", STD = "laminar/B738/EFIS/baro_set_std_pilot";

test("copilot server against a fake X-Plane", async (t) => {
  const sim = await startFakeXPlane({
    values: { [BARO]: 29.92, [STD]: 1, "sim/flightmodel/failures/onground_any": 1, "sim/cockpit2/controls/parking_brake_ratio": 0 },
    // the Zibo STD buttons toggle standard on both sides
    commands: { "laminar/B738/EFIS_control/capt/push_button/std_press": (v) => { v[STD] = v[STD] >= 1 ? 0 : 1; } },
  });
  const port = 18790 + Math.floor(Math.random() * 500);
  const accessFile = path.join(require("node:os").tmpdir(), `copilot-acesso-${process.pid}.txt`);
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.cjs")], { env: { ...process.env, ZC_HTTP_PORT: String(port), ZC_XP_PORT: String(sim.port), ZC_VOICE: "none", ZC_ACCESS_FILE: accessFile, ZC_XP_DIR: require("node:os").tmpdir() }, stdio: "ignore" });
  t.after(() => { srv.kill(); sim.close(); require("node:fs").rmSync(accessFile, { force: true }); });
  const spoken = async () => { // the "say" events from one frame of the app stream
    const ac = new AbortController(), r = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ac.signal });
    const reader = r.body.getReader(); let buf = "";
    while (!buf.includes("\n\n")) buf += new TextDecoder().decode((await reader.read()).value);
    ac.abort(); return JSON.parse(buf.slice(buf.indexOf("data: ") + 6, buf.indexOf("\n\n"))).events.filter((e) => e.kind === "say").map((e) => e.text);
  };
  const cmd = async (text) => (await fetch(`http://127.0.0.1:${port}/api/cmd`, { method: "POST", body: JSON.stringify({ text }) })).json();
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/lists`)).ok) break; } catch {} await wait(100); }
  await wait(800); // subscriptions go out paced; wait for the first data

  await t.test("altimeter 2992 sets 29.92 and leaves standard", async () => {
    sim.values[BARO] = 30.10;
    const r = await cmd("altimeter two nine nine two");
    assert.deepStrictEqual(r, { ok: true, text: "Altimeter 29.92 set" });
    assert.ok(Math.abs(sim.values[BARO] - 29.92) < 0.001);
    assert.strictEqual(sim.values[STD], 0);
  });

  await t.test("QNH 1013 readback in hPa", async () => {
    const r = await cmd("qnh 1013");
    assert.deepStrictEqual(r, { ok: true, text: "QNH 1013 set" });
    assert.ok(Math.abs(sim.values[BARO] - 29.914) < 0.001);
  });

  await t.test("parking brake is confirmed by the sim value", async () => {
    assert.deepStrictEqual(await cmd("parking brake set"), { ok: true, text: "Parking brake set" });
    assert.strictEqual(sim.values["sim/cockpit2/controls/parking_brake_ratio"], 1);
  });

  await t.test("a write the sim ignores is not confirmed", async () => {
    // the fake keeps answering the old value, as when a plugin overwrites the dataref
    const ref = "laminar/B738/pfd/dh_pilot"; sim.values[ref] = 200; sim.readonly.add(ref);
    const orig = sim.received.dref.length;
    const r = await cmd("minimums 650"); sim.readonly.delete(ref);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.text, "Minimums not confirmed");
    assert.ok(sim.received.dref.length > orig);
  });

  await t.test("landing checklist reads the real gear legs and flap surface", async () => {
    const v = sim.values; const check = async () => (await (await fetch(`http://127.0.0.1:${port}/api/checklist?name=landing`)).json()).items;
    Object.assign(v, { "laminar/B738/controls/gear_handle_down": 1, "laminar/B738/flt_ctrls/flap_lever": 7 / 8,
      "sim/aircraft/parts/acf_gear_deploy[0]": 1, "sim/aircraft/parts/acf_gear_deploy[1]": 0.4, "sim/aircraft/parts/acf_gear_deploy[2]": 1,
      "sim/flightmodel2/wing/flap1_deg[0]": 22 });
    await wait(400);
    let items = await check();
    assert.deepStrictEqual(items.find((x) => x.item === "Landing gear"), { item: "Landing gear", ok: false, text: "In transit" });
    assert.deepStrictEqual(items.find((x) => x.item === "Flaps"), { item: "Flaps", ok: false, text: "30, in transit" });
    Object.assign(v, { "sim/aircraft/parts/acf_gear_deploy[1]": 1, "sim/flightmodel2/wing/flap1_deg[0]": 30 });
    await wait(400);
    items = await check();
    assert.deepStrictEqual(items.find((x) => x.item === "Landing gear"), { item: "Landing gear", ok: true, text: "Down, three green" });
    assert.deepStrictEqual(items.find((x) => x.item === "Flaps"), { item: "Flaps", ok: true, text: "30, green light" });
  });

  await t.test("the stream carries the FMA with armed modes", async () => {
    Object.assign(sim.values, { "laminar/B738/autopilot/pfd_spd_mode": 3, "laminar/B738/autopilot/pfd_hdg_mode": 3, "laminar/B738/autopilot/pfd_hdg_mode_arm": 1,
      "laminar/B738/autopilot/pfd_alt_mode": 4, "laminar/B738/autopilot/pfd_alt_mode_arm": 1, "laminar/B738/autopilot/cmd_a_status": 1 });
    await wait(400);
    const ctrl = new AbortController(), r = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ctrl.signal });
    const reader = r.body.getReader(); let txt = "";
    while (!txt.includes("\n\n")) txt += new TextDecoder().decode((await reader.read()).value);
    ctrl.abort();
    const s = JSON.parse(txt.slice(txt.indexOf("data: ") + 6, txt.indexOf("\n\n")));
    assert.deepStrictEqual(s.fma, { thrust: "MCP SPD", roll: "LNAV", rollArm: "VOR/LOC", pitch: "ALT HOLD", pitchArm: "G/S", ap: "CMD" });
  });

  await t.test("cancel stops a checklist and drops the command waiting behind it", async () => {
    const list = cmd("before start checklist");
    await wait(300);
    const waiting = cmd("parking brake release");
    await wait(700);
    assert.deepStrictEqual(await cmd("cancel"), { ok: true, text: "Cancelled" });
    const res = await list;
    assert.strictEqual(res.text, "before start checklist cancelled"); assert.strictEqual(res.cancelled, true);
    assert.ok(res.results.length < 7, `stopped after ${res.results.length} items`);
    assert.deepStrictEqual(await waiting, { ok: false, text: "Cancelled", cancelled: true });
    const said = await spoken();
    assert.strictEqual(said.filter((x) => x === "before start checklist cancelled").length, 1, said.join(" | "));
    assert.strictEqual(said.filter((x) => x === "Cancelled").length, 1, said.join(" | "));
    assert.deepStrictEqual(await cmd("cancel"), { ok: false, text: "Nothing to cancel" });
    assert.deepStrictEqual(await cmd("parking brake release"), { ok: true, text: "Parking brake released" });
  });

  await t.test("commands sent together run one after the other", async () => {
    const [a, b] = await Promise.all([cmd("parking brake set"), cmd("qnh 1020")]);
    assert.deepStrictEqual(a, { ok: true, text: "Parking brake set" });
    assert.deepStrictEqual(b, { ok: true, text: "QNH 1020 set" });
  });

  await t.test("another web page cannot send commands; pairing sets the cookie", async () => {
    const before = sim.received.dref.length + sim.received.cmnd.length;
    const evil = await fetch(`http://127.0.0.1:${port}/api/cmd`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ text: "parking brake release" }) });
    assert.strictEqual(evil.status, 403);
    assert.strictEqual(sim.received.dref.length + sim.received.cmnd.length, before);
    const code = require("node:fs").readFileSync(accessFile, "utf8").trim();
    assert.strictEqual((await fetch(`http://127.0.0.1:${port}/pair?code=nope`, { redirect: "manual" })).status, 401);
    const ok = await fetch(`http://127.0.0.1:${port}/pair?code=${code}`, { redirect: "manual" });
    assert.strictEqual(ok.status, 302); assert.match(ok.headers.get("set-cookie"), /^copilot_pair=[a-f0-9]{32}; .*HttpOnly; SameSite=Strict/);
    const links = await (await fetch(`http://127.0.0.1:${port}/api/pairing`)).json();
    assert.ok(Array.isArray(links.urls));
  });

  await t.test("no command goes out when the sim stops answering", async () => {
    sim.setSilent(true); await wait(2500);
    const before = sim.received.dref.length + sim.received.cmnd.length;
    const r = await cmd("speed 250");
    assert.deepStrictEqual(r, { ok: false, text: "Unable, no data from the simulator" });
    const mcp = await fetch(`http://127.0.0.1:${port}/api/mcp`, { method: "POST", body: JSON.stringify({ action: "lnav_press" }) });
    assert.strictEqual(mcp.status, 503);
    assert.strictEqual(sim.received.dref.length + sim.received.cmnd.length, before);
    sim.setSilent(false);
  });
});
