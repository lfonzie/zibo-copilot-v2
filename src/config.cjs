// Configuration: defaults < config.json (next to package.json, not in git) < environment variables.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const ROOT = path.join(__dirname, "..");

const DEFAULTS = {
  httpPort: 8790,
  // 127.0.0.1 = only this computer. Set "0.0.0.0" to open the app from a phone or tablet on your home network.
  bindAddress: "127.0.0.1",
  xplane: {
    host: "127.0.0.1",
    port: 49000,
    // "udp" (X-Plane 11 and 12, default) or "webapi" (X-Plane 12.1.4+ web API on webApiPort; needs Node 22+)
    transport: "udp",
    // Zibo folder inside X-Plane (xlua helper, textures). Empty = found under Aircraft (b738.acf + Zibo xlua scripts)
    ziboDir: "",
    webApiPort: 8086,
    // X-Plane install folder. Empty = auto-detect (see candidateXPlaneDirs).
    dir: "",
  },
  simbrief: { pilotId: "" },
  // auto | windows | macos | linux | browser | none
  voice: { backend: "auto", windowsVoice: "auto" },
  flightsDir: path.join(ROOT, "flights"),
  // Files the copilot can rebuild (airport index)
  cacheDir: path.join(ROOT, "cache"),
  // Who says 80 knots, V1, rotate and positive rate: "copilot", "zibo" (the Zibo FO voice) or "auto" (Zibo dataref)
  foCallouts: "copilot",
  // Pairing code for phones and tablets (created on first start, not in git). Delete it to unpair every device.
  accessFile: path.join(ROOT, "access-code.txt"),
};

function deepMerge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && typeof a[k] === "object" ? deepMerge(a[k], v) : v;
  }
  return out;
}

function candidateXPlaneDirs(platform = process.platform, home = os.homedir()) {
  if (platform === "win32") return ["C:\\X-Plane 12", "C:\\X-Plane 11", "D:\\X-Plane 12", "D:\\X-Plane 11", path.join(home, "Desktop", "X-Plane 12"), path.join(home, "Desktop", "X-Plane 11")];
  if (platform === "darwin") return [path.join(home, "X-Plane 12"), path.join(home, "X-Plane 11"), path.join(home, "Desktop", "X-Plane 12"), path.join(home, "Desktop", "X-Plane 11"), "/Applications/X-Plane 12", "/Applications/X-Plane 11"];
  return [path.join(home, "X-Plane 12"), path.join(home, "X-Plane 11"), path.join(home, ".steam", "steam", "steamapps", "common", "X-Plane 12"), path.join(home, ".steam", "steam", "steamapps", "common", "X-Plane 11")];
}

// X-Plane keeps the list of its install folders in a text file, one path per line (X-Plane developer docs,
// "How To Programmatically Locate X-Plane"): Windows %LOCALAPPDATA%, macOS ~/Library/Preferences, Linux ~/.x-plane.
// Lines can be stale (X-Plane moved), so each one is checked like the usual folders.
function installListFiles(platform = process.platform, home = os.homedir(), env = process.env) {
  const dir = platform === "win32" ? env.LOCALAPPDATA || path.join(home, "AppData", "Local")
    : platform === "darwin" ? path.join(home, "Library", "Preferences") : path.join(home, ".x-plane");
  return ["x-plane_install_12.txt", "x-plane_install_11.txt"].map((n) => path.join(dir, n));
}

function listedXPlaneDirs(readFile = (f) => fs.readFileSync(f, "utf8"), platform, home, env) {
  const out = [];
  for (const f of installListFiles(platform, home, env)) {
    let text = ""; try { text = readFile(f); } catch { continue; }
    for (const line of String(text).split(/\r?\n/)) {
      const d = line.trim().replace(/[\\/]+$/, "");
      if (d && !out.includes(d)) out.push(d);
    }
  }
  return out;
}

// A folder counts as X-Plane when it has Resources or Output inside
const looksLikeXPlane = (d, exists = fs.existsSync) => !!d && (exists(path.join(d, "Resources")) || exists(path.join(d, "Output")));

// Every X-Plane folder found on this computer: X-Plane's own list first (12, then 11), then the usual folders
function findXPlaneDirs({ exists = fs.existsSync, readFile, platform, home, env } = {}) {
  const all = [...listedXPlaneDirs(readFile, platform, home, env), ...candidateXPlaneDirs(platform, home)];
  return all.filter((d, i) => all.indexOf(d) === i && looksLikeXPlane(d, exists));
}

function detectXPlaneDir(exists = fs.existsSync, platform, home, readFile, env) {
  return findXPlaneDirs({ exists, readFile, platform, home, env })[0] || "";
}

function fromEnv(env) {
  const o = {};
  if (env.ZC_HTTP_PORT) o.httpPort = Number(env.ZC_HTTP_PORT);
  if (env.ZC_BIND) o.bindAddress = env.ZC_BIND;
  if (env.ZC_XP_HOST || env.ZC_XP_PORT || env.ZC_XP_DIR || env.ZC_XP_TRANSPORT || env.ZC_XP_WEBAPI_PORT || env.ZC_ZIBO_DIR) o.xplane = {
    ...(env.ZC_XP_HOST && { host: env.ZC_XP_HOST }),
    ...(env.ZC_XP_TRANSPORT && { transport: env.ZC_XP_TRANSPORT }),
    ...(env.ZC_ZIBO_DIR && { ziboDir: env.ZC_ZIBO_DIR }),
    ...(env.ZC_XP_WEBAPI_PORT && { webApiPort: Number(env.ZC_XP_WEBAPI_PORT) }),
    ...(env.ZC_XP_PORT && { port: Number(env.ZC_XP_PORT) }),
    ...(env.ZC_XP_DIR && { dir: env.ZC_XP_DIR }),
  };
  if (env.ZC_SIMBRIEF_ID) o.simbrief = { pilotId: env.ZC_SIMBRIEF_ID };
  if (env.ZC_VOICE) o.voice = { backend: env.ZC_VOICE };
  if (env.ZC_ACCESS_FILE) o.accessFile = env.ZC_ACCESS_FILE;
  if (env.ZC_FO_CALLOUTS) o.foCallouts = env.ZC_FO_CALLOUTS;
  if (env.ZC_FLIGHTS_DIR) o.flightsDir = env.ZC_FLIGHTS_DIR;
  if (env.ZC_CACHE_DIR) o.cacheDir = env.ZC_CACHE_DIR;
  return o;
}

// The Zibo is installed under Aircraft, one or two folders down (Aircraft/B737-800X, Aircraft/Zibo/B737-800X)
function findZiboDir(xpDir, fsm = fs) {
  if (!xpDir) return "";
  // statSync follows symlinks and Windows junctions; sorted, so the choice is the same on every start
  const list = (d) => { try { return fsm.readdirSync(d).sort().map((n) => path.join(d, n)).filter((p) => { try { return fsm.statSync(p).isDirectory(); } catch { return false; } }); } catch { return []; } };
  // the Laminar 737 also has a b738.acf: the Zibo is the one with its xlua scripts (B738.a_fms, B738.a_AXP_...)
  const has = (d) => fsm.existsSync(path.join(d, "b738.acf")) && (() => { try { return fsm.readdirSync(path.join(d, "plugins", "xlua", "scripts")).some((n) => n.startsWith("B738.a_")); } catch { return false; } })();
  for (const a of list(path.join(xpDir, "Aircraft"))) { if (has(a)) return a; }
  for (const a of list(path.join(xpDir, "Aircraft"))) for (const b of list(a)) if (has(b)) return b;
  return "";
}

function loadConfig({ file = path.join(ROOT, "config.json"), env = process.env, exists = fs.existsSync, readFile } = {}) {
  let user = {};
  if (exists(file)) user = JSON.parse(fs.readFileSync(file, "utf8"));
  const cfg = deepMerge(deepMerge(DEFAULTS, user), fromEnv(env));
  if (!cfg.xplane.dir) cfg.xplane.dir = detectXPlaneDir(exists, undefined, undefined, readFile);
  return cfg;
}

module.exports = { DEFAULTS, loadConfig, findZiboDir, deepMerge, candidateXPlaneDirs, detectXPlaneDir, findXPlaneDirs, installListFiles, listedXPlaneDirs, looksLikeXPlane, fromEnv, ROOT };
