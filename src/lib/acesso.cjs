// Local access control for the copilot server.
// * This PC (loopback) needs no login: the voice listener and the browser on the PC keep working as before.
// * Any other device (the phone on the Wi-Fi) must be paired once: open the pairing link shown on the PC; it stores
//   a cookie with the pairing code. Without it every request gets 401.
// * Against other web pages: a POST that carries an Origin from another site is refused (a page open in the PC
//   browser could otherwise send cockpit commands to localhost), and so is a Host that is not localhost or an IP
//   address (DNS rebinding).
// The code lives in access-code.txt next to config.json (not in git). Delete the file to unpair every device.
const fs = require("node:fs");
const crypto = require("node:crypto");

const COOKIE = "copilot_pair";

function loadOrCreateCode(file) {
  try { const c = fs.readFileSync(file, "utf8").trim(); if (/^[a-f0-9]{32,}$/.test(c)) return c; } catch {}
  const c = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(file, c + "\n", { mode: 0o600 });
  return c;
}

const isLoopback = (addr) => addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";

// Host header must be localhost or an IP literal (with optional port)
function hostAllowed(host) {
  if (!host) return false;
  const h = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":");
}

function sameCode(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function cookieValue(header, name) {
  for (const part of String(header || "").split(";")) { const [k, ...v] = part.trim().split("="); if (k === name) return decodeURIComponent(v.join("=")); }
  return null;
}

// Returns { ok: true } or { ok: false, status, text }
function check(req, code) {
  const addr = req.socket?.remoteAddress || "";
  if (!hostAllowed(req.headers.host)) return { ok: false, status: 403, text: "Host not allowed" };
  const origin = req.headers.origin;
  if (origin && req.method !== "GET") {
    let oh = null; try { oh = new URL(origin).host; } catch {}
    if (oh !== req.headers.host) return { ok: false, status: 403, text: "Cross-site request refused" };
  }
  if (isLoopback(addr)) return { ok: true };
  if (sameCode(cookieValue(req.headers.cookie, COOKIE), code) || sameCode(req.headers["x-copilot-pair"], code)) return { ok: true };
  return { ok: false, status: 401, text: "This device is not paired. Open the pairing link shown on the PC." };
}

// GET /pair?code=... from a phone: on success sets the cookie (1 year) and goes to the app
function pairCookie(code) {
  return `${COOKIE}=${encodeURIComponent(code)}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Strict`;
}

module.exports = { loadOrCreateCode, check, sameCode, pairCookie, hostAllowed, isLoopback, COOKIE };
