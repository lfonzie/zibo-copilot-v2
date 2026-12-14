// DDS (DXT1 / DXT5, top mip level) to PNG, so the app can use a Zibo texture the browser cannot open.
// Pure JS: node:zlib for the PNG data, no package. A 4096 px texture takes a few seconds, so the result is cached.
const fs = require("node:fs");
const zlib = require("node:zlib");

function decodeDds(buf) {
  const H = buf.readInt32LE(12), W = buf.readInt32LE(16), fcc = buf.toString("ascii", 84, 88);
  if (fcc !== "DXT1" && fcc !== "DXT5") throw new Error(`DDS format ${fcc} not supported`);
  const px = Buffer.alloc(W * H * 4), dxt5 = fcc === "DXT5"; let o = 128;
  const c565 = (v) => [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];
  for (let by = 0; by < H; by += 4) for (let bx = 0; bx < W; bx += 4) {
    let alpha = null;
    if (dxt5) {
      const a0 = buf[o], a1 = buf[o + 1], pal = [a0, a1];
      if (a0 > a1) for (let i = 1; i < 7; i++) pal.push(((7 - i) * a0 + i * a1) / 7); else { for (let i = 1; i < 5; i++) pal.push(((5 - i) * a0 + i * a1) / 5); pal.push(0, 255); }
      let bits = 0n; for (let i = 0; i < 6; i++) bits |= BigInt(buf[o + 2 + i]) << BigInt(8 * i); // 16 x 3-bit indexes
      alpha = new Array(16); for (let i = 0; i < 16; i++) alpha[i] = pal[Number((bits >> BigInt(3 * i)) & 7n)];
      o += 8;
    }
    const v0 = buf.readUInt16LE(o), v1 = buf.readUInt16LE(o + 2), idx = buf.readUInt32LE(o + 4); o += 8;
    const c0 = c565(v0), c1 = c565(v1), pal = [c0, c1];
    if (v0 > v1 || dxt5) pal.push(c0.map((x, i) => (2 * x + c1[i]) / 3), c0.map((x, i) => (x + 2 * c1[i]) / 3));
    else pal.push(c0.map((x, i) => (x + c1[i]) / 2), [0, 0, 0]);
    for (let i = 0; i < 16; i++) {
      const p = ((by + (i >> 2)) * W + bx + (i & 3)) * 4, c = pal[(idx >>> (2 * i)) & 3];
      px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = alpha ? alpha[i] : 255;
    }
  }
  return { width: W, height: H, rgba: px };
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function encodePng({ width, height, rgba }) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(width, 0); ih.writeUInt32BE(height, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

// PNG of a DDS, cached next to `cacheFile` and rebuilt when the DDS changes
function ddsAsPng(ddsFile, cacheFile) {
  const m = fs.statSync(ddsFile).mtimeMs, meta = cacheFile + ".src";
  try { if (fs.readFileSync(meta, "utf8") === `${ddsFile}|${m}` && fs.existsSync(cacheFile)) return cacheFile; } catch {}
  fs.mkdirSync(require("node:path").dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, encodePng(decodeDds(fs.readFileSync(ddsFile))));
  fs.writeFileSync(meta, `${ddsFile}|${m}`);
  return cacheFile;
}

// Same in a worker thread: a 4096 px texture takes seconds and must not stop the copilot (UDP, callouts).
// One conversion per cache file at a time.
const running = new Map();
function ddsAsPngAsync(ddsFile, cacheFile) {
  if (running.has(cacheFile)) return running.get(cacheFile);
  const { Worker } = require("node:worker_threads");
  const p = new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { dds: { ddsFile, cacheFile } } });
    w.once("message", (m) => (m.error ? reject(new Error(m.error)) : resolve(m.file)));
    w.once("error", reject);
    w.once("exit", (code) => { if (code) reject(new Error(`texture worker exited with ${code}`)); });
  }).finally(() => running.delete(cacheFile));
  running.set(cacheFile, p); return p;
}
{
  const { isMainThread, parentPort, workerData } = require("node:worker_threads");
  if (!isMainThread && workerData?.dds) {
    try { parentPort.postMessage({ file: ddsAsPng(workerData.dds.ddsFile, workerData.dds.cacheFile) }); } catch (e) { parentPort.postMessage({ error: e.message }); }
  }
}

module.exports = { decodeDds, encodePng, ddsAsPng, ddsAsPngAsync };
