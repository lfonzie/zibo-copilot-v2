// First-use settings (app Settings -> config.json) and X-Plane folder detection from X-Plane's own install list
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const S = require("../src/lib/settings.cjs");
const { installListFiles, listedXPlaneDirs, findXPlaneDirs, detectXPlaneDir } = require("../src/config.cjs");

test("settings: what the app shows", () => {
  assert.deepEqual(S.current({ simbrief: { pilotId: 123 }, xplane: { dir: "/auto" }, bindAddress: "127.0.0.1" }, { xplane: {} }),
    { pilotId: "123", xplaneDir: "", phoneAccess: false }, "auto-detected folder is not shown as a typed one");
  assert.equal(S.current({ bindAddress: "0.0.0.0" }).phoneAccess, true);
  assert.equal(S.current({ bindAddress: "localhost" }).phoneAccess, false);
});

test("settings: checks what the app sends", () => {
  assert.deepEqual(S.validate({ pilotId: " 42 ", xplaneDir: "", phoneAccess: true }), { ok: true, value: { pilotId: "42", xplaneDir: "", phoneAccess: true } });
  assert.equal(S.validate({ pilotId: "42&x=1" }).ok, false);
  assert.equal(S.validate({ pilotId: "12345678901" }).ok, false);
  assert.equal(S.validate({ xplaneDir: "/nowhere" }, () => false).ok, false);
  assert.equal(S.validate({ xplaneDir: '"D:\\X-Plane 12\\"' }, (d) => d === "D:\\X-Plane 12").value.xplaneDir, "D:\\X-Plane 12", "quotes and trailing slash removed");
  assert.equal(S.validate({ phoneAccess: "yes" }).value.phoneAccess, false, "only true turns phone access on");
  assert.equal(S.validate(null).ok, true);
});

test("settings: only the three settings change in config.json", () => {
  const user = { httpPort: 9000, xplane: { port: 49001, dir: "/old" }, simbrief: { pilotId: "1" }, voice: { backend: "none" } };
  const c = S.apply(user, { pilotId: "7", xplaneDir: "", phoneAccess: true });
  assert.deepEqual(c, { httpPort: 9000, xplane: { port: 49001, dir: "" }, simbrief: { pilotId: "7" }, voice: { backend: "none" }, bindAddress: "0.0.0.0" });
  assert.equal(user.simbrief.pilotId, "1", "input not changed");
  assert.equal(S.apply({ bindAddress: "192.168.0.5" }, { pilotId: "", xplaneDir: "", phoneAccess: true }).bindAddress, "192.168.0.5", "custom address kept");
  assert.equal(S.apply({ bindAddress: "192.168.0.5" }, { pilotId: "", xplaneDir: "", phoneAccess: false }).bindAddress, "127.0.0.1");
  assert.equal(S.apply({}, { pilotId: "", xplaneDir: "", phoneAccess: false }).bindAddress, undefined, "default left alone");
});

test("settings: save writes config.json and keeps other settings", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zc-set-"));
  const file = path.join(dir, "config.json");
  S.save(file, { pilotId: "5", xplaneDir: "", phoneAccess: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { simbrief: { pilotId: "5" }, xplane: { dir: "" } });
  fs.writeFileSync(file, JSON.stringify({ foCallouts: "zibo" }));
  S.save(file, { pilotId: "", xplaneDir: "/xp", phoneAccess: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { foCallouts: "zibo", simbrief: { pilotId: "" }, xplane: { dir: "/xp" }, bindAddress: "0.0.0.0" });
  assert.deepEqual(fs.readdirSync(dir), ["config.json"], "no temporary file left");
  fs.writeFileSync(file, "{ broken");
  assert.throws(() => S.save(file, { pilotId: "", xplaneDir: "", phoneAccess: false }), "a broken config.json is not overwritten");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("X-Plane folder: X-Plane's install list per system", () => {
  assert.deepEqual(installListFiles("darwin", "/h"), ["/h/Library/Preferences/x-plane_install_12.txt", "/h/Library/Preferences/x-plane_install_11.txt"]);
  assert.deepEqual(installListFiles("linux", "/h"), ["/h/.x-plane/x-plane_install_12.txt", "/h/.x-plane/x-plane_install_11.txt"]);
  assert.equal(installListFiles("win32", "/h", { LOCALAPPDATA: "/la" })[0], path.join("/la", "x-plane_install_12.txt"));
  const files = { "/h/.x-plane/x-plane_install_12.txt": "/games/X-Plane 12/\r\n/old/X-Plane 12\n\n", "/h/.x-plane/x-plane_install_11.txt": "/games/X-Plane 11\n/games/X-Plane 12/\n" };
  const read = (f) => { if (!(f in files)) throw new Error("ENOENT"); return files[f]; };
  assert.deepEqual(listedXPlaneDirs(read, "linux", "/h"), ["/games/X-Plane 12", "/old/X-Plane 12", "/games/X-Plane 11"]);
  // stale lines (X-Plane moved) are skipped; the list comes before the usual folders
  const exists = (p) => ["/games/X-Plane 11/Resources", "/h/X-Plane 12/Output"].includes(p);
  assert.deepEqual(findXPlaneDirs({ exists, readFile: read, platform: "linux", home: "/h" }), ["/games/X-Plane 11", "/h/X-Plane 12"]);
  assert.equal(detectXPlaneDir(exists, "linux", "/h", read), "/games/X-Plane 11");
  assert.equal(detectXPlaneDir(() => false, "linux", "/h", read), "");
});
