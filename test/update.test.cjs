// Update from the app: reading GitHub's tar.gz and writing it over the copilot without touching the pilot's files
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const U = require("../src/lib/update.cjs");
// every file under a folder (readdirSync recursive needs Node 20; the copilot supports 18)
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

// a tiny tar writer for the tests: entries [{ name, data, mode, type, prefix }]
function header({ name, size = 0, mode = 0o644, type = "0", prefix = "" }) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100); h.write(mode.toString(8).padStart(7, "0") + "\0", 100); h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write("        ", 148); h.write(type, 156); h.write("ustar\0" + "00", 257); h.write(prefix, 345, 155);
  let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}
function tar(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? "");
    parts.push(header({ ...e, size: data.length }), data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}
const pax = (kv) => Object.entries(kv).map(([k, v]) => { const body = ` ${k}=${v}\n`; let n = body.length + 1; n += String(n + String(n).length).length - 1; n = String(n).length + body.length; return `${n}${body}`; }).join("");
const copilot = (root = "o-zibo-copilot-v2-abc") => [
  { name: `${root}/`, type: "5", mode: 0o755 },
  { name: `${root}/package.json`, data: "{}" },
  { name: `${root}/src/server.cjs`, data: "// new server" },
  { name: `${root}/public/index.html`, data: "<html>" },
  { name: `${root}/Start-Mac.command`, data: "#!/bin/sh", mode: 0o755 },
];

test("update: repository from package.json", () => {
  assert.deepEqual(U.repoOf({ url: "https://github.com/someone/zibo-copilot-v2" }), { owner: "someone", name: "zibo-copilot-v2" });
  assert.deepEqual(U.repoOf("git+https://github.com/a/b.git"), { owner: "a", name: "b" });
  assert.equal(U.repoOf({ url: "https://example.com/a/b" }), null);
  assert.equal(U.repoOf(undefined), null);
});

test("update: tar reading (ustar prefix, pax path, GNU long name, global header skipped)", () => {
  const long = "r/" + "d/".repeat(60) + "f.txt";
  const t = tar([
    { name: "pax_global_header", type: "g", data: pax({ comment: "abc" }) },
    { name: "x", type: "x", data: pax({ path: "r/pax/name.txt" }) },
    { name: "short", data: "1" },
    { name: "././@LongLink", type: "L", data: long + "\0" },
    { name: "cut", data: "2" },
    { name: "file.txt", prefix: "r/pre", data: "3", mode: 0o755 },
    { name: "r/link", type: "2" },
  ]);
  const e = U.parseTar(t);
  assert.deepEqual(e.map((x) => [x.path, x.data.toString()]), [["r/pax/name.txt", "1"], [long, "2"], ["r/pre/file.txt", "3"]]);
  assert.equal(e[2].mode, 0o755);
});

test("update: a damaged download is refused", () => {
  const t = tar(copilot()); t[600] ^= 0xff; // inside the second header
  assert.throws(() => U.parseTar(t), /checksum/);
  const good = tar(copilot());
  assert.throws(() => U.parseTar(good.subarray(0, 512 + 1024 + 100)), /cut short|checksum/);
});

test("update: plan strips the top folder, keeps the pilot's files and refuses unsafe paths", () => {
  const entries = U.parseTar(tar([...copilot(), { name: "o-x/config.json", data: "{}" }, { name: "o-x/flights/a.gpx", data: "" }, { name: "o-x/runtime/node/x", data: "" }]));
  assert.deepEqual(U.plan(entries).map((f) => f.rel), ["package.json", "src/server.cjs", "public/index.html", "Start-Mac.command"]);
  assert.throws(() => U.plan(U.parseTar(tar([...copilot(), { name: "o-x/../evil.js", data: "" }]))), /unsafe/);
  assert.throws(() => U.plan(U.parseTar(tar([...copilot(), { name: "o-x/a\\..\\b", data: "" }]))), /unsafe/);
  assert.throws(() => U.plan(U.parseTar(tar([{ name: "o-x/README.md", data: "" }]))), /not the copilot/);
});

test("update: files written over the copy, pilot's files untouched, real gzip", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zc-upd-"));
  fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src", "server.cjs"), "// old");
  fs.writeFileSync(path.join(root, "config.json"), '{"mine":1}');
  const files = U.plan(U.parseTar(U.gunzip(zlib.gzipSync(tar([...copilot(), { name: "o-x/config.json", data: "{}" }])))));
  assert.equal(U.apply(root, files), 4);
  assert.equal(fs.readFileSync(path.join(root, "src", "server.cjs"), "utf8"), "// new server");
  assert.equal(fs.readFileSync(path.join(root, "config.json"), "utf8"), '{"mine":1}');
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(root, "Start-Mac.command")).mode & 0o777, 0o755);
  assert.ok(!walk(root).some((f) => f.endsWith(".update-tmp")));
  const stamp = path.join(root, "runtime", "version.json");
  assert.equal(U.readStamp(stamp), null);
  U.writeStamp(stamp, { sha: "a".repeat(40) }); assert.equal(U.readStamp(stamp).sha, "a".repeat(40));
  fs.rmSync(root, { recursive: true, force: true });
});

test("update: a failure while writing changes nothing", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zc-upd-"));
  fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src", "server.cjs"), "// old");
  fs.writeFileSync(path.join(root, "public"), "a file where a folder is needed");
  const files = U.plan(U.parseTar(tar(copilot())));
  assert.throws(() => U.apply(root, files));
  assert.equal(fs.readFileSync(path.join(root, "src", "server.cjs"), "utf8"), "// old");
  assert.ok(!walk(root).some((f) => f.endsWith(".update-tmp")));
  fs.rmSync(root, { recursive: true, force: true });
});
