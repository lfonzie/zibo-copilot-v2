const test = require("node:test");
const assert = require("node:assert");
const { parseAltimeter, altimeterReadback } = require("../src/lib/altimetro.cjs");

test("2992 without the dot is 29.92 inHg, not hPa", () => {
  const p = parseAltimeter(2992);
  assert.strictEqual(p.unit, "inhg");
  assert.ok(Math.abs(p.inhg - 29.92) < 1e-9);
  assert.strictEqual(altimeterReadback(p), "Altimeter 29.92");
});

test("29.92 with the dot is inHg", () => {
  assert.strictEqual(altimeterReadback(parseAltimeter(29.92)), "Altimeter 29.92");
});

test("1013 is hPa and converts to 29.91 inHg", () => {
  const p = parseAltimeter(1013);
  assert.strictEqual(p.unit, "hpa");
  assert.ok(Math.abs(p.inhg - 29.914) < 0.001);
  assert.strictEqual(altimeterReadback(p), "QNH 1013");
});

test("low and high real-world settings", () => {
  assert.strictEqual(parseAltimeter(2850).unit, "inhg");
  assert.strictEqual(parseAltimeter(3105).unit, "inhg");
  assert.strictEqual(parseAltimeter(965).unit, "hpa");
  assert.strictEqual(parseAltimeter(1050).unit, "hpa");
});

test("invalid numbers are rejected", () => {
  for (const n of [0, -1, NaN, 5, 500, 1200, 2500, 3300, 26.5, 33]) assert.strictEqual(parseAltimeter(n), null, String(n));
});
