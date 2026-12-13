// Altimeter setting from a spoken or typed number.
// Accepted forms:
//   inHg with the dot: 29.92 (27.00 .. 32.00)
//   inHg without the dot, as pilots read it: 2992 (2700 .. 3200)
//   hPa / QNH: 1013 (900 .. 1100)
// Returns { inhg, unit: "inhg" | "hpa", value } or null when the number is not a valid setting.
const HPA_PER_INHG = 33.8639;

function parseAltimeter(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 2700 && n <= 3200) return { inhg: n / 100, unit: "inhg", value: n / 100 };
  if (n >= 900 && n <= 1100) return { inhg: n / HPA_PER_INHG, unit: "hpa", value: Math.round(n) };
  if (n >= 27 && n <= 32) return { inhg: n, unit: "inhg", value: n };
  return null;
}

// Readback in the unit the pilot used: "QNH 1013" or "Altimeter 29.92".
function altimeterReadback(p) {
  return p.unit === "hpa" ? `QNH ${p.value}` : `Altimeter ${p.inhg.toFixed(2)}`;
}

module.exports = { parseAltimeter, altimeterReadback, HPA_PER_INHG };
