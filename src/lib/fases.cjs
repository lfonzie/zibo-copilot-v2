// Flight phase state machine. Pure: next(phase, s, mem, now) -> phase, where s is the live sim state and mem keeps
// what the machine needs between calls (cruise altitude, time a condition started). The copilot uses the phase to
// decide which callouts, monitoring and checklist suggestions apply; it never flies the aircraft.
//
// preflight -> pushback -> taxi_out -> takeoff -> climb -> cruise -> descent -> approach -> landing -> taxi_in -> shutdown
//                                         \_ rejected takeoff back to taxi_out          go_around <-' (from approach/landing)
const PHASES = ["preflight", "pushback", "taxi_out", "takeoff", "climb", "cruise", "descent", "approach", "landing", "go_around", "taxi_in", "shutdown"];

const LABEL = { preflight: "Preflight", pushback: "Pushback", taxi_out: "Taxi out", takeoff: "Takeoff", climb: "Climb", cruise: "Cruise",
  descent: "Descent", approach: "Approach", landing: "Landing", go_around: "Go-around", taxi_in: "Taxi in", shutdown: "Shutdown" };

// Inputs (all optional numbers): onGround, ias, gs (m/s), vs (fpm), agl (ft), alt (ft), n1L, n1R, parkBrake,
// mcpAlt, cruiseAlt (FMC/SimBrief, ft), toga (1 when the FMA shows TO/GA or GA)
function next(phase, s, mem = {}, now = Date.now()) {
  const g = s.onGround >= 1, ias = s.ias ?? 0, gsKt = (s.gs ?? 0) * 1.944, vs = s.vs ?? 0, agl = s.agl ?? 0;
  const running = (s.n1L ?? 0) > 15 || (s.n1R ?? 0) > 15, highThrust = (s.n1L ?? 0) > 70 && (s.n1R ?? 0) > 70;
  // hold: a condition must stay true for ms before the phase changes (filters gusts and bounces)
  const hold = (key, cond, ms) => { if (!cond) { delete mem[key]; return false; } mem[key] ??= now; return now - mem[key] >= ms; };
  const cruise = s.cruiseAlt > 1000 ? s.cruiseAlt : null;
  // On the ground and slow in a phase that belongs in the air (a new situation loaded at a gate, or the first samples
  // came before the ground flag): back to the ground phases after 5 s.
  if (["climb", "cruise", "descent", "approach", "go_around"].includes(phase) && g && ias < 30 && hold("gnd", true, 5000))
    return running ? "taxi_in" : "preflight";

  switch (phase) {
    case "preflight":
      if (g && !running && gsKt > 0.5 && !(s.parkBrake > 0.5)) return "pushback";
      if (g && running && gsKt > 3) return "taxi_out";
      if (s.onGround !== undefined && !g) return agl > 1500 ? "cruise" : "climb"; // started in the air (situation loaded airborne)
      return phase;
    case "pushback":
      if (g && running && gsKt > 3 && hold("fwd", true, 3000)) return "taxi_out";
      if (g && gsKt < 0.3 && hold("stop", true, 30000) && !running) return "preflight";
      return phase;
    case "taxi_out":
      if (g && (highThrust || ias > 40)) return "takeoff";
      if (g && !running && gsKt < 0.5 && hold("off", true, 20000)) return "shutdown";
      return phase;
    case "takeoff":
      if (g && ias < 40 && !highThrust && hold("rto", true, 3000)) return "taxi_out"; // rejected takeoff
      if (!g && agl > 400 && vs > 0) return "climb";
      return phase;
    case "climb":
      if (cruise && Math.abs((s.alt ?? 0) - cruise) < 500 && Math.abs(vs) < 400 && hold("lvl", true, 30000)) return "cruise";
      if (!cruise && (s.alt ?? 0) > 10000 && Math.abs(vs) < 300 && hold("lvl", true, 60000)) return "cruise";
      if (vs < -800 && hold("desc", true, 20000)) return (agl < 3000 ? "approach" : "descent");
      // short hop or second approach after a go-around: a normal glideslope (about -700 fpm) low down
      if (agl > 0 && agl < 3000 && vs < -400 && hold("app", true, 10000)) return "approach";
      return phase;
    case "cruise":
      if (vs < -500 && hold("desc", true, 20000)) return "descent";
      if (vs > 500 && hold("clb", true, 20000)) return "climb"; // step climb
      return phase;
    case "descent":
      if (agl < 3000 && agl > 0) return "approach";
      if (vs > 500 && hold("clb", true, 30000)) return "climb";
      return phase;
    case "approach":
      if (s.toga >= 1 || (vs > 500 && highThrust && agl < 3000 && hold("ga", true, 2000))) return "go_around";
      if (agl < 100 && vs < 0) return "landing";
      if (agl > 4000 && hold("up", true, 30000)) return vs > 300 ? "climb" : "descent";
      return phase;
    case "landing":
      if (!g && (s.toga >= 1 || (vs > 300 && highThrust))) return "go_around";
      if (g && ias < 30 && hold("slow", true, 2000)) return "taxi_in";
      return phase;
    case "go_around":
      if (!g && agl > 1500 && hold("clean", true, 10000)) return "climb";
      if (g) return "landing";
      return phase;
    case "taxi_in":
      if (g && !running && hold("off", true, 10000)) return "shutdown";
      if (g && (highThrust || ias > 40)) return "takeoff"; // touch and go / new departure
      return phase;
    case "shutdown":
      if (g && running && gsKt > 3) return "taxi_out";
      if (g && !running && gsKt > 0.5 && !(s.parkBrake > 0.5)) return "pushback";
      return phase;
    default:
      return "preflight";
  }
}

// What the copilot suggests next in each phase (shown in the app; the pilot asks for it)
const SUGGEST = { preflight: "before start checklist", pushback: "before start checklist", taxi_out: "before takeoff checklist",
  takeoff: null, climb: "after takeoff checklist", cruise: null, descent: "approach checklist", approach: "landing checklist",
  landing: null, go_around: null, taxi_in: "after landing flow", shutdown: "shutdown checklist" };

module.exports = { next, PHASES, LABEL, SUGGEST };
