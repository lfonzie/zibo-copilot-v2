// Copilot voice (text to speech), one backend per platform, all offline and free.
//   windows: built-in Windows voices (scripts/windows/tts.ps1)
//   macos:   the built-in `say` command
//   linux:   espeak-ng, espeak or spd-say, whichever is installed
//   browser: the web app speaks with the browser voice (any OS, also on the phone)
//   none:    text only, shown in the app log
// The system backends speak one line at a time from a priority queue (src/lib/fala.cjs): a warning is never stuck
// behind a long checklist readback, and an old routine line is dropped.
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const { createSpeechQueue } = require("./lib/fala.cjs");

const has = (bin) => {
  try { return spawnSync(process.platform === "win32" ? "where" : "which", [bin], { stdio: "ignore" }).status === 0; } catch { return false; }
};

function pickBackend(wanted = "auto", platform = process.platform, which = has) {
  if (wanted && wanted !== "auto") return wanted;
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  if (platform === "linux") return ["espeak-ng", "espeak", "spd-say"].some(which) ? "linux" : "browser";
  return "browser";
}

// spawnFn is injectable for tests
function createVoice(cfg = {}, { platform = process.platform, which = has, spawnFn = spawn, watchdogMs = 15000 } = {}) {
  const backend = pickBackend(cfg.backend, platform, which);
  const clean = (t) => String(t).replace(/[\r\n]+/g, " ").trim();
  const linuxBin = ["espeak-ng", "espeak", "spd-say"].find(which);
  const queued = backend === "windows" || backend === "macos" || (backend === "linux" && !!linuxBin);
  const speech = createSpeechQueue();
  let proc = null, cur = null, busy = false, since = 0, recent = [], line = 0, current = null, coldStart = false;

  // each spoken line has a number: a late "done" or exit of a line the watchdog already gave up is ignored
  function done(n) { if (n !== line || !busy) return; busy = false; current = null; coldStart = false; pump(); }
  // tts.ps1 stays running and answers "done" after each line
  function startWindows() {
    const p = spawnFn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "..", "scripts", "windows", "tts.ps1"), "-Voice", cfg.windowsVoice || "auto"], { stdio: ["pipe", "pipe", "ignore"] });
    proc = p;
    let buf = "";
    p.stdout.on("data", (d) => { if (p !== proc) return; buf += d; let i; while ((i = buf.indexOf("done")) >= 0) { buf = buf.slice(i + 4); done(line); } });
    const gone = () => { if (p !== proc) return; proc = null; done(line); };
    p.on("exit", gone); p.on("error", gone);
    p.stdin.on("error", () => {});
  }
  function pump() {
    if (busy) return;
    const n = speech.next(); if (!n) return;
    busy = true; since = Date.now(); const n0 = ++line; current = n.text;
    recent = [...recent.filter((x) => Date.now() - x.at < 6000), { text: n.text, at: Date.now() }];
    if (backend === "windows") { if (!proc) { startWindows(); coldStart = true; } proc.stdin.write(n.text + "\n"); return; }
    const p = backend === "macos" ? spawnFn("say", [n.text], { stdio: "ignore" })
      : spawnFn(linuxBin, linuxBin === "spd-say" ? ["-w", "-l", "en", n.text] : ["-v", "en-us", n.text], { stdio: "ignore" });
    cur = p; let ended = false; const end = () => { if (!ended) { ended = true; if (cur === p) cur = null; done(n0); } };
    p.on("exit", end); p.on("error", end);
  }
  // watchdog: a line never takes this long; if the speaker died silently, move on
  // (the stuck speaker is stopped: tts.ps1 is restarted so it holds no extra line)
  const wd = queued ? setInterval(() => {
    // the first line of a new tts.ps1 also waits for PowerShell and the voice to load (slow on a cold start)
    if (!busy || Date.now() - since <= watchdogMs * (coldStart ? 3 : 1)) return;
    if (proc) { const p = proc; proc = null; try { p.kill(); } catch {} }
    if (cur) { const p = cur; cur = null; try { p.kill(); } catch {} } // macOS/Linux: no overlap with the next line
    done(line);
  }, 500) : null;
  if (wd?.unref) wd.unref();

  function speak(text, { keep = false } = {}) {
    const t = clean(text);
    if (!t || !queued) return; // browser and none: the app reads `say` events from /api/stream
    speech.push(t, Date.now(), undefined, keep); pump();
  }

  return {
    backend, speak, speaksInBrowser: backend === "browser",
    // for the PC voice listener: the copilot is talking, and what it said in the last 6 s (not a pilot command)
    speaking: () => busy || speech.length > 0,
    // this line is being spoken or still waits in the queue
    saying: (text) => queued && (current === clean(text) || speech.has(clean(text))),
    // "cancel": what waits is dropped, except warnings; the line being spoken ends normally
    flush: () => speech.flush(),
    recent: () => recent.filter((x) => Date.now() - x.at < 6000).map((x) => x.text),
  };
}

module.exports = { pickBackend, createVoice };
