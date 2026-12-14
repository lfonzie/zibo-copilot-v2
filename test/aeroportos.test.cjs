const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const A = require("../src/lib/aeroportos.cjs");

// A tiny X-Plane folder with two scenery packs; the first one listed in scenery_packs.ini wins
const XP = path.join(os.tmpdir(), `xp-apt-${process.pid}`);
const block = (icao, name, rwy) => `1    2459 0 0 ${icao} ${name}\n1302 datum_lat -23.43\n1302 datum_lon -46.47\n` +
  `100 45.00 1 0 0.25 1 3 0 ${rwy} -23.4300 -46.4900 0 0 3 2 1 1 27R -23.4300 -46.4500 0 0 3 2 1 1\n` +
  `110 1 0.25 0.00 Ramp\n111 -23.431 -46.480\n111 -23.431 -46.470\n112 -23.433 -46.470 -23.434 -46.471\n113 -23.433 -46.480\n` +
  `1201 -23.4320 -46.4800 both 0 n0\n1201 -23.4320 -46.4700 both 1 n1\n1202 0 1 twoway taxiway_E A\n` +
  `1300 -23.4325 -46.4750 90.0 gate jets Gate 12\n`;
test.before(() => {
  for (const p of ["Custom Scenery/Pack A/Earth nav data", "Custom Scenery/Pack B/Earth nav data"]) fs.mkdirSync(path.join(XP, p), { recursive: true });
  fs.writeFileSync(path.join(XP, "Custom Scenery/scenery_packs.ini"), "I\n1000 Version\nSCENERY\n\nSCENERY_PACK Custom Scenery/Pack A/\nSCENERY_PACK Custom Scenery/Pack B/\n");
  fs.writeFileSync(path.join(XP, "Custom Scenery/Pack A/Earth nav data/apt.dat"), `I\n1100 test\n\n${block("SBGR", "Guarulhos A", "09L")}\n99\n`);
  fs.writeFileSync(path.join(XP, "Custom Scenery/Pack B/Earth nav data/apt.dat"), `I\n1100 test\n\n${block("SBGR", "Guarulhos B", "09X")}\n${block("SBKP", "Viracopos", "15")}\n99\n`);
});
test.after(() => fs.rmSync(XP, { recursive: true, force: true }));

test("index follows scenery_packs.ini order", () => {
  const idx = A.buildIndex(XP);
  assert.deepStrictEqual(Object.keys(idx).sort(), ["SBGR", "SBKP"]);
  assert.strictEqual(idx.SBGR.n, "Guarulhos A");
  assert.strictEqual(A.readAirport(idx, "sbgr").runways[0].ends[0].id, "09L");
});

test("an airport block gives runways, pavement, named taxiways and gates", () => {
  const a = A.readAirport(A.buildIndex(XP), "SBKP");
  assert.strictEqual(a.name, "Viracopos");
  assert.deepStrictEqual(a.runways[0].ends.map((e) => e.id), ["15", "27R"]);
  assert.strictEqual(a.pavement.length, 1); assert.strictEqual(a.pavement[0][0].length, 4);
  assert.deepStrictEqual(a.taxi.edges, [["0", "1", "A"]]);
  assert.deepStrictEqual(a.gates[0], { lat: -23.4325, lon: -46.475, hdg: 90, type: "gate", name: "Gate 12" });
  assert.strictEqual(A.readAirport(A.buildIndex(XP), "XXXX"), null);
});

test("cached index is reused until an apt.dat changes; nearest airports", () => {
  const cache = path.join(XP, "cache.json");
  const a = A.loadIndex(XP, cache); assert.ok(fs.existsSync(cache));
  assert.deepStrictEqual(A.loadIndex(XP, cache), a);
  assert.strictEqual(A.nearest(a, -23.43, -46.47, 1)[0].nm, 0);
});

test("X-Plane 12: *GLOBAL_AIRPORTS* reads Global Scenery, in its place in the list", () => {
  const xp = fs.mkdtempSync(path.join(os.tmpdir(), "xp12-apt-"));
  try {
    for (const p of ["Custom Scenery/SBGR Pack/Earth nav data", "Global Scenery/Global Airports/Earth nav data"]) fs.mkdirSync(path.join(xp, p), { recursive: true });
    fs.writeFileSync(path.join(xp, "Custom Scenery/scenery_packs.ini"), "I\n1000 Version\nSCENERY\n\nSCENERY_PACK Custom Scenery/SBGR Pack/\nSCENERY_PACK *GLOBAL_AIRPORTS*\n");
    fs.writeFileSync(path.join(xp, "Custom Scenery/SBGR Pack/Earth nav data/apt.dat"), `I\n1100 test\n\n${block("SBGR", "Guarulhos custom", "09L")}\n99\n`);
    fs.writeFileSync(path.join(xp, "Global Scenery/Global Airports/Earth nav data/apt.dat"), `I\n1100 test\n\n${block("SBGR", "Guarulhos global", "09G")}\n${block("SBKP", "Viracopos", "15")}\n99\n`);
    const files = A.sceneryFiles(xp);
    assert.strictEqual(files.length, 2);
    const idx = A.buildIndex(xp);
    assert.strictEqual(idx.SBGR.n, "Guarulhos custom"); assert.strictEqual(idx.SBKP.n, "Viracopos");
  } finally { fs.rmSync(xp, { recursive: true, force: true }); }
});

test("accented pack folders (UTF-8 scenery_packs.ini); index built in a worker; unwritable cache still gives the index", async () => {
  const xp = fs.mkdtempSync(path.join(os.tmpdir(), "xp-utf8-"));
  try {
    fs.mkdirSync(path.join(xp, "Custom Scenery/SBSP São Paulo/Earth nav data"), { recursive: true });
    fs.writeFileSync(path.join(xp, "Custom Scenery/scenery_packs.ini"), "I\n1000 Version\nSCENERY\n\nSCENERY_PACK Custom Scenery/SBSP São Paulo/\n", "utf8");
    fs.writeFileSync(path.join(xp, "Custom Scenery/SBSP São Paulo/Earth nav data/apt.dat"), `I\n1100 test\n\n${block("SBSP", "Congonhas", "17R")}\n99\n`);
    assert.strictEqual(A.sceneryFiles(xp).length, 1);
    const idx = await A.loadIndexAsync(xp, path.join(xp, "cache", "apt-index.json"));
    assert.strictEqual(idx.SBSP.n, "Congonhas");
    fs.writeFileSync(path.join(xp, "file"), "x");
    assert.strictEqual(A.loadIndex(xp, path.join(xp, "file", "apt-index.json")).SBSP.n, "Congonhas"); // cache under a file: ENOTDIR
  } finally { fs.rmSync(xp, { recursive: true, force: true }); }
});

test("apt.dat: transition altitude/level (1302) and taxi edges inside runway protected zones (1204)", () => {
  const A = require("../src/lib/aeroportos.cjs");
  const ap = A.parseAirport(["1    2459 0 0 SBXX Test", "1302 transition_alt 7000", "1302 transition_level 8000",
    "1201 -23.0 -46.0 both 1 n1", "1201 -23.1 -46.1 both 2 n2", "1201 -23.2 -46.2 both 3 n3",
    "1202 1 2 twoway taxiway A", "1204 departure 09L,27R", "1202 2 3 twoway runway 09L/27R"].join("\n"), "SBXX");
  assert.strictEqual(ap.transAlt, 7000); assert.strictEqual(ap.transLevel, 8000);
  assert.deepStrictEqual(ap.taxi.edges[0], ["1", "2", "A", ["09L", "27R"]]);
  assert.strictEqual(ap.taxi.runwayEdges.length, 1);
});
