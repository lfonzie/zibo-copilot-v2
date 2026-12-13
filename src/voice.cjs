// Copilot voice (text to speech), one backend per platform, all offline and free.
//   windows: built-in Windows voices (scripts/windows/tts.ps1)
//   macos:   the built-in `say` command
//   linux:   espeak-ng, espeak or spd-say, whichever is installed
//   browser: the web app speaks with the browser voice (any OS, also on the phone)
//   none:    text only, shown in the app log
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");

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

function createVoice(cfg = {}, { platform = process.platform, which = has } = {}) {
  const backend = pickBackend(cfg.backend, platform, which);
  let proc = null;
  const clean = (t) => String(t).replace(/[\r\n]+/g, " ").trim();
  const linuxBin = ["espeak-ng", "espeak", "spd-say"].find(which);

  function speak(text) {
    const t = clean(text);
    if (!t) return;
    if (backend === "windows") {
      if (!proc || proc.exitCode !== null) {
        proc = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "..", "scripts", "windows", "tts.ps1"), "-Voice", cfg.windowsVoice || ""], { stdio: ["pipe", "ignore", "ignore"] });
      }
      proc.stdin.write(t + "\n");
    } else if (backend === "macos") {
      spawn("say", [t], { stdio: "ignore" }).on("error", () => {});
    } else if (backend === "linux" && linuxBin) {
      spawn(linuxBin, linuxBin === "spd-say" ? ["-l", "en", t] : ["-v", "en-us", t], { stdio: "ignore" }).on("error", () => {});
    }
    // browser and none: nothing here; the app reads `say` events from /api/stream
  }

  return { backend, speak, speaksInBrowser: backend === "browser" };
}

module.exports = { pickBackend, createVoice };
