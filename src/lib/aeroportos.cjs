// Airport maps from the scenery installed in X-Plane (apt.dat 1100+ format).
// buildIndex scans every Custom Scenery apt.dat in scenery_packs.ini order (the first pack listed wins, as in
// X-Plane) and keeps, per ICAO, the file, byte offset and length of the airport block and its reference point.
// readAirport parses one block: runways (100), pavement outlines (110..116, curves approximated by their nodes),
// the taxi route network with taxiway names (1201/1202) and gates/parking (1300, or 15 in older files).
const fs = require("node:fs");
const path = require("node:path");

function sceneryFiles(xpDir) {
  const ini = path.join(xpDir, "Custom Scenery", "scenery_packs.ini"), files = [];
  let packs = [];
  try { packs = fs.readFileSync(ini, "utf8").split(/\r?\n/).filter((l) => l.startsWith("SCENERY_PACK ")).map((l) => l.slice(13).trim()); } catch {}
  // X-Plane 12 lists its global airports as the token *GLOBAL_AIRPORTS* (they live in Global Scenery);
  // X-Plane 11 has them as a normal pack, Custom Scenery/Global Airports
  const GLOBAL12 = path.join(xpDir, "Global Scenery", "Global Airports");
  for (const p of packs) {
    const dir = p === "*GLOBAL_AIRPORTS*" ? GLOBAL12 : path.isAbsolute(p) ? p : path.join(xpDir, p);
    const f = path.join(dir, "Earth nav data", "apt.dat");
    if (fs.existsSync(f) && !files.includes(f)) files.push(f);
  }
  for (const dir of [GLOBAL12, path.join(xpDir, "Resources", "default scenery", "default apt dat")]) { // lowest priority
    const f = path.join(dir, "Earth nav data", "apt.dat");
    if (fs.existsSync(f) && !files.includes(f)) files.push(f);
  }
  return files;
}

// Streams a file and calls onLine(line, byteOffset); lines are latin1
function scanLines(file, onLine) {
  const fd = fs.openSync(file, "r"), buf = Buffer.alloc(1 << 20);
  let pos = 0, rest = Buffer.alloc(0), restAt = 0, n;
  try {
    while ((n = fs.readSync(fd, buf, 0, buf.length, pos)) > 0) {
      const chunk = Buffer.concat([rest, buf.subarray(0, n)]); let start = 0;
      for (let i = 0; i < chunk.length; i++) if (chunk[i] === 10) { onLine(chunk.toString("latin1", start, i).replace(/\r$/, ""), restAt + start); start = i + 1; }
      rest = Buffer.from(chunk.subarray(start)); restAt += start; pos += n;
    }
    if (rest.length) onLine(rest.toString("latin1").replace(/\r$/, ""), restAt);
  } finally { fs.closeSync(fd); }
}

function buildIndex(xpDir) {
  const index = {};
  for (const file of sceneryFiles(xpDir)) {
    const seen = {}; let cur = null;
    const close = (end) => { if (cur) { cur.len = end - cur.off; if (!(cur.icao in index) && !(cur.icao in seen)) seen[cur.icao] = cur; cur = null; } };
    try { scanLines(file, (line, off) => {
      const c = line.slice(0, 5);
      if (/^(1|16|17) /.test(c)) { close(off); const p = line.trim().split(/\s+/); cur = { icao: p[4], name: p.slice(5).join(" "), file, off, elev: Number(p[1]) }; return; }
      if (line.startsWith("99")) { close(off); return; }
      if (!cur) return;
      if (line.startsWith("1302 datum_lat ")) cur.lat = Number(line.slice(15));
      else if (line.startsWith("1302 datum_lon ")) cur.lon = Number(line.slice(15));
      else if (cur.lat == null && line.startsWith("100 ")) { const p = line.trim().split(/\s+/); cur.lat = (Number(p[9]) + Number(p[18])) / 2; cur.lon = (Number(p[10]) + Number(p[19])) / 2; }
    }); close(fs.statSync(file).size); } catch { cur = null; continue; } // an unreadable apt.dat is skipped, not fatal
    for (const [k, v] of Object.entries(seen)) index[k] = { f: v.file, o: v.off, l: v.len, n: v.name, la: v.lat, lo: v.lon, e: v.elev };
  }
  return index;
}

// Cached on disk; rebuilt when the list of apt.dat files, or the time or size of one, changes
function loadIndex(xpDir, cacheFile) {
  const files = sceneryFiles(xpDir).map((f) => { const st = fs.statSync(f); return [f, st.mtimeMs, st.size]; });
  try { const c = JSON.parse(fs.readFileSync(cacheFile, "utf8")); if (JSON.stringify(c.files) === JSON.stringify(files)) return c.index; } catch {}
  const index = buildIndex(xpDir);
  try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify({ files, index })); } catch {} // no cache: still use it
  return index;
}

// Same as loadIndex, in a worker thread: building the index takes seconds and must not stop the copilot (UDP, callouts)
function loadIndexAsync(xpDir, cacheFile) {
  const { Worker } = require("node:worker_threads");
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { aptIndex: { xpDir, cacheFile } } });
    w.once("message", resolve); w.once("error", reject);
    w.once("exit", (code) => { if (code) reject(new Error(`airport index worker exited with ${code}`)); });
  });
}
{
  const { isMainThread, parentPort, workerData } = require("node:worker_threads");
  if (!isMainThread && workerData?.aptIndex) parentPort.postMessage(loadIndex(workerData.aptIndex.xpDir, workerData.aptIndex.cacheFile));
}

function parseAirport(text, icao) {
  const ap = { icao, runways: [], pavement: [], taxi: { nodes: {}, edges: [], runwayEdges: [] }, gates: [] };
  let ring = null, poly = null, lastEdge = null;
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/), code = p[0];
    if (code === "1" || code === "16" || code === "17") { ap.elev = Number(p[1]); ap.name = p.slice(5).join(" "); }
    else if (code === "1302" && (p[1] === "transition_alt" || p[1] === "transition_level")) ap[p[1] === "transition_alt" ? "transAlt" : "transLevel"] = Number(p[2]) || null;
    else if (code === "100") ap.runways.push({ width: Number(p[1]), ends: [{ id: p[8], lat: +p[9], lon: +p[10] }, { id: p[17], lat: +p[18], lon: +p[19] }] });
    else if (code === "110") { poly = []; ring = []; ap.pavement.push(poly); }
    else if (["111", "112", "113", "114", "115", "116"].includes(code) && ring) {
      ring.push([+(+p[1]).toFixed(6), +(+p[2]).toFixed(6)]);
      if (code === "113" || code === "114") { poly.push(ring); ring = []; }
      if (code === "115" || code === "116") ring = null; // a line, not part of a pavement polygon
    }
    else if (code === "120" || code === "130" || code === "1000" || code === "1300" || code === "1201") ring = code === "1201" || code === "1300" ? ring : null;
    if (code === "1201") ap.taxi.nodes[p[4]] = [+p[1], +p[2]];
    // taxi network edge: n1 n2 oneway|twoway taxiway|runway [name]; runway edges are kept apart (not drawn, not taxied on)
    else if (code === "1202") { lastEdge = [p[1], p[2], p.slice(5).join(" ")]; if (p[4] === "runway") ap.taxi.runwayEdges.push(lastEdge); else ap.taxi.edges.push(lastEdge); }
    // 1204: the edge just read is inside the protected zone of these runways ("1204 departure 09L,27R")
    else if (code === "1204" && lastEdge) (lastEdge[3] ??= []).push(...String(p[2] || "").split(","));
    else if (code === "1300") ap.gates.push({ lat: +p[1], lon: +p[2], hdg: +p[3], type: p[4], name: p.slice(6).join(" ") });
    else if (code === "15" && p.length >= 4) ap.gates.push({ lat: +p[1], lon: +p[2], hdg: +p[3], type: "gate", name: p.slice(4).join(" ") });
  }
  ap.pavement = ap.pavement.filter((x) => x.length && x[0].length > 2);
  return ap;
}

function readAirport(index, icao) {
  const e = index[String(icao || "").toUpperCase()]; if (!e) return null;
  const fd = fs.openSync(e.f, "r"); const buf = Buffer.alloc(e.l);
  try { fs.readSync(fd, buf, 0, e.l, e.o); } finally { fs.closeSync(fd); }
  return { ...parseAirport(buf.toString("latin1"), String(icao).toUpperCase()), lat: e.la, lon: e.lo, source: path.basename(path.dirname(path.dirname(e.f))) };
}

// Nearest airports to a point (nm), for "the airport I am at"
function nearest(index, lat, lon, max = 5) {
  const r = Math.PI / 180, out = [];
  for (const [icao, e] of Object.entries(index)) {
    if (e.la == null || Math.abs(e.la - lat) > 1 || Math.abs(e.lo - lon) > 1.5) continue;
    const d = 3440 * Math.acos(Math.min(1, Math.sin(lat * r) * Math.sin(e.la * r) + Math.cos(lat * r) * Math.cos(e.la * r) * Math.cos((e.lo - lon) * r)));
    out.push({ icao, name: e.n, nm: +d.toFixed(1) });
  }
  return out.sort((a, b) => a.nm - b.nm).slice(0, max);
}

module.exports = { sceneryFiles, buildIndex, loadIndex, loadIndexAsync, parseAirport, readAirport, nearest };
