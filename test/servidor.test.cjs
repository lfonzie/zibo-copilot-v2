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
    values: { [BARO]: 29.92, [STD]: 1, "sim/flightmodel/position/latitude": -23.43, "sim/flightmodel/position/longitude": -46.47, "sim/flightmodel/failures/onground_any": 1, "sim/cockpit2/controls/parking_brake_ratio": 0 },
    // the Zibo STD buttons toggle standard on both sides
    commands: {
      "laminar/B738/EFIS_control/capt/push_button/std_press": (v) => { v[STD] = v[STD] >= 1 ? 0 : 1; },
      // overhead as the Zibo moves it (toggles, three-position switches, clockwise knobs)
      ...Object.fromEntries([["capt_probes_pos", "toggle_switch/capt_probes_pos"], ["fo_probes_pos", "toggle_switch/fo_probes_pos"],
        ["window_heat_l_fwd", "ice/window_heat_l_fwd_pos"], ["window_heat_l_side", "ice/window_heat_l_side_pos"], ["window_heat_r_fwd", "ice/window_heat_r_fwd_pos"], ["window_heat_r_side", "ice/window_heat_r_side_pos"]]
        .map(([c, d]) => [`laminar/B738/toggle_switch/${c}`, (v) => { const k = `laminar/B738/${d}`; v[k] = v[k] >= 0.5 ? 0 : 1; }])),
      // the pack and isolation switches: "dn" increases here, so the copilot has to find the direction
      "laminar/B738/toggle_switch/iso_valve_dn": (v) => { const k = "laminar/B738/air/isolation_valve_pos"; v[k] = Math.min(2, (v[k] ?? 0) + 1); },
      "laminar/B738/toggle_switch/iso_valve_up": (v) => { const k = "laminar/B738/air/isolation_valve_pos"; v[k] = Math.max(0, (v[k] ?? 0) - 1); },
      ...Object.fromEntries(["l", "r"].flatMap((s) => [[`laminar/B738/toggle_switch/${s}_pack_dn`, (v) => { const k = `laminar/B738/air/${s}_pack_pos`; v[k] = Math.min(2, (v[k] ?? 0) + 1); }],
        [`laminar/B738/toggle_switch/${s}_pack_up`, (v) => { const k = `laminar/B738/air/${s}_pack_pos`; v[k] = Math.max(0, (v[k] ?? 0) - 1); }]])),
      ...Object.fromEntries(["1", "2"].flatMap((n) => [[`laminar/B738/knob/eng${n}_start_right`, (v) => { const k = `laminar/B738/engine/starter${n}_pos`; v[k] = Math.min(3, (v[k] ?? 1) + 1); }],
        [`laminar/B738/knob/eng${n}_start_left`, (v) => { const k = `laminar/B738/engine/starter${n}_pos`; v[k] = Math.max(0, (v[k] ?? 1) - 1); }]])),
      ...Object.fromEntries([["L", "left"], ["R", "right"]].flatMap(([s, w]) => [[`laminar/B738/toggle_switch/irs_${s}_right`, (v) => { const k = `laminar/B738/toggle_switch/irs_${w}`; v[k] = Math.min(3, (v[k] ?? 0) + 1); }],
        [`laminar/B738/toggle_switch/irs_${s}_left`, (v) => { const k = `laminar/B738/toggle_switch/irs_${w}`; v[k] = Math.max(0, (v[k] ?? 0) - 1); }]])),
    },
  });
  const port = 18790 + Math.floor(Math.random() * 500);
  const accessFile = path.join(require("node:os").tmpdir(), `copilot-acesso-${process.pid}.txt`);
  // a saved SimBrief plan (what the server keeps after "Load latest plan"), so the EFB can be tested offline
  const routeFile = path.join(require("node:os").tmpdir(), `copilot-route-${process.pid}.json`);
  require("node:fs").writeFileSync(routeFile, JSON.stringify({ name: "SBGRSBRJ", orig: "SBGR", dest: "SBRJ", cruise: "24000", fuel: { units: "kgs", ramp: "6800" },
    briefing: { origRwy: "09L", destRwy: "20L", alternate: "SBGL", procedures: ["UTRAP1A"], enrouteSec: 2700 },
    points: [{ id: "SBGR", lat: -23.43, lon: -46.47, alt: 2459, nm: 0, fuel: 6500 }, { id: "MID", lat: -23.2, lon: -45.0, alt: 24000, nm: 82, fuel: 5300 }, { id: "SBRJ", lat: -22.91, lon: -43.16, alt: 11, nm: 185, fuel: 4100 }] }));
  // an X-Plane folder with an empty Zibo (b738.acf), so the helper install test never touches a real one
  const xpDir = path.join(require("node:os").tmpdir(), `copilot-xp-${process.pid}`);
  require("node:fs").mkdirSync(path.join(xpDir, "Aircraft", "B737-800X", "plugins", "xlua", "scripts", "B738.a_fms"), { recursive: true }); require("node:fs").writeFileSync(path.join(xpDir, "Aircraft", "B737-800X", "b738.acf"), "");
  t.after(() => require("node:fs").rmSync(xpDir, { recursive: true, force: true }));
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.cjs")], { env: { ...process.env, ZC_HTTP_PORT: String(port), ZC_XP_PORT: String(sim.port), ZC_VOICE: "none", ZC_ACCESS_FILE: accessFile, ZC_FO_CALLOUTS: "auto", ZC_LOGBOOK_DIR: ":memory:", ZC_CACHE_DIR: path.join(require("node:os").tmpdir(), `copilot-cache-${process.pid}`), ZC_XP_DIR: xpDir, ZC_ROUTE_FILE: routeFile }, stdio: "ignore" });
  t.after(() => { srv.kill(); sim.close(); for (const f of [accessFile, routeFile]) require("node:fs").rmSync(f, { force: true }); require("node:fs").rmSync(path.join(require("node:os").tmpdir(), `copilot-cache-${process.pid}`), { recursive: true, force: true }); });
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

  await t.test("cancel stops a checklist; other commands are refused while it runs", async () => {
    const list = cmd("before start checklist");
    await wait(300);
    assert.deepStrictEqual(await cmd("parking brake release"), { ok: false, text: "Unable, checklist in progress", busy: true });
    await wait(700);
    assert.deepStrictEqual(await cmd("cancel"), { ok: true, text: "Cancelled" });
    const res = await list;
    assert.strictEqual(res.text, "before start checklist cancelled"); assert.strictEqual(res.cancelled, true);
    assert.ok(res.results.length < 7, `stopped after ${res.results.length} items`);
    const said = await spoken();
    assert.strictEqual(said.filter((x) => x === "before start checklist cancelled").length, 1, said.join(" | "));
    // the checklist's own "... cancelled" is the confirmation; no extra "Cancelled" on top of it
    assert.strictEqual(said.filter((x) => x === "Cancelled").length, 0, said.join(" | "));
    assert.deepStrictEqual(await cmd("cancel"), { ok: false, text: "Nothing to cancel" });
    assert.deepStrictEqual(await cmd("parking brake release"), { ok: true, text: "Parking brake released" });
  });

  await t.test("flow and checklist names match exactly", async () => {
    const r = await cmd("after landing flow");
    assert.strictEqual(r.text.replace(/ complete.*/, ""), "after landing flow");
    assert.ok(!r.results.some((x) => /speedbrake arm/.test(x.item)), r.results.map((x) => x.item).join(", "));
    assert.deepStrictEqual(await cmd("after landing checklist"), { ok: false, text: "Unknown checklist" });
  });

  await t.test("after takeoff flow on the ground never moves the gear lever", async () => {
    sim.values["sim/flightmodel/failures/onground_any"] = 1; await wait(300);
    const sent = sim.received.cmnd.length;
    const r = await cmd("after takeoff flow");
    assert.strictEqual(r.results.find((x) => x.item === "gear off").text, "Unable, on ground");
    assert.ok(!sim.received.cmnd.slice(sent).some((c) => /gear_(off|up|down)/.test(c)), sim.received.cmnd.slice(sent).join(", "));
  });

  await t.test("a single cancelled command is confirmed out loud", async () => {
    const before = (await spoken()).filter((x) => x === "Cancelled").length;
    const ref = "laminar/B738/pfd/dh_pilot"; sim.readonly.add(ref); // the sim ignores the write, so the readback waits
    const slow = cmd("minimums 350");
    await wait(300);
    assert.deepStrictEqual(await cmd("cancel"), { ok: true, text: "Cancelled" });
    await slow; sim.readonly.delete(ref);
    assert.strictEqual((await spoken()).filter((x) => x === "Cancelled").length, before + 1);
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

  const streamOnce = async () => {
    const ctrl = new AbortController(), r = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ctrl.signal });
    const reader = r.body.getReader(); let txt = "";
    while (!txt.includes("\n\n")) txt += new TextDecoder().decode((await reader.read()).value);
    ctrl.abort(); return JSON.parse(txt.slice(txt.indexOf("data: ") + 6, txt.indexOf("\n\n")));
  };
  await t.test("takeoff phase: V1 from the copilot only when the Zibo first officer callouts are off", async () => {
    const v = sim.values;
    Object.assign(v, { "sim/flightmodel/failures/onground_any": 1, "laminar/b738/fmodpack/disable_fo_callout": 0, "laminar/B738/FMS/v1_set": 140,
      "sim/flightmodel/engine/ENGN_N1_[0]": 25, "sim/flightmodel/engine/ENGN_N1_[1]": 25, "sim/flightmodel/position/groundspeed": 5, "sim/cockpit2/controls/parking_brake_ratio": 0 });
    await wait(600);
    assert.strictEqual((await streamOnce()).phase, "taxi_out");
    Object.assign(v, { "sim/flightmodel/engine/ENGN_N1_[0]": 95, "sim/flightmodel/engine/ENGN_N1_[1]": 95, "sim/flightmodel/position/indicated_airspeed": 150, "sim/flightmodel/position/groundspeed": 75 });
    await wait(800);
    let s = await streamOnce(); assert.strictEqual(s.phase, "takeoff"); assert.strictEqual(s.phaseLabel, "Takeoff");
    let said = s.events.filter((e) => e.kind === "say").map((e) => e.text);
    assert.ok(said.includes("Thrust set")); assert.ok(!said.includes("V one"), "Zibo says V1 itself");
    // Zibo callouts off: the copilot says V1 (new takeoff after going back to taxi)
    Object.assign(v, { "laminar/b738/fmodpack/disable_fo_callout": 1, "sim/flightmodel/engine/ENGN_N1_[0]": 25, "sim/flightmodel/engine/ENGN_N1_[1]": 25, "sim/flightmodel/position/indicated_airspeed": 10, "sim/flightmodel/position/groundspeed": 5 });
    await wait(3800);
    assert.strictEqual((await streamOnce()).phase, "taxi_out");
    Object.assign(v, { "sim/flightmodel/engine/ENGN_N1_[0]": 95, "sim/flightmodel/engine/ENGN_N1_[1]": 95, "sim/flightmodel/position/indicated_airspeed": 150, "sim/flightmodel/position/groundspeed": 75 });
    await wait(800);
    said = (await streamOnce()).events.filter((e) => e.kind === "say").map((e) => e.text);
    assert.ok(said.includes("V one"));
    Object.assign(v, { "sim/flightmodel/engine/ENGN_N1_[0]": 0, "sim/flightmodel/engine/ENGN_N1_[1]": 0, "sim/flightmodel/position/indicated_airspeed": 0, "sim/flightmodel/position/groundspeed": 0 });
  });

  await t.test("interactive descent checklist by voice: answers, cancel and resume", async () => {
    Object.assign(sim.values, { "laminar/B738/pressurization/knobs/landing_alt": 2500, "laminar/B738/autobrake/autobrake_pos": 3,
      "laminar/B738/FMS/vref": 140, "laminar/B738/pfd/dh_pilot": 200 });
    await wait(400);
    const run = cmd("descent checklist");
    await wait(2200);                                   // Pressurization read (1.2 s), then Recall waits for the pilot
    assert.deepStrictEqual(await cmd("cancel"), { ok: true, text: "Cancelled" });
    const r1 = await run; assert.strictEqual(r1.cancelled, true); assert.strictEqual(r1.at, 1);
    const resumed = cmd("resume checklist");
    await wait(500); await cmd("checked");             // Recall
    await wait(3000); await cmd("say again");          // Approach briefing read again
    await wait(300); await cmd("completed");
    const r2 = await resumed;
    assert.strictEqual(r2.ok, true, JSON.stringify(r2.results));
    assert.deepStrictEqual(r2.results.map((x) => x.item), ["Recall", "Autobrake", "Landing data", "Approach briefing"]);
    const said = (await streamOnce()).events.filter((e) => e.kind === "say").map((e) => e.text);
    // the stream carries only the last 10 events: the start of the resumed checklist has scrolled out
    assert.strictEqual(said.filter((x) => x === "Approach briefing").length, 2);
    assert.ok(said.includes("descent checklist complete"));
  });

  await t.test("before taxi and secure flows move the overhead and confirm each switch", async () => {
    const v = sim.values;
    Object.assign(v, { "laminar/B738/engine/starter1_pos": 1, "laminar/B738/engine/starter2_pos": 1, "laminar/B738/air/isolation_valve_pos": 2,
      "laminar/B738/toggle_switch/capt_probes_pos": 0, "laminar/B738/toggle_switch/fo_probes_pos": 0, "sim/flightmodel/failures/onground_any": 1 });
    await wait(400);
    const sent = sim.received.cmnd.length;
    const r = await cmd("before taxi flow");
    // taxi light and autobrake have no handler in the fake; the overhead steps must all confirm
    for (const step of ["probe heat on", "isolation valve auto", "engine start switches continuous"]) assert.strictEqual(r.results.find((x) => x.item === step).ok, true, JSON.stringify(r.results));
    assert.strictEqual(v["laminar/B738/engine/starter1_pos"], 2); assert.strictEqual(v["laminar/B738/engine/starter2_pos"], 2);
    assert.strictEqual(v["laminar/B738/air/isolation_valve_pos"], 1);
    assert.strictEqual(v["laminar/B738/toggle_switch/capt_probes_pos"], 1);
    assert.ok(!sim.received.cmnd.slice(sent).includes("laminar/B738/knob/eng1_start_left"), "never steps the start switch towards GRD");
    Object.assign(v, { "laminar/B738/air/l_pack_pos": 1, "laminar/B738/air/r_pack_pos": 2, "laminar/B738/toggle_switch/irs_left": 2, "laminar/B738/toggle_switch/irs_right": 2,
      "laminar/B738/ice/window_heat_l_fwd_pos": 1, "laminar/B738/ice/window_heat_r_fwd_pos": 1 });
    await wait(400);
    const s = await cmd("secure flow");
    assert.strictEqual(s.ok, true, JSON.stringify(s.results));
    for (const k of ["laminar/B738/air/l_pack_pos", "laminar/B738/air/r_pack_pos", "laminar/B738/toggle_switch/irs_left", "laminar/B738/toggle_switch/irs_right", "laminar/B738/ice/window_heat_l_fwd_pos"]) assert.strictEqual(v[k], 0, k);
    Object.assign(v, { "sim/flightmodel/failures/onground_any": 0 }); await wait(300);
    assert.deepStrictEqual(await cmd("irs off"), { ok: false, text: "Unable, IRS off in flight" });
    v["sim/flightmodel/failures/onground_any"] = 1;
  });

  await t.test("the flight log started with the taxi and the debrief API answers", async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/api/flights`)).json();
    assert.ok(list.length >= 1, "a flight was started by the takeoff test");
    const rep = await (await fetch(`http://127.0.0.1:${port}/api/flights/${list[0].id}`)).json();
    assert.ok(rep.events.some((e) => e.kind === "phase" && e.text === "takeoff"));
    assert.ok(rep.events.some((e) => e.kind === "checklist" && e.text === "descent"));
    assert.ok(rep.flight.block_out > 0);
    assert.strictEqual((await fetch(`http://127.0.0.1:${port}/api/flights/99999`)).status, 404);
  });

  await t.test("overhead from the app: moves and confirms, refuses unsafe positions, spring switch only when off bus", async () => {
    const v = sim.values, post = async (id, to) => { const r = await fetch(`http://127.0.0.1:${port}/api/overhead`, { method: "POST", body: JSON.stringify({ id, to }) }); return { status: r.status, ...(await r.json()) }; };
    v["laminar/B738/air/r_pack_pos"] = 0; await wait(300);
    assert.deepStrictEqual(await post("packR", 2), { status: 200, ok: true, text: "R PACK HIGH" });
    assert.strictEqual(v["laminar/B738/air/r_pack_pos"], 2);
    assert.deepStrictEqual(await post("starter1", 0), { status: 409, ok: false, text: "ENG 1 START GRD is not allowed from the app" });
    v["laminar/B738/annunciator/gen_off_bus1"] = 0; await wait(300);
    const before = sim.received.cmnd.length;
    assert.deepStrictEqual(await post("gen1", 0), { status: 200, ok: true, text: "GEN 1 already on bus" });
    assert.strictEqual(sim.received.cmnd.length, before, "no command while the generator is on bus");
    const s = await streamOnce(); assert.strictEqual(s.ovh.switches.packR, 2); assert.strictEqual(s.ovh.lamps.genOffBus1, 0);
    const layout = await (await fetch(`http://127.0.0.1:${port}/api/overhead/layout`)).json();
    assert.ok(layout["Air and bleed"].switches.length >= 9);
    // a dataref shared by two keys (gen_off_bus1 is both genOffBus1 and lamp_genOffBus1) reaches both
    v["laminar/B738/annunciator/gen_off_bus1"] = 1; await wait(400);
    assert.strictEqual((await streamOnce()).ovh.lamps.genOffBus1, 1);
    v["laminar/B738/annunciator/gen_off_bus1"] = 0;
    // during a checklist a tap is refused at once instead of moving the switch after it
    const list = cmd("before start checklist"); await wait(300);
    const sent = sim.received.cmnd.length;
    assert.deepStrictEqual(await post("packR", 1), { status: 409, ok: false, text: "Unable, checklist in progress", busy: true });
    await cmd("cancel"); await list;
    assert.ok(!sim.received.cmnd.slice(sent).some((c) => /pack/.test(c)));
  });

  await t.test("briefing from the saved plan (weather may be unavailable offline)", async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/briefing`);
    assert.strictEqual(r.status, 200);
    const b = await r.json();
    assert.strictEqual(b.departure.icao, "SBGR"); assert.strictEqual(b.departure.runway, "09L");
    assert.strictEqual(b.arrival.icao, "SBRJ"); assert.strictEqual(b.alternate, "SBGL"); assert.strictEqual(b.enrouteMin, 45);
  });

  await t.test("EFB: progress on the saved plan, FMC T/D when the Zibo has one, AIRAC", async () => {
    const v = sim.values;
    Object.assign(v, { "sim/flightmodel/position/latitude": -23.21, "sim/flightmodel/position/longitude": -45.06, "sim/flightmodel/position/groundspeed": 220, "sim/flightmodel/weight/m_fuel_total": 5100,
      "laminar/B738/fms/vnav_td_dist": 9999, "laminar/B738/fms/dist_to_dest": 0 });
    await wait(500);
    let e = await (await fetch(`http://127.0.0.1:${port}/api/efb`)).json();
    assert.strictEqual(e.route, "SBGR-SBRJ"); assert.strictEqual(e.next, "MID"); assert.strictEqual(e.remainingSource, "route");
    assert.ok(Math.abs(e.remaining - 106) < 3, String(e.remaining)); assert.ok(e.eta > Date.now());
    assert.ok(e.fuel.planned > 5300 && e.fuel.planned < 5400, String(e.fuel.planned)); assert.strictEqual(e.fuel.actual, 5100);
    v["laminar/B738/fms/vnav_td_dist"] = 42.3; v["laminar/B738/fms/dist_to_dest"] = 101.5; await wait(400);
    e = await (await fetch(`http://127.0.0.1:${port}/api/efb`)).json();
    assert.strictEqual(e.tod, 42.3); assert.strictEqual(e.todSource, "FMC"); assert.strictEqual(e.remaining, 101.5); assert.strictEqual(e.remainingSource, "FMC");
    assert.ok(Array.isArray(e.airac));
    v["sim/flightmodel/position/latitude"] = -23.43; v["sim/flightmodel/position/longitude"] = -46.47; v["sim/flightmodel/position/groundspeed"] = 0;
  });

  await t.test("a critical voice command with low confidence waits for confirm or negative", async () => {
    const v = sim.values; v["sim/cockpit2/controls/parking_brake_ratio"] = 1; await wait(300);
    const send = async (text, confidence) => (await fetch(`http://127.0.0.1:${port}/api/cmd`, { method: "POST", body: JSON.stringify({ text, confidence }) })).json();
    assert.deepStrictEqual(await send("parking brake release", 0.62), { ok: false, text: "Confirm, parking brake release?", confirm: true });
    assert.strictEqual(v["sim/cockpit2/controls/parking_brake_ratio"], 1, "nothing moved yet");
    assert.deepStrictEqual(await send("negative", 0.9), { ok: false, text: "Disregarded" });
    assert.strictEqual(v["sim/cockpit2/controls/parking_brake_ratio"], 1);
    await send("parking brake release", 0.6);
    assert.deepStrictEqual(await send("affirmative", 0.85), { ok: true, text: "Parking brake released" });
    assert.strictEqual(v["sim/cockpit2/controls/parking_brake_ratio"], 0);
    assert.deepStrictEqual(await send("parking brake set", 0.95), { ok: true, text: "Parking brake set" }, "clear recognition: no confirmation");
    // another command drops a pending confirmation: a later "confirm" does nothing
    await send("parking brake release", 0.6); await send("landing lights on", 0.9);
    const r = await send("confirm", 0.9); assert.notStrictEqual(r.text, "Parking brake released");
    assert.strictEqual(v["sim/cockpit2/controls/parking_brake_ratio"], 1);
    // "resume" drops it too; a "confirm" heard with low confidence does not run it
    await send("parking brake release", 0.6); await send("resume", 0.9);
    assert.notStrictEqual((await send("confirm", 0.9)).text, "Parking brake released");
    await send("parking brake release", 0.6);
    assert.notStrictEqual((await send("confirm", 0.5)).text, "Parking brake released");
    assert.strictEqual(v["sim/cockpit2/controls/parking_brake_ratio"], 1);
    const vs = await (await fetch(`http://127.0.0.1:${port}/api/voice-state`)).json();
    assert.deepStrictEqual(Object.keys(vs).sort(), ["ptt", "recent", "speaking"]);
  });

  await t.test("everything is subscribed again when an aircraft is loaded (flight time back to zero)", async () => {
    sim.values["sim/time/total_flight_time_sec"] = 500; await wait(3500);
    const before = sim.subscriptions();
    sim.values["sim/time/total_flight_time_sec"] = 1; await wait(3500);
    const s = await streamOnce();
    assert.ok(s.events.some((e) => e.text === "Aircraft or situation loaded: subscribing again"));
    assert.ok(sim.subscriptions() >= before);
  });

  await t.test("diagnostics: missing helper is found and installed; voice listener seen", async () => {
    let h = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
    const item = (id) => h.items.find((x) => x.id === id);
    assert.strictEqual(h.adapter, "xp11"); assert.strictEqual(item("sim").ok, true);
    assert.strictEqual(item("helper").ok, false); assert.strictEqual(item("helper").fix, "helper");
    const r = await (await fetch(`http://127.0.0.1:${port}/api/helper/install`, { method: "POST" })).json();
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.ok(require("node:fs").existsSync(path.join(xpDir, "Aircraft", "B737-800X", "plugins", "xlua", "scripts", "copilot_cdu", "copilot_cdu.lua")));
    // without the Zibo texture the CDU keeps its drawn look (the app falls back on the 404)
    assert.strictEqual((await fetch(`http://127.0.0.1:${port}/api/zibo/texture/overhead2`)).status, 404);
    await fetch(`http://127.0.0.1:${port}/api/voice-state`);
    h = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
    assert.strictEqual(item("helper").ok, true); assert.strictEqual(item("voice").ok, true);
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
