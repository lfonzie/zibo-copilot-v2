// EFB computations (pure): progress along the SimBrief route, ETA, top of descent, fuel planned vs actual, weather
// decoding, wind components, AIRAC cycle dates.
const R = Math.PI / 180;
const nmBetween = (a, b) => 3440.065 * Math.acos(Math.min(1, Math.sin(a.lat * R) * Math.sin(b.lat * R) + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.cos((b.lon - a.lon) * R)));

// points: [{id, lat, lon, nm (cumulative), alt, fuel?}] from SimBrief. Returns where the aircraft is along the route.
function progress(points, pos) {
  if (!(points?.length >= 2) || pos?.lat == null || pos?.lon == null) return null;
  // the leg whose segment is closest to the aircraft; along = start of leg + projection
  let best = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], leg = b.nm - a.nm || nmBetween(a, b);
    const da = nmBetween(a, pos), db = nmBetween(b, pos);
    const t = leg > 0 ? Math.max(0, Math.min(1, (da * da - db * db + leg * leg) / (2 * leg * leg))) : 0;
    const off = Math.sqrt(Math.max(0, da * da - (t * leg) ** 2));
    if (!best || off < best.off) best = { i, t, off, along: a.nm + t * leg };
  }
  const total = points[points.length - 1].nm;
  return { along: +best.along.toFixed(1), remaining: +(total - best.along).toFixed(1), total, next: points[best.i].id, offTrack: +best.off.toFixed(1) };
}

// ETA from the remaining distance and ground speed (kt); null on the ground or very slow
function eta(remainingNm, gsKt, now = Date.now()) {
  if (!(gsKt > 60) || remainingNm == null) return null;
  return now + (remainingNm / gsKt) * 3600000;
}

// Top of descent, 3:1 rule plus 10 nm to slow down; distance from the aircraft (negative = already past)
function todEstimate(remainingNm, altFt, destElevFt = 0) {
  if (remainingNm == null || altFt == null) return null;
  const need = ((altFt - destElevFt) / 1000) * 3 + 10;
  return +(remainingNm - need).toFixed(1);
}

// Planned fuel on board at the current along-track distance (linear between navlog fixes)
function plannedFuelAt(points, alongNm) {
  const f = points?.filter((p) => p.fuel != null);
  if (!f?.length || alongNm == null) return null;
  if (alongNm <= f[0].nm) return f[0].fuel;
  for (let i = 1; i < f.length; i++) if (alongNm <= f[i].nm) { const a = f[i - 1], b = f[i]; return a.fuel + ((b.fuel - a.fuel) * (alongNm - a.nm)) / (b.nm - a.nm || 1); }
  return f[f.length - 1].fuel;
}

// Flight category from ceiling (ft, lowest BKN/OVC/VV) and visibility (sm)
function flightCategory(ceilingFt, visSm) {
  const c = ceilingFt ?? 99999, v = visSm ?? 99;
  if (c < 500 || v < 1) return "LIFR";
  if (c < 1000 || v < 3) return "IFR";
  if (c <= 3000 || v <= 5) return "MVFR";
  return "VFR";
}
// Visibility in statute miles: a number, or text such as "10+", "1 1/2", "1/2", "M1/4" (less than); null if unknown
function parseVis(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = String(v).trim().replace(/^[PM]/, "").replace(/\+$/, "");
  const m = t.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if (m) return (Number(m[1]) || 0) + Number(m[2]) / Number(m[3]);
  const n = Number(t); return Number.isFinite(n) ? n : null;
}
// aviationweather.gov JSON item -> decoded summary
function decodeMetar(x) {
  if (!x) return null;
  const clouds = (x.clouds || []).map((c) => ({ cover: c.cover, base: c.base }));
  const ceiling = clouds.filter((c) => ["BKN", "OVC", "VV"].includes(c.cover) && c.base != null).map((c) => c.base).sort((a, b) => a - b)[0] ?? null;
  const vis = parseVis(x.visib);
  const dir = x.wdir === "VRB" || !Number.isFinite(Number(x.wdir)) || x.wdir === null || x.wdir === "" ? null : Number(x.wdir);
  const qnh = x.altim == null ? null : Math.round(Number(x.altim));
  return { id: x.icaoId, raw: x.rawOb, wind: { dir, vrb: x.wdir === "VRB", kt: Number(x.wspd) || 0, gust: Number(x.wgst) || null },
    visSm: vis, ceiling, clouds, temp: x.temp, dew: x.dewp, qnh, inhg: qnh ? +(Number(x.altim) / 33.8639).toFixed(2) : null, category: flightCategory(ceiling, vis),
    taf: (x.rawTaf || "").replace(/\s+(FM\d{6}|TEMPO|BECMG|PROB\d{2}(?: TEMPO)?)/g, "\n  $1").trim() };
}

// Head and crosswind for a runway heading (true or magnetic, same as the wind); positive headwind, crosswind from the right.
// With a gust, the conservative side is shown: steady wind for a headwind, the gust for a tailwind and the crosswind.
function windComponents(rwyHdg, windDir, windKt, gustKt = null) {
  if (!Number.isFinite(windDir) || !Number.isFinite(rwyHdg)) return null;
  const a = (windDir - rwyHdg) * R, kt = Number(windKt) || 0, g = Math.max(kt, Number(gustKt) || 0);
  const head = Math.round(kt * Math.cos(a)), headG = Math.round(g * Math.cos(a));
  return { head: head > 0 ? head : Math.min(head, headG), cross: Math.round(g * Math.sin(a)), gust: g > kt };
}
// Runway true heading and length (m) from its two ends
function runwayInfo(r) {
  const [a, b] = r.ends, y = Math.sin((b.lon - a.lon) * R) * Math.cos(b.lat * R), x = Math.cos(a.lat * R) * Math.sin(b.lat * R) - Math.sin(a.lat * R) * Math.cos(b.lat * R) * Math.cos((b.lon - a.lon) * R);
  const hdg = (Math.atan2(y, x) / R + 360) % 360;
  return { ids: [a.id, b.id], hdg: [Math.round(hdg), Math.round((hdg + 180) % 360)], lengthM: Math.round(nmBetween(a, b) * 1852), widthM: r.width };
}

// AIRAC: cycles of 28 days; reference 2401 = 25 Jan 2024. Returns the effective date of a YYNN cycle.
const REF = Date.UTC(2024, 0, 25), DAY = 86400000;
function airacStart(cycle) {
  const yy = Math.floor(cycle / 100), nn = cycle % 100, year = 2000 + yy;
  // first cycle of the year: the first 28-day step from the reference that falls in that year
  let t = REF; const jan1 = Date.UTC(year, 0, 1);
  while (t < jan1) t += 28 * DAY; while (t - 28 * DAY >= jan1) t -= 28 * DAY;
  return t + (nn - 1) * 28 * DAY;
}
function airacStatus(cycle, now = Date.now()) {
  const start = airacStart(cycle), end = start + 28 * DAY;
  return { cycle, from: new Date(start).toISOString().slice(0, 10), to: new Date(end - DAY).toISOString().slice(0, 10), current: now >= start && now < end, expired: now >= end };
}
// Regions from the Custom Data header written by tools/xp11-navdata/fundir-navdata-faa.cjs
function airacRegions(header, now = Date.now()) {
  const out = [];
  const usa = header.match(/(?<!Outside )USA:[^.]*?cycle (\d{4})/), world = header.match(/Outside USA:[^,]*?cycle (\d{4})/) || header.match(/data cycle (\d{4})/);
  if (usa) out.push({ region: "USA (FAA CIFP)", ...airacStatus(Number(usa[1]), now) });
  if (world) out.push({ region: usa ? "Rest of the world (X-Plane 11.55 default)" : "World", ...airacStatus(Number(world[1]), now) });
  return out;
}

module.exports = { parseVis, nmBetween, progress, eta, todEstimate, plannedFuelAt, flightCategory, decodeMetar, windComponents, runwayInfo, airacStart, airacStatus, airacRegions };
