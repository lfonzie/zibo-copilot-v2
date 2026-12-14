// Speech queue and voice command safety (pure, unit tested).
// Priorities: 3 warning (sink rate, go around, not stabilized, overspeed, gear not down), 2 callout (V1, rotate,
// one thousand to go...), 1 readback and checklist. A higher priority is spoken first; a routine line that waited
// too long is dropped (an old readback is worse than none); a warning is never dropped.
const PRIO = { warning: 3, callout: 2, normal: 1 };
const WARN = /^(sink rate|go around|pull up|not stabilized|flap overspeed|gear not down|speedbrakes? not|autobrake not set|glideslope$|localizer$|speed$)/i;
const CALLOUT = /^(thrust set|eighty knots|v one|rotate|positive rate|one thousand to go|sixty knots|stabilized|stable|speedbrakes up|localizer alive|glideslope alive)/i;
const priorityOf = (text) => (WARN.test(text) ? PRIO.warning : CALLOUT.test(text) ? PRIO.callout : PRIO.normal);

function createSpeechQueue({ maxAgeMs = { 1: 8000, 2: 4000 } } = {}) {
  const q = []; let seq = 0;
  return {
    // keep: never dropped as stale (a checklist challenge waiting for the pilot's answer, a confirmation question)
    push(text, now = Date.now(), prio = priorityOf(text), keep = false) {
      // the same warning already waiting is not queued twice
      if (prio === PRIO.warning && q.some((x) => x.text === text)) return;
      q.push({ text, prio, at: now, seq: seq++, keep });
    },
    // next line to speak, or null; drops stale routine lines
    next(now = Date.now()) {
      for (let i = q.length - 1; i >= 0; i--) if (q[i].prio < PRIO.warning && !q[i].keep && now - q[i].at > (maxAgeMs[q[i].prio] ?? 8000)) q.splice(i, 1);
      if (!q.length) return null;
      q.sort((a, b) => b.prio - a.prio || a.seq - b.seq);
      return q.shift();
    },
    // drop what is waiting, except warnings (the pilot said "cancel")
    flush() { for (let i = q.length - 1; i >= 0; i--) if (q[i].prio < PRIO.warning) q.splice(i, 1); },
    has: (text) => q.some((x) => x.text === text),
    get length() { return q.length; },
  };
}

// Voice commands that change the aircraft configuration in a way that is hard to undo need a clear recognition:
// below `min` confidence the copilot asks "Confirm, <command>?" and waits for "confirm" / "negative".
// The flows that run such steps (after takeoff: gear up; shutdown: fuel pumps off; secure: IRS, packs) count too.
const CRITICAL = /^(gear (up|retract|off)|flaps? |irs |fuel pumps? off|engine start switch|packs? off|apu off|bleeds? off|electric hydraulic pumps? off|speed ?brakes? (down|stow)|parking brake (release|off)|(?:(?:do|run) the |the )?(?:after takeoff|shutdown|secure) (?:flow|procedure))/;
function needsConfirm(text, confidence, min = 0.8) {
  if (confidence == null) return false; // typed or from the app: no recognition doubt
  return CRITICAL.test(text) && confidence < min;
}
const CONFIRM = /^(confirm(ed)?|affirm(ative)?|yes|correct)$/, NEGATIVE = /^(negative|no|cancel that|wrong)$/;

module.exports = { createSpeechQueue, priorityOf, needsConfirm, PRIO, CONFIRM, NEGATIVE };
