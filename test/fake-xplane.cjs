// Fake X-Plane for tests: speaks the same UDP protocol the copilot uses (RREF, DREF, CMND) without the sim.
// Datarefs start at the values given; DREF writes change them; CMND calls run optional handlers.
// Use: const sim = await startFakeXPlane({ port, values, commands }); ... sim.close()
const dgram = require("node:dgram");

function startFakeXPlane({ port = 0, values = {}, commands = {}, hz = 10 } = {}) {
  const sock = dgram.createSocket("udp4");
  const subs = new Map(); // "addr:port" -> Map(idx -> dataref)
  const vals = { ...values };
  const received = { cmnd: [], dref: [] };
  let silent = false;
  const readonly = new Set(); // datarefs that ignore DREF writes, like a Zibo dataref the plugin overwrites
  const cstr = (b, off) => { const end = b.indexOf(0, off); return b.toString("latin1", off, end < 0 ? b.length : end); };
  sock.on("message", (m, rinfo) => {
    const head = m.toString("latin1", 0, 4), key = `${rinfo.address}:${rinfo.port}`;
    if (head === "RREF") {
      const freq = m.readInt32LE(5), idx = m.readInt32LE(9), ref = cstr(m, 13);
      if (!subs.has(key)) subs.set(key, { addr: rinfo, refs: new Map() });
      if (freq > 0) subs.get(key).refs.set(idx, ref); else subs.get(key).refs.delete(idx);
    } else if (head === "DREF") {
      const v = m.readFloatLE(5), ref = cstr(m, 9);
      received.dref.push([ref, v]); if (!readonly.has(ref)) vals[ref] = v;
    } else if (head === "CMND") {
      const c = cstr(m, 5); received.cmnd.push(c);
      if (commands[c]) commands[c](vals);
    }
  });
  const timer = setInterval(() => {
    if (silent) return;
    for (const { addr, refs } of subs.values()) {
      const entries = [...refs.entries()];
      for (let i = 0; i < entries.length; i += 100) {
        const chunk = entries.slice(i, i + 100), buf = Buffer.alloc(5 + chunk.length * 8);
        buf.write("RREF", 0, "latin1"); buf[4] = 0x2c;
        chunk.forEach(([idx, ref], j) => { buf.writeInt32LE(idx, 5 + j * 8); buf.writeFloatLE(Number(vals[ref] ?? 0), 9 + j * 8); });
        sock.send(buf, addr.port, addr.address);
      }
    }
  }, 1000 / hz);
  return new Promise((resolve) => sock.bind(port, "127.0.0.1", () => resolve({
    port: sock.address().port, values: vals, received,
    setSilent: (s) => { silent = s; }, readonly,
    subscriptions: () => [...subs.values()].reduce((n, s) => n + s.refs.size, 0),
    close: () => { clearInterval(timer); sock.close(); },
  })));
}

module.exports = { startFakeXPlane };
