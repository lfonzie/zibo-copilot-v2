// Taxi route from an ATC instruction, on the taxi network of the installed scenery (apt.dat 1201/1202/1204).
// "taxi via alpha bravo hold short two seven right", "taxi to runway 27R via A B", "taxi via A, B1, CC hold short 09L"
const PHONETIC = { alpha: "A", alfa: "A", bravo: "B", charlie: "C", delta: "D", echo: "E", foxtrot: "F", golf: "G", hotel: "H", india: "I",
  juliet: "J", juliett: "J", kilo: "K", lima: "L", mike: "M", november: "N", oscar: "O", papa: "P", quebec: "Q", romeo: "R", sierra: "S",
  tango: "T", uniform: "U", victor: "V", whiskey: "W", whisky: "W", xray: "X", "x-ray": "X", yankee: "Y", zulu: "Z" };
const DIGIT = { zero: "0", one: "1", two: "2", three: "3", tree: "3", four: "4", five: "5", fife: "5", six: "6", seven: "7", eight: "8", nine: "9", niner: "9" };
const SIDE = { left: "L", right: "R", center: "C", centre: "C" };

// "two seven right" / "27R" / "runway 09 left" -> "27R" / "09L"
function runwayFrom(words) {
  const w = words.filter((x) => x !== "runway"); let num = "", side = "";
  for (const x of w) {
    if (/^\d{1,2}[lrc]?$/i.test(x)) { const m = x.match(/^(\d{1,2})([lrc]?)$/i); num += m[1]; side = side || m[2].toUpperCase(); }
    else if (DIGIT[x]) num += DIGIT[x]; else if (SIDE[x]) side = SIDE[x];
  }
  return num ? num.padStart(2, "0") + side : null;
}

// tokens of the "via" part: letters and digits, each phonetic word one letter, digits join the letter before ("alpha one" -> A1)
function viaTokens(words) {
  const out = [];
  for (const raw of words) {
    for (const x of raw.split(/,/).filter(Boolean)) {
      if (PHONETIC[x]) out.push(PHONETIC[x]);
      else if (DIGIT[x] && out.length) out[out.length - 1] += DIGIT[x];
      else if (/^\d{1,3}$/.test(x) && out.length) out[out.length - 1] += x; // typed "A 1" = A1
      else if (/^[a-z]{1,3}\d{0,3}[a-z]?$/i.test(x)) out.push(x.toUpperCase());
    }
  }
  return out;
}

// "taxi via ... hold short ..." / "taxi to runway R via ..." -> { via: [tokens], hold: "27R" | null } or null
function parseTaxi(text) {
  const t = String(text || "").toLowerCase().replace(/[.]/g, " ").replace(/,/g, " , ").replace(/\s+/g, " ").trim();
  const m = t.match(/^taxi (?:to (?:runway )?(.+?) )?via (.+?)(?: (?:and )?hold short(?: of)?(?: runway)? (.+))?$/);
  if (!m) return null;
  // groups split by commas: "A, B" are two taxiways even where the airport has an "AB"
  const via = [], breaks = [];
  for (const g of m[2].split(",")) {
    const toks = viaTokens(g.split(" ").filter((x) => x && !["and", "then", "to"].includes(x)));
    if (toks.length) { if (via.length) breaks.push(via.length); via.push(...toks); }
  }
  if (!via.length) return null;
  return { via, breaks, hold: runwayFrom((m[3] || m[1] || "").split(" ").filter(Boolean)) };
}

// Joins spoken letters into the taxiway names this airport has ("C", "C" -> "CC" when CC exists and C is not meant)
// `breaks`: token indexes that start a new comma group; letters are never joined across them
function resolveNames(tokens, names, breaks = []) {
  const set = new Set(names.map((n) => n.toUpperCase())), out = [];
  for (let i = 0; i < tokens.length;) {
    let took = 0;
    const nextBreak = breaks.filter((b) => b > i).reduce((a, b) => Math.min(a, b), tokens.length);
    for (let k = Math.min(3, nextBreak - i); k >= 1; k--) { const s = tokens.slice(i, i + k).join(""); if (set.has(s)) { out.push(s); took = k; break; } }
    if (!took) { out.push(tokens[i]); took = 1; }
    i += took;
  }
  return out;
}

const R = Math.PI / 180;
const meters = (a, b) => { const dx = (b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * R) * 111320, dy = (b[0] - a[0]) * 111320; return Math.hypot(dx, dy); };
const hotFor = (edge, rwy) => !!rwy && (edge[3] || []).some((r) => r.split(/[,/]/).includes(rwy));

// Shortest path from the node nearest to `pos` that follows the taxiways in order and stops before entering the
// protected zone of `hold`. Connectors with other names (ramp, apron) are allowed only before the first taxiway.
function findRoute(taxi, pos, via, hold) {
  const nodes = taxi.nodes, adj = new Map(), add = (a, b, e) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, e]); };
  for (const e of taxi.edges) { add(e[0], e[1], e); add(e[1], e[0], e); }
  let start = null, best = Infinity;
  for (const [id, ll] of Object.entries(nodes)) if (adj.has(id)) { const d = meters(pos, ll); if (d < best) { best = d; start = id; } }
  if (!start) return { ok: false, text: "No taxi network at this airport" };
  const last = via.length - 1, key = (n, i) => `${n}|${i}`, dist = new Map([[key(start, -1), 0]]), prev = new Map();
  const heap = [[0, start, -1]]; let goal = null;
  while (heap.length) {
    heap.sort((a, b) => a[0] - b[0]); const [d, n, i] = heap.shift();
    if (d > (dist.get(key(n, i)) ?? Infinity)) continue;
    // goal: on the last taxiway, at a node where an edge into the hold-short runway zone starts, not already inside it
    if (i === last && hold && (adj.get(n) || []).some(([, e]) => hotFor(e, hold))) { goal = key(n, i); break; }
    if (i === last && !hold) { goal = key(n, i); } // without a runway: just reach the last taxiway
    for (const [m, e] of adj.get(n) || []) {
      const name = (e[2] || "").toUpperCase(); let j = null, cost = meters(nodes[n], nodes[m]);
      if (i >= 0 && name === via[i]) j = i;
      else if (i + 1 <= last && name === via[i + 1]) j = i + 1;
      else if (i === -1) { j = -1; cost *= 3; } // ramp connectors before the first taxiway cost more
      if (j === null) continue;
      if (hold && hotFor(e, hold)) continue; // never enter the hold-short zone
      const nd = d + cost, k = key(m, j);
      if (nd < (dist.get(k) ?? Infinity)) { dist.set(k, nd); prev.set(k, key(n, i)); heap.push([nd, m, j]); }
    }
    if (goal && !hold) break;
  }
  if (!goal) return { ok: false, text: `Unable to find a route via ${via.join(", ")}${hold ? ` to hold short ${hold}` : ""}` };
  const path = []; for (let k = goal; k; k = prev.get(k)) path.unshift(nodes[k.split("|")[0]]);
  let len = 0; for (let k = 1; k < path.length; k++) len += meters(path[k - 1], path[k]);
  return { ok: true, points: path, holdShort: hold ? path[path.length - 1] : null, meters: Math.round(len) };
}

module.exports = { parseTaxi, resolveNames, findRoute, runwayFrom, viaTokens };
