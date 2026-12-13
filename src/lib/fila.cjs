// Command queue: one cockpit action at a time, in the order the pilot gave them.
// * run(fn, timeoutMs): fn(token) runs after the previous one ends; it should stop when token.cancelled turns true.
// * A full queue answers "Unable, busy" at once instead of piling up old commands.
// * cancel(): the running item sees token.cancelled; items still waiting are dropped with "Cancelled".
// * Timeout: the item's token is cancelled and it answers "Timed out"; the next item starts when it has stopped
//   (at most graceMs later).
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function createQueue({ maxPending = 3 } = {}) {
  // each item has its own token, so a timeout cancels only that item; cancel() marks all live ones
  let tail = Promise.resolve(), pending = 0;
  const live = new Set();

  function run(fn, timeoutMs = 10000, graceMs = 2000) {
    if (pending >= maxPending) return Promise.resolve({ ok: false, text: "Unable, busy", busy: true });
    pending++;
    const mine = { cancelled: false }; live.add(mine);
    let answer;
    const result = new Promise((resolve) => { answer = resolve; });
    // The next item waits for this one to really end, so two cockpit actions never overlap. After a timeout the item
    // is cancelled and gets graceMs to stop; only a command that ignores its token is left behind after that.
    tail = tail.then(async () => {
      let timer;
      try {
        if (mine.cancelled) return answer({ ok: false, text: "Cancelled", cancelled: true });
        const work = Promise.resolve().then(() => fn(mine)).catch((e) => ({ ok: false, text: "Unable", error: e.message }));
        const timedOut = new Promise((r) => { timer = setTimeout(() => { mine.cancelled = true; mine.timedOut = true; answer({ ok: false, text: "Timed out", timedOut: true }); r(); }, timeoutMs); });
        work.then(answer); // no effect when the timeout answered first
        await Promise.race([work, timedOut.then(() => Promise.race([work, wait(graceMs)]))]);
      } finally { clearTimeout(timer); pending--; live.delete(mine); }
    });
    return result;
  }

  // Returns how many items were running or waiting
  function cancel() { const n = pending; for (const t of live) t.cancelled = true; return n; }

  return { run, cancel, get pending() { return pending; } };
}

module.exports = { createQueue };
