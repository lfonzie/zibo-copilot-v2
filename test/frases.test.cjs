const test = require("node:test");
const assert = require("node:assert");
const { numberFrom, parseFlaps, parseAutobrake, parseTransponder } = require("../src/lib/frases.cjs");

test("numbers read digit by digit", () => {
  assert.strictEqual(numberFrom("two five zero"), 250);
  assert.strictEqual(numberFrom("zero niner zero"), 90);
  assert.strictEqual(numberFrom("one zero one three"), 1013);
  assert.strictEqual(numberFrom("two nine nine two"), 2992);
  assert.strictEqual(numberFrom("tree fife zero"), 350);
});

test("thousands and hundreds", () => {
  assert.strictEqual(numberFrom("one two thousand five hundred"), 12500);
  assert.strictEqual(numberFrom("five thousand"), 5000);
  assert.strictEqual(numberFrom("one zero thousand"), 10000);
  assert.strictEqual(numberFrom("two hundred"), 200);
  assert.strictEqual(numberFrom("thousand"), 1000);
});

test("group form: one twenty, two fifty", () => {
  assert.strictEqual(numberFrom("one twenty"), 120);
  assert.strictEqual(numberFrom("two fifty"), 250);
  assert.strictEqual(numberFrom("one twenty five"), 125);
  assert.strictEqual(numberFrom("twenty five"), 25);
});

test("typed digits", () => {
  assert.strictEqual(numberFrom("29.92"), 29.92);
  assert.strictEqual(numberFrom("10,000"), 10000);
  assert.strictEqual(numberFrom("fl 350"), 350);
  assert.ok(Number.isNaN(numberFrom("bravo")));
});

test("flaps", () => {
  assert.strictEqual(parseFlaps("up"), 0);
  assert.strictEqual(parseFlaps("fifteen"), 15);
  assert.strictEqual(parseFlaps("twenty five"), 25);
  assert.strictEqual(parseFlaps("two five"), 25);
  assert.strictEqual(parseFlaps("40"), 40);
  assert.strictEqual(parseFlaps("20"), null);
  assert.strictEqual(parseFlaps("three"), null);
});

test("autobrake", () => {
  assert.strictEqual(parseAutobrake("rto"), 0);
  assert.strictEqual(parseAutobrake("r t o"), 0);
  assert.strictEqual(parseAutobrake("off"), 1);
  assert.strictEqual(parseAutobrake("two"), 3);
  assert.strictEqual(parseAutobrake("3"), 4);
  assert.strictEqual(parseAutobrake("maximum"), 5);
  assert.strictEqual(parseAutobrake("four"), null);
});

test("transponder", () => {
  assert.strictEqual(parseTransponder("standby"), 1);
  assert.strictEqual(parseTransponder("ta ra"), 5);
  assert.strictEqual(parseTransponder("t a r a"), 5);
  assert.strictEqual(parseTransponder("ta/ra"), 5);
  assert.strictEqual(parseTransponder("ta only"), 4);
  assert.strictEqual(parseTransponder("alt off"), 2);
  assert.strictEqual(parseTransponder("on"), 3);
  assert.strictEqual(parseTransponder("mode c"), null);
});

test("numbers typed digit by digit", () => {
  assert.strictEqual(numberFrom("7 7 0 0"), 7700);
  assert.strictEqual(numberFrom("2 5 0"), 250);
});

test("numbers typed in groups", () => {
  assert.strictEqual(numberFrom("10 000"), 10000);
  assert.strictEqual(numberFrom("29 92"), 2992);
});

test("tens and teens before thousand or hundred", () => {
  assert.strictEqual(numberFrom("ten thousand"), 10000);
  assert.strictEqual(numberFrom("eleven thousand"), 11000);
  assert.strictEqual(numberFrom("fifteen hundred"), 1500);
  assert.strictEqual(numberFrom("fourteen thousand"), 14000);
  assert.strictEqual(numberFrom("seventeen hundred"), 1700);
  assert.strictEqual(numberFrom("nineteen thousand"), 19000);
  assert.strictEqual(numberFrom("twenty five hundred"), 2500);
  assert.strictEqual(numberFrom("one two thousand five hundred"), 12500);
  assert.strictEqual(numberFrom("ten thousand five hundred"), 10500);
  assert.strictEqual(numberFrom("one twenty"), 120);
  assert.strictEqual(numberFrom("two fifty"), 250);
});
