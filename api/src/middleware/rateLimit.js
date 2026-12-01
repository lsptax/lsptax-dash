/**
 * Small fixed-window rate limit per caller IP, kept in memory.
 * A restart or a second machine resets the counts; it is a brake on scripts, not an exact quota.
 */

/** On Fly the proxy sets Fly-Client-IP to the real caller; elsewhere fall back to the socket address. */
export function clientIp(req) {
  return String(req.headers?.["fly-client-ip"] || req.ip || req.socket?.remoteAddress || "unknown");
}

const MAX_TRACKED_KEYS = 10_000;

export function createRateLimit({
  windowMs,
  max,
  message = "Too many attempts. Please wait a few minutes and try again.",
  keyFor = clientIp,
  now = () => Date.now(),
}) {
  const hits = new Map();

  const prune = (t) => {
    for (const [key, entry] of hits) if (entry.resetAt <= t) hits.delete(key);
  };

  return function rateLimit(req, res, next) {
    const t = now();
    const key = keyFor(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      if (hits.size >= MAX_TRACKED_KEYS) prune(t);
      entry = { count: 0, resetAt: t + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - t) / 1000)));
      return res.status(429).json({ message });
    }
    next();
  };
}
