// X-Plane 12 adapter: the official local web API (REST + WebSocket on port 8086, developer.x-plane.com
// "X-Plane Web API", 12.1.1+; commands need v2, 12.1.4+). Same interface as sim-xp11.cjs, so the server does not
// know which simulator it talks to.
//  * dataref and command ids are looked up by name (GET /api/<v>/datarefs?filter[name]=..., ids are per session)
//  * values: WebSocket dataref_subscribe_values / dataref_update_values (10 Hz, only changed values after the first)
//  * "name[n]" entries: one element of an array dataref; for a "data" (string) dataref, byte n of the decoded base64
//  * writes: dataref_set_values; commands: command_set_is_active with duration 0 (press and release)
function createXp12({ host = "127.0.0.1", port = 8086, log = () => {}, retryMs = 30000, connectTimeoutMs = 5000 } = {}) {
  const base = `http://${host.includes(":") ? `[${host}]` : host}:${port}`;
  let flushRun = null, flushAgain = false;
  let ver = "v2", verKnown = false, ws = null, wsReady = null, reqId = 1, flushing = null;
  const refs = new Map();      // name -> { id, type }
  const cmds = new Map();      // name -> id
  const wanted = new Map();    // idx -> { name, index } currently subscribed
  const byId = new Map();      // dataref id -> { type, scalar: [idx], elems: Map(index -> [idx]) }
  const parse = (ref) => { const m = ref.match(/^(.+)\[(\d+)\]$/); return m ? { name: m[1], index: Number(m[2]) } : { name: ref, index: null }; };

  async function getJson(path) {
    // a time limit: an X-Plane that accepts the connection but does not answer must not hold the copilot
    const r = await fetch(base + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.json();
  }
  // A lookup with one unknown name fails as a whole (404 invalid_dataref_name), so a failed batch is retried one name at
  // a time. Names not found are asked again after RETRY_MS (the aircraft may still be loading) and logged once.
  const RETRY_MS = retryMs, notFound = new Map(), logged = new Set();
  async function lookupBatch(kind, part, map) {
    const q = part.map((n) => `filter[name]=${encodeURIComponent(n)}`).join("&");
    const j = await getJson(`/api/${ver}/${kind}?${q}&fields=id,name${kind === "datarefs" ? ",value_type" : ""}`);
    for (const d of j.data || []) { map.set(d.name, kind === "datarefs" ? { id: d.id, type: d.value_type } : d.id); notFound.delete(`${kind}:${d.name}`); }
  }
  async function lookup(kind, names, map) {
    const now = Date.now();
    const missing = [...new Set(names)].filter((n) => !map.has(n) && !(now - (notFound.get(`${kind}:${n}`) ?? -Infinity) < RETRY_MS * 0.8)); // 0.8: the retry timer's own tick is not skipped
    for (let i = 0; i < missing.length; i += 40) {
      const part = missing.slice(i, i + 40);
      try { await lookupBatch(kind, part, map); continue; } catch (e) {
        if (e.status !== 404) { log(`XP12 ${kind} lookup: ${e.message}`); return; } // X-Plane not answering: try again later
      }
      const fresh = [];
      for (const n of part) {
        try { await lookupBatch(kind, [n], map); } catch (e) {
          if (e.status !== 404) { log(`XP12 ${kind} lookup: ${e.message}`); return; }
          notFound.set(`${kind}:${n}`, Date.now());
          if (!logged.has(`${kind}:${n}`)) { logged.add(`${kind}:${n}`); fresh.push(n); }
        }
      }
      // one line per batch (the aircraft may not be loaded yet: many names at once)
      if (fresh.length) log(`XP12: ${fresh.length} ${kind} not found yet (${fresh.slice(0, 3).join(", ")}${fresh.length > 3 ? ", ..." : ""}); asked again every ${Math.round(RETRY_MS / 1000)} s`);
    }
  }
  let warnedNoWs = false;
  function connect() {
    // WebSocket is built into Node 22 and later (Node 21 behind a flag); with an older Node the web API cannot be used
    if (typeof WebSocket !== "function") {
      if (!warnedNoWs) { warnedNoWs = true; log("X-Plane web API needs Node 22 or later (no WebSocket in this Node). Use xplane.transport \"udp\"."); }
      return Promise.resolve(false);
    }
    if (wsReady) return wsReady;
    wsReady = (async () => {
      await null; // wsReady is set before anything below can reset it
      // highest API version this X-Plane offers (v3 on 12.4, v2 on 12.1.4), asked until X-Plane answers once
      if (!verKnown) {
        try { const c = await getJson("/api/capabilities"); const v = c?.api?.versions || []; ver = v.includes("v3") ? "v3" : v.includes("v2") ? "v2" : "v1"; verKnown = true; }
        catch { /* X-Plane not running yet: v2 is tried; the next connect asks again */ }
      }
      return new Promise((resolve) => {
        let me;
        try { me = new WebSocket(`ws://${host.includes(":") ? `[${host}]` : host}:${port}/api/${ver}`); } // IPv6 needs brackets
        catch (e) { log(`XP12 WebSocket: ${e.message}`); wsReady = null; return resolve(false); }
        ws = me;
        // Node 22 fires only "error" (no "close") on a refused connection, so error, close and a timeout all end it;
        // ids change when X-Plane restarts, so everything is looked up again on the next connection
        let ended = false;
        const end = () => {
          if (ended) return; ended = true; clearTimeout(timer);
          if (ws === me) { ws = null; wsReady = null; refs.clear(); cmds.clear(); byId.clear(); notFound.clear(); }
          try { me.close(); } catch {}
          resolve(false);
        };
        const timer = setTimeout(end, connectTimeoutMs);
        me.onopen = () => { clearTimeout(timer); resolve(true); };
        me.onerror = end; me.onclose = end;
        me.onmessage = (ev) => {
          let m; try { m = JSON.parse(ev.data); } catch { return; }
          if (m.type === "dataref_update_values") onUpdate(m.data || {});
          else if (m.type === "result" && m.success === false) log(`XP12 error ${m.error_code}: ${m.error_message}`);
        };
      });
    })();
    return wsReady;
  }
  const sendWs = (type, params) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ req_id: reqId++ % 2147483647, type, params })); };
  function onUpdate(data) {
    const pairs = [];
    for (const [idStr, val] of Object.entries(data)) {
      const sub = byId.get(Number(idStr)); if (!sub) continue;
      if (sub.type === "data") {
        const bytes = Buffer.from(String(val), "base64");
        for (const [index, idxs] of sub.elems) for (const idx of idxs) pairs.push([idx, index < bytes.length ? bytes[index] : 0]);
        for (const idx of sub.scalar) pairs.push([idx, bytes.length]);
      } else if (Array.isArray(val)) {
        const order = [...sub.elems.keys()].sort((a, b) => a - b); // values come in index order
        order.forEach((index, k) => { for (const idx of sub.elems.get(index)) pairs.push([idx, Number(val[k])]); });
      } else for (const idx of sub.scalar) pairs.push([idx, Number(val)]);
    }
    if (pairs.length) sim.onValues(pairs);
  }
  const sim = {
    kind: "xp12",
    onValues: () => {},
    // calls within 50 ms are merged into one lookup and one subscription message
    subscribe(entries) {
      for (const e of entries) { if (e.hz > 0) wanted.set(e.idx, parse(e.ref)); else wanted.delete(e.idx); }
      if (!flushing) flushing = setTimeout(() => { flushing = null; sim.flush(); }, 50);
    },
    // one flush at a time: a call while one runs asks for one more pass afterwards
    flush() {
      if (flushRun) { flushAgain = true; return flushRun; }
      flushRun = (async () => { do { flushAgain = false; await sim.flushOnce(); } while (flushAgain); })().finally(() => { flushRun = null; });
      return flushRun;
    },
    async flushOnce() {
      if (!(await connect())) return;
      await lookup("datarefs", [...wanted.values()].map((w) => w.name), refs);
      byId.clear();
      for (const [idx, w] of wanted) {
        const r = refs.get(w.name); if (!r) continue;
        const sub = byId.get(r.id) || { type: r.type, scalar: [], elems: new Map() }; byId.set(r.id, sub);
        if (w.index == null) sub.scalar.push(idx); else (sub.elems.get(w.index) || sub.elems.set(w.index, []).get(w.index)).push(idx);
      }
      const list = [...byId].map(([id, sub]) => (sub.type === "data" || !sub.elems.size ? { id } : { id, index: [...sub.elems.keys()].sort((a, b) => a - b) }));
      if (list.length) sendWs("dataref_subscribe_values", { datarefs: list });
    },
    cmd(name) {
      (async () => { if (!(await connect())) return; await lookup("commands", [name], cmds); const id = cmds.get(name);
        if (id) sendWs("command_set_is_active", { commands: [{ id, is_active: true, duration: 0 }] }); })(); // a missing name is logged by lookup
    },
    setRef(ref, value) {
      (async () => { if (!(await connect())) return; const { name, index } = parse(ref); await lookup("datarefs", [name], refs); const r = refs.get(name);
        if (!r) return log(`XP12: no dataref ${name}`);
        const v = /int/.test(r.type) ? Math.round(value) : value;
        sendWs("dataref_set_values", { datarefs: [index == null ? { id: r.id, value: v } : { id: r.id, value: v, index }] }); })();
    },
    close() { clearInterval(retry); if (flushing) clearTimeout(flushing); flushing = null; if (ws) try { ws.close(); } catch {} },
    start(ready) { ready(); },
  };
  // datarefs not found yet (the Zibo still loading) are asked again here: the server re-subscribes only when no value
  // arrives, and sim/ values keep arriving while the aircraft loads
  const retry = setInterval(() => { if (notFound.size && wanted.size && !flushing) sim.flush(); }, RETRY_MS);
  if (retry.unref) retry.unref();
  return sim;
}

module.exports = { createXp12 };
