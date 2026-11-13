// Manages the puzzle countdown, updates the remaining time, and triggers an event when the time runs out.
import { emit, GameEvents } from "./eventBus.js";

export function startCountdown({ deadlineAt, issuedAt, serverNow }) {
  const clockOffset = serverNow - Date.now();
  const totalMs = deadlineAt - issuedAt;
  let finished = false;

  function tick() {
    const remainingMs = Math.max(0, deadlineAt - (Date.now() + clockOffset));
    emit(GameEvents.TIMER_TICK, { remainingMs, totalMs });
    if (remainingMs === 0 && !finished) {
      stop();
      emit(GameEvents.TIMER_EXPIRED);
    }
  }

  function stop() {
    finished = true;
    clearInterval(handle);
  }

  const handle = setInterval(tick, 250);
  emit(GameEvents.TIMER_STARTED, { totalMs });
  tick();
  return { stop };
}
