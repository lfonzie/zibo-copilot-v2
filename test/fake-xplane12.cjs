// Fake X-Plane 12 web API for tests: GET /api/capabilities, GET /api/v3/datarefs|commands?filter[name]=..., and a
// WebSocket at /api/v3 with dataref_subscribe_values, dataref_set_values and command_set_is_active, as documented on
// developer.x-plane.com ("X-Plane Web API"). Values are pushed at 10 Hz. The WebSocket is written by hand (RFC 6455
// text frames) so the tests need no package.
const http = require("node:http");
const crypto = require("node:crypto");

function startFakeXPlane12({ datarefs = {}, commands = {}, port = 0 } = {}) {
  // datarefs: { name: { type, value } }   commands: { name: (values) => {} }
  const refs = new Map(), names = new Map(); let next = 1000;
  for (const [name, d] of Object.entries(datarefs)) { const id = next++; refs.set(id, { name, ...d }); names.set(name, id); }
  const cmdIds = new Map(), cmdById = new Map();
  for (const name of Object.keys(commands)) { const id = next++; cmdIds.set(name, id); cmdById.set(id, name); }
  const received = { set: [], cmd: [] }, lookups = { failed: 0 };
  const value = (name) => refs.get(names.get(name))?.value;
  const set = (name, v) => { const r = refs.get(names.get(name)); if (r) r.value = v; };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x"), out = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (url.pathname === "/api/capabilities") return out(200, { api: { versions: ["v1", "v2", "v3"] }, "x-plane": { version: "12.4.0" } });
    const m = url.pathname.match(/^\/api\/v3\/(datarefs|commands)$/);
    if (m) {
      const want = url.searchParams.getAll("filter[name]");
      const data = m[1] === "datarefs" ? [...names].filter(([n]) => want.includes(n)).map(([name, id]) => ({ id, name, value_type: refs.get(id).type }))
        : [...cmdIds].filter(([n]) => want.includes(n)).map(([name, id]) => ({ id, name }));
      // like X-Plane: one unknown name fails the whole request
      const unknown = want.find((n) => !(m[1] === "datarefs" ? names : cmdIds).has(n));
      if (unknown) { lookups.failed++; return out(404, { error_code: m[1] === "datarefs" ? "invalid_dataref_name" : "invalid_command_name", error_message: `${m[1] === "datarefs" ? "Dataref" : "Command"} ${unknown} doesn't exist` }); }
      return out(200, { data });
    }
    out(404, { error_code: "not_found" });
  });
  const sockets = new Set();
  server.on("upgrade", (req, socket) => {
    const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const conn = { socket, subs: new Map() }; sockets.add(conn);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 2) {
        let len = buf[1] & 127, off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
        const masked = buf[1] & 128, total = off + (masked ? 4 : 0) + len; if (buf.length < total) break;
        const opcode = buf[0] & 15, mask = masked ? buf.subarray(off, off + 4) : null, payload = Buffer.from(buf.subarray(off + (masked ? 4 : 0), total));
        if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
        buf = buf.subarray(total);
        if (opcode === 8) { socket.end(); return; }
        if (opcode === 1) handle(conn, JSON.parse(payload.toString("utf8")));
      }
    });
    socket.on("close", () => sockets.delete(conn)); socket.on("error", () => {});
  });
  const sendWs = (conn, obj) => {
    const p = Buffer.from(JSON.stringify(obj)), head = p.length < 126 ? Buffer.from([0x81, p.length]) : p.length < 65536 ? Buffer.from([0x81, 126, p.length >> 8, p.length & 255]) : null;
    if (!head) { const h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); conn.socket.write(Buffer.concat([h, p])); } else conn.socket.write(Buffer.concat([head, p]));
  };
  function handle(conn, m) {
    if (m.type === "dataref_subscribe_values") for (const d of m.params.datarefs) conn.subs.set(d.id, d.index ?? null);
    else if (m.type === "dataref_set_values") for (const d of m.params.datarefs) {
      const r = refs.get(d.id); received.set.push([r?.name, d.value, d.index]);
      if (r) { if (d.index != null) { r.value = [...r.value]; r.value[d.index] = d.value; } else r.value = d.value; }
    } else if (m.type === "command_set_is_active") for (const c of m.params.commands) { const name = cmdById.get(c.id); received.cmd.push(name); commands[name]?.({ value, set }); }
    sendWs(conn, { req_id: m.req_id, type: "result", success: true });
  }
  const timer = setInterval(() => {
    for (const conn of sockets) {
      const data = {};
      for (const [id, index] of conn.subs) { const r = refs.get(id); if (!r) continue;
        data[id] = r.type === "data" ? Buffer.from(String(r.value), "latin1").toString("base64") : Array.isArray(index) ? index.map((i) => r.value[i]) : r.value; }
      if (Object.keys(data).length) sendWs(conn, { type: "dataref_update_values", data });
    }
  }, 100);
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({
    port: server.address().port, value, set, received, lookups,
    // a dataref that appears later (the aircraft finished loading)
    addDataref: (name, d) => { const id = next++; refs.set(id, { name, ...d }); names.set(name, id); },
    close: () => { clearInterval(timer); for (const c of sockets) c.socket.destroy(); server.close(); },
  })));
}

module.exports = { startFakeXPlane12 };
