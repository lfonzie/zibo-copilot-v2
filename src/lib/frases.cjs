// Spoken and typed phrase parsing (pure functions, unit tested in test/frases.test.cjs).
const NUMW = { zero: 0, oh: 0, one: 1, two: 2, three: 3, tree: 3, four: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, nine: 9, niner: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1000 };

// Numbers as pilots say them: "two five zero" = 250, "one two thousand five hundred" = 12500, "one twenty" = 120,
// "two fifty" = 250, digits "29.92" or "10,000" as typed.
function numberFrom(t) {
  const s = String(t || "").toLowerCase();
  if (/^\d[\d ]*$/.test(s.trim())) return Number(s.replace(/ /g, "")); // typed in groups or digit by digit: "7 7 0 0", "10 000"
  const d = s.match(/\d[\d,.]*/); if (d) return Number(d[0].replace(/,/g, ""));
  const w = s.split(/[\s-]+/).map((x) => NUMW[x]).filter((x) => x !== undefined); if (!w.length) return NaN;
  if (w.every((x) => x < 10)) return Number(w.join(""));
  // last = what the latest tens/teens word added, so "ten thousand" = 10000 and "twenty five hundred" = 2500
  let total = 0, digits = "", last = 0;
  for (const x of w) {
    if (x === 1000 || x === 100) { const group = last + Number(digits || "0") || 1; total += group * x - last; digits = ""; last = 0; }
    else if (x < 10) digits += String(x);
    else if (digits) { total += Number(digits) * 100 + x; digits = ""; last = 0; } // "one twenty" = 120
    else { total += x; last = x; }
  }
  return total + (digits ? Number(digits) : 0);
}

const DETENTS = [0, 1, 2, 5, 10, 15, 25, 30, 40];
const FLAPW = { up: 0, zero: 0, one: 1, two: 2, five: 5, ten: 10, fifteen: 15, "twenty five": 25, "two five": 25, thirty: 30, forty: 40 };
// "flaps 15", "flaps fifteen", "flaps up" -> detent, or null when it is not a 737 detent
function parseFlaps(words) {
  const w = String(words || "").trim().toLowerCase();
  let d = FLAPW[w]; if (d === undefined) d = numberFrom(w);
  return DETENTS.includes(d) ? d : null;
}

// Zibo autobrake knob positions 0..5 and transponder knob positions 0..5 (b738_cockpit.obj order)
const AUTOBRAKE = ["RTO", "OFF", "1", "2", "3", "MAX"];
const XPDR = ["TEST", "STBY", "ALT OFF", "XPNDR", "TA ONLY", "TA/RA"];
function parseAutobrake(words) {
  const w = String(words || "").toLowerCase().replace(/\bone\b/, "1").replace(/\btwo\b/, "2").replace(/\bthree\b/, "3")
    .replace(/maximum/, "max").replace(/r t o|rejected takeoff/, "rto").toUpperCase().replace(/ /g, "");
  const i = AUTOBRAKE.indexOf(w); return i < 0 ? null : i;
}
function parseTransponder(words) {
  const w = String(words || "").toLowerCase().replace(/standby/, "stby").replace(/ta ?\/? ?ra|ta and ra|t a r a/, "ta/ra")
    .replace(/t a only/, "ta only").replace(/^alt(itude)? off$/, "alt off").replace(/^(on|xpndr|transponder)$/, "xpndr").toUpperCase();
  const i = XPDR.indexOf(w); return i < 0 ? null : i;
}

module.exports = { numberFrom, parseFlaps, parseAutobrake, parseTransponder, DETENTS, AUTOBRAKE, XPDR };
