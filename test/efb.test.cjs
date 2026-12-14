const test = require("node:test");
const assert = require("node:assert");
const E = require("../src/lib/efb.cjs");

const route = [{ id: "SBGR", lat: -23.43, lon: -46.47, nm: 0, fuel: 6500 }, { id: "MID", lat: -23.2, lon: -45.0, nm: 82, fuel: 5300 }, { id: "SBRJ", lat: -22.91, lon: -43.16, nm: 185, fuel: 4100 }];

test("progress along the route, remaining distance and ETA", () => {
  const p = E.progress(route, { lat: -23.21, lon: -45.06 }); // a few miles before MID
  assert.ok(Math.abs(p.along - 79) < 2, JSON.stringify(p)); assert.ok(Math.abs(p.remaining - 106) < 2);
  assert.strictEqual(p.next, "MID");
  assert.strictEqual(E.eta(103, 0, 0), null);
  assert.strictEqual(E.eta(120, 480, 0), 15 * 60000);
});

test("top of descent by 3:1 plus 10 nm", () => {
  assert.strictEqual(E.todEstimate(150, 35000, 0), 150 - 115);
  assert.strictEqual(E.todEstimate(80, 35000, 0), -35);
});

test("planned fuel interpolated along the route", () => {
  assert.strictEqual(E.plannedFuelAt(route, 41), 5900);
  assert.strictEqual(E.plannedFuelAt(route, 0), 6500);
  assert.strictEqual(E.plannedFuelAt(route, 999), 4100);
  assert.strictEqual(E.plannedFuelAt([{ nm: 0 }], 5), null);
});

test("METAR decoded with category, QNH in both units and TAF split by groups", () => {
  const m = E.decodeMetar({ icaoId: "SBRJ", rawOb: "SBRJ 281200Z 16012G22KT 9999 BKN008 24/20 Q1012", wdir: 160, wspd: 12, wgst: 22, visib: "6+",
    clouds: [{ cover: "BKN", base: 800 }], altim: 1012.3, temp: 24, dewp: 20, rawTaf: "TAF SBRJ 281100Z 2812/2912 16010KT 9999 BKN015 TEMPO 2815/2819 4000 RA BKN008 BECMG 2900/2902 VRB03KT" });
  assert.strictEqual(m.category, "IFR"); assert.strictEqual(m.qnh, 1012); assert.strictEqual(m.inhg, 29.89);
  assert.deepStrictEqual(m.wind, { dir: 160, vrb: false, kt: 12, gust: 22 });
  assert.strictEqual(m.taf.split("\n").length, 3);
  assert.strictEqual(E.flightCategory(null, 10), "VFR"); assert.strictEqual(E.flightCategory(2500, 10), "MVFR"); assert.strictEqual(E.flightCategory(400, 10), "LIFR");
});

test("runway heading, length and wind components", () => {
  const r = E.runwayInfo({ width: 45, ends: [{ id: "09L", lat: -23.43, lon: -46.49 }, { id: "27R", lat: -23.43, lon: -46.45 }] });
  assert.deepStrictEqual(r.ids, ["09L", "27R"]); assert.strictEqual(r.hdg[0], 90); assert.strictEqual(r.hdg[1], 270);
  assert.ok(Math.abs(r.lengthM - 4083) < 20, String(r.lengthM));
  assert.deepStrictEqual(E.windComponents(90, 120, 20), { head: 17, cross: 10, gust: false });
  assert.deepStrictEqual(E.windComponents(270, 120, 20), { head: -17, cross: -10, gust: false });
  // gust: steady wind for the headwind, gust for the tailwind and the crosswind
  assert.deepStrictEqual(E.windComponents(90, 120, 20, 30), { head: 17, cross: 15, gust: true });
  assert.deepStrictEqual(E.windComponents(270, 120, 20, 30), { head: -26, cross: -15, gust: true });
  assert.strictEqual(E.windComponents(90, NaN, 5), null);
  assert.strictEqual(E.windComponents(90, null, 5), null);
});

test("AIRAC dates and regions from the Custom Data header", () => {
  assert.strictEqual(new Date(E.airacStart(2401)).toISOString().slice(0, 10), "2024-01-25");
  assert.strictEqual(new Date(E.airacStart(2612)).toISOString().slice(0, 10), "2026-11-26");
  assert.strictEqual(new Date(E.airacStart(1802)).toISOString().slice(0, 10), "2018-02-01");
  const h = "1101 Version - data cycle 1802, build 20261128, metadata FixXP1101. Outside USA: X-Plane 11.55 default data cycle 1802, Copyright (c) 2020 Navigraph, Datasource Jeppesen. USA: public-domain US government CIFP cycle 2612 converted with Laminar convert424toxplane11.";
  const r = E.airacRegions(h, Date.UTC(2026, 10, 28));
  assert.deepStrictEqual(r.map((x) => [x.region, x.cycle, x.current, x.expired]), [["USA (FAA CIFP)", 2612, true, false], ["Rest of the world (X-Plane 11.55 default)", 1802, false, true]]);
});

test("visibility text, wind without a direction, one-point route", () => {
  assert.strictEqual(E.parseVis("1 1/2"), 1.5); assert.strictEqual(E.parseVis("1/2"), 0.5); assert.strictEqual(E.parseVis("M1/4"), 0.25);
  assert.strictEqual(E.parseVis("10+"), 10); assert.strictEqual(E.parseVis(3), 3); assert.strictEqual(E.parseVis("garbage"), null); assert.strictEqual(E.parseVis(null), null);
  const m = E.decodeMetar({ icaoId: "KXXX", visib: "1/2", wdir: null, wspd: 0, clouds: [{ cover: "OVC", base: 200 }] });
  assert.strictEqual(m.category, "LIFR"); assert.strictEqual(m.wind.dir, null);
  assert.strictEqual(E.decodeMetar({ icaoId: "KXXX", visib: "1 1/2", wdir: "", wspd: 5 }).category, "IFR");
  assert.strictEqual(E.progress([{ id: "A", lat: 0, lon: 0, nm: 0 }], { lat: 0, lon: 0 }), null);
});

test("AIRAC regions: the world cycle is not read as the USA one", () => {
  const r = E.airacRegions("I\n1101 Version - data cycle 1802, build 20180213, metadata FixXP1101. Outside USA: X-Plane 11.55 cycle 1802, USA: FAA CIFP cycle 2612.", Date.UTC(2026, 11, 1));
  assert.strictEqual(r[0].cycle, 2612); assert.strictEqual(r[1].cycle, 1802);
});
