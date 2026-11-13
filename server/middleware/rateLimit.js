// Creates configurable rate limiting middleware to restrict request frequency and prevent excessive requests.
import { HttpError } from "../utils/httpError.js";

export function createRateLimit({ limit, windowMs, key, message, now = Date.now }) {
  const windows = new Map(); // key -> { count, startedAt }

  return function rateLimit(req, res, next) {
    const id = key(req);
    const at = now();
    let window = windows.get(id);
    if (!window || at - window.startedAt >= windowMs) {
      window = { count: 0, startedAt: at };
      windows.set(id, window);
    }
    window.count += 1;
    if (window.count > limit) {
      res.set("Retry-After", String(Math.ceil((window.startedAt + windowMs - at) / 1000)));
      throw new HttpError(429, message);
    }
    // Forget old windows now and then so the map cannot grow for ever.
    if (windows.size > 10_000) {
      for (const [k, w] of windows) if (at - w.startedAt >= windowMs) windows.delete(k);
    }
    next();
  };
}
