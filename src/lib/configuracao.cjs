// Real aircraft configuration (surfaces and gear), not only the levers.
// Datarefs the Zibo itself reads (B738.calc.lua and others):
//   sim/aircraft/parts/acf_gear_deploy[0..2]  0 up .. 1 down, per leg (nose, left, right)
//   sim/flightmodel2/wing/flap1_deg[0]        trailing edge flap angle in degrees
// On the 737NG the flap detents are the flap angles (1, 2, 5, 10, 15, 25, 30, 40), so the angle maps to a detent.
const DETENTS = [0, 1, 2, 5, 10, 15, 25, 30, 40];

// "down" only with three legs down and locked, "up" with all three up, otherwise "transit" (or "unknown" without data).
function gearState(legs) {
  const v = legs.map(Number);
  if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) return "unknown";
  if (v.every((x) => x >= 0.99)) return "down";
  if (v.every((x) => x <= 0.01)) return "up";
  return "transit";
}

// Nearest detent for the surface angle; inTransit when the surface is more than half a degree from it.
function flapsActual(deg) {
  const d = Number(deg);
  if (!Number.isFinite(d)) return { detent: null, deg: null, inTransit: false };
  const detent = DETENTS.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a));
  return { detent, deg: d, inTransit: Math.abs(d - detent) > 0.5 };
}

// Remembers which state keys were ever non-zero. seen(state, keys) is true once any of the keys has been non-zero.
function createSeen() {
  const seen = new Set();
  return (state, keys) => {
    for (const k of keys) if (Number(state[k]) !== 0 && Number.isFinite(Number(state[k]))) seen.add(k);
    return keys.some((k) => seen.has(k));
  };
}

module.exports = { gearState, flapsActual, createSeen, DETENTS };
