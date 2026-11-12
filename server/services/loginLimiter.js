// Keeps track of failed login attempts and temporarily blocks further attempts after too many failures.
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export function createLoginLimiter({ now = Date.now, maxFailures = MAX_FAILURES, windowMs = WINDOW_MS } = {}) {
  const failures = new Map(); // key -> { count, firstAt }

  function current(key) {
    const entry = failures.get(key);
    if (entry && now() - entry.firstAt >= windowMs) {
      failures.delete(key);
      return null;
    }
    return entry ?? null;
  }

  return {
    // Returns the number of seconds to wait, or 0 if an attempt is allowed.
    retryAfterSeconds(key) {
      const entry = current(key);
      if (!entry || entry.count < maxFailures) return 0;
      return Math.ceil((entry.firstAt + windowMs - now()) / 1000);
    },
    recordFailure(key) {
      const entry = current(key);
      if (entry) entry.count += 1;
      else failures.set(key, { count: 1, firstAt: now() });
    },
    reset(key) {
      failures.delete(key);
    },
  };
}
