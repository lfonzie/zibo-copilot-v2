// X-Plane 11 adapter: UDP on port 49000 (RREF subscriptions, CMND commands, DREF writes).
// Interface shared with sim-xp12.cjs:
//   subscribe([{ idx, ref, hz }])  hz 0 stops it; ref may be "name[n]" for one array element or one byte of a string
//   onValues = (pairs) => {}       pairs: [[idx, value], ...] as they arrive
//   cmd(name), setRef(name, value), start(ready), close()
const dgram = require("node:dgram");

function createXp11({ host = "127.0.0.1", port = 49000 } = {}) {
  const sock = dgram.createSocket("udp4");
  const cab = (t) => Buffer.from(t + "\0", "latin1");
  const str = (s, n) => { const b = Buffer.alloc(n); b.write(s, 0, "latin1"); return b; };
  const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
  const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
  const send = (buf) => sock.send(buf, port, host);
  // Subscriptions go out paced (40 packets every 15 ms): ~1300 RREF packets sent at once lose some on the local UDP buffer
  const subQueue = []; let subTimer = null;
  const sendPaced = (buf) => { subQueue.push(buf); if (!subTimer) subTimer = setInterval(() => { for (let i = 0; i < 40 && subQueue.length; i++) send(subQueue.shift()); if (!subQueue.length) { clearInterval(subTimer); subTimer = null; } }, 15); };
  const sim = {
    kind: "xp11",
    onValues: () => {},
    subscribe(entries) { for (const e of entries) sendPaced(Buffer.concat([cab("RREF"), i32(e.hz), i32(e.idx), str(e.ref, 400)])); },
    cmd: (c) => send(Buffer.concat([cab("CMND"), Buffer.from(c, "latin1")])),
    setRef: (r, v) => send(Buffer.concat([cab("DREF"), f32(v), str(r, 500)])),
    start(ready) { sock.bind(0, ready); },
    close() { if (subTimer) clearInterval(subTimer); sock.close(); },
  };
  sock.on("message", (m) => {
    if (m.toString("latin1", 0, 4) !== "RREF") return;
    const pairs = [];
    for (let o = 5; o + 8 <= m.length; o += 8) pairs.push([m.readInt32LE(o), m.readFloatLE(o + 4)]);
    sim.onValues(pairs);
  });
  return sim;
}

module.exports = { createXp11 };
