const test = require("node:test");
const assert = require("node:assert");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const acesso = require("../src/lib/acesso.cjs");

const CODE = "0123456789abcdef0123456789abcdef";
const req = ({ addr = "192.168.0.50", host = "192.168.0.102:8790", method = "GET", origin, cookie, pair } = {}) =>
  ({ socket: { remoteAddress: addr }, method, headers: { host, ...(origin && { origin }), ...(cookie && { cookie }), ...(pair && { "x-copilot-pair": pair }) } });

test("this PC needs no pairing", () => {
  assert.deepStrictEqual(acesso.check(req({ addr: "127.0.0.1", host: "localhost:8790", method: "POST" }), CODE), { ok: true });
  assert.deepStrictEqual(acesso.check(req({ addr: "::1", host: "localhost:8790" }), CODE), { ok: true });
});

test("a phone needs the pairing cookie or header", () => {
  assert.strictEqual(acesso.check(req(), CODE).status, 401);
  assert.strictEqual(acesso.check(req({ cookie: "other=1; copilot_pair=wrong" }), CODE).status, 401);
  assert.deepStrictEqual(acesso.check(req({ cookie: `a=b; copilot_pair=${CODE}` }), CODE), { ok: true });
  assert.deepStrictEqual(acesso.check(req({ pair: CODE }), CODE), { ok: true });
});

test("a POST from another site is refused, even on this PC", () => {
  const r = acesso.check(req({ addr: "127.0.0.1", host: "localhost:8790", method: "POST", origin: "https://evil.example" }), CODE);
  assert.strictEqual(r.status, 403);
  assert.deepStrictEqual(acesso.check(req({ addr: "127.0.0.1", host: "localhost:8790", method: "POST", origin: "http://localhost:8790" }), CODE), { ok: true });
});

test("only localhost or IP hosts (no DNS rebinding)", () => {
  assert.strictEqual(acesso.check(req({ addr: "127.0.0.1", host: "evil.example:8790" }), CODE).status, 403);
  assert.ok(acesso.hostAllowed("localhost:8790") && acesso.hostAllowed("192.168.0.102:8790") && acesso.hostAllowed("[::1]:8790"));
  assert.ok(!acesso.hostAllowed(undefined) && !acesso.hostAllowed("copilot.attacker.net"));
});

test("the code is created once and reused", () => {
  const f = path.join(os.tmpdir(), `acesso-${process.pid}.txt`);
  try { const a = acesso.loadOrCreateCode(f), b = acesso.loadOrCreateCode(f); assert.match(a, /^[a-f0-9]{32}$/); assert.strictEqual(a, b); }
  finally { fs.rmSync(f, { force: true }); }
});
