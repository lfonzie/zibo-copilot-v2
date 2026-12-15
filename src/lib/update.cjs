// Update from the app (Settings, only on the PC): the newest copilot is downloaded from the GitHub repository named
// in package.json ("repository"), as the tar.gz GitHub makes of a commit, and its files are written over this copy.
// The pilot's own files are never touched: config.json, access-code.txt, flights/, cache/, runtime/ (Node.js and the
// installed version stamp). A git clone is not updated this way (use git pull).
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

// Paths (first part of the relative path) that belong to the pilot or this computer
const KEEP = new Set(["config.json", "access-code.txt", "flights", "cache", "runtime", ".git", "node_modules"]);

// "https://github.com/owner/name(.git)" or { url } -> { owner, name } (null if it is not a GitHub repository)
function repoOf(repository) {
  const url = typeof repository === "string" ? repository : repository?.url;
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(url || ""));
  return m ? { owner: m[1], name: m[2] } : null;
}

const field = (b, off, len) => { const s = b.subarray(off, off + len); const z = s.indexOf(0); return (z < 0 ? s : s.subarray(0, z)).toString("utf8"); };
const octal = (b, off, len) => parseInt(field(b, off, len).trim() || "0", 8);

// pax extended header: "<len> key=value\n" records
function paxRecords(buf) {
  const out = {}; let i = 0;
  while (i < buf.length) {
    const sp = buf.indexOf(0x20, i); if (sp < 0) break;
    const len = parseInt(buf.subarray(i, sp).toString(), 10); if (!(len > 0)) break;
    const rec = buf.subarray(sp + 1, i + len - 1).toString("utf8"); const eq = rec.indexOf("=");
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}

// Reads a (gunzipped) tar: [{ path, type: "file" | "dir", mode, data }]. Links and other kinds are skipped.
function parseTar(buf) {
  const out = []; let off = 0, pax = {}, longName = null, ended = false;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((x) => x === 0)) { ended = true; break; }
    const sum = octal(h, 148, 8); let calc = 0;
    for (let i = 0; i < 512; i++) calc += i >= 148 && i < 156 ? 32 : h[i];
    if (sum !== calc) throw new Error("damaged download (tar header checksum)");
    const size = octal(h, 124, 12), type = String.fromCharCode(h[156] || 48);
    const data = buf.subarray(off + 512, off + 512 + size);
    if (data.length !== size) throw new Error("damaged download (file cut short)");
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "g") continue; // global header (GitHub puts the commit id there)
    if (type === "x") { pax = paxRecords(data); continue; }
    if (type === "L") { longName = field(data, 0, data.length); continue; }
    const prefix = field(h, 345, 155), name = field(h, 0, 100);
    const p = pax.path || longName || (prefix ? `${prefix}/${name}` : name);
    pax = {}; longName = null;
    if (type === "0" || type === "\0" || type === "7") out.push({ path: p, type: "file", mode: octal(h, 100, 8), data });
    else if (type === "5") out.push({ path: p, type: "dir", mode: octal(h, 100, 8), data: null });
  }
  if (!ended) throw new Error("damaged download (archive cut short)");
  return out;
}

// Files to write: the first folder (owner-name-sha/) removed; kept paths, absolute paths and ".." refused or skipped.
// Throws if the download does not look like the copilot.
function plan(entries) {
  const files = [];
  for (const e of entries) {
    if (e.type !== "file") continue;
    const parts = e.path.split("/").filter(Boolean).slice(1);
    if (!parts.length) continue;
    if (parts.some((p) => p === ".." || p === "." || p.includes("\\") || p.includes(":"))) throw new Error(`unsafe path in the download: ${e.path}`);
    if (KEEP.has(parts[0])) continue;
    files.push({ rel: parts.join("/"), mode: e.mode, data: e.data });
  }
  for (const need of ["package.json", "src/server.cjs", "public/index.html"]) if (!files.some((f) => f.rel === need)) throw new Error(`the download is not the copilot (no ${need})`);
  return files;
}

// Two steps: every file is first written next to its target (name.update-tmp); only when all are written are they
// renamed into place. A failure in the first step removes the temporary files and changes nothing; a running script
// keeps its old copy.
function apply(root, files, { platform = process.platform } = {}) {
  const staged = [];
  try {
    for (const f of files) {
      const dst = path.join(root, ...f.rel.split("/"));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const tmp = `${dst}.update-tmp`;
      fs.writeFileSync(tmp, f.data);
      staged.push([tmp, dst]);
      if (platform !== "win32") fs.chmodSync(tmp, f.mode & 0o111 ? 0o755 : 0o644);
    }
  } catch (e) {
    for (const [tmp] of staged) { try { fs.unlinkSync(tmp); } catch {} }
    throw e;
  }
  // a file held for a moment (antivirus on Windows) gets a few tries; the others go on, and the pilot is told to retry
  const failed = [];
  for (const [tmp, dst] of staged) {
    let ok = false;
    for (let i = 0; i < 5 && !ok; i++) { try { fs.renameSync(tmp, dst); ok = true; } catch { const t = Date.now() + 200; while (Date.now() < t); } }
    if (!ok) { failed.push(path.relative(root, dst)); try { fs.unlinkSync(tmp); } catch {} }
  }
  if (failed.length) throw new Error(`${failed.length} file(s) could not be replaced (${failed.slice(0, 3).join(", ")}): press Update now again`);
  return staged.length;
}

const gunzip = (buf) => zlib.gunzipSync(buf);

// The installed version, written after each update (unknown for a copy unzipped by hand)
function readStamp(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } }
function writeStamp(file, v) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(v, null, 2) + "\n"); }

module.exports = { KEEP, repoOf, parseTar, plan, apply, gunzip, readStamp, writeStamp, paxRecords };
