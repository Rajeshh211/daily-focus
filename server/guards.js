// Light hardening for the local server.

// Browsers always send Origin on cross-site requests. Only the extension
// may call us. Requests with no Origin (curl, scripts) are not browser
// cross-site requests, so they pass.
function originGuard(req, res, next) {
  const origin = req.headers.origin;

  if (origin !== undefined && !origin.startsWith("chrome-extension://")) {
    return res.status(403).json({ success: false, error: "Origin not allowed." });
  }

  next();
}

// Simple fixed-window limiter. One shared bucket: this server has one user.
function createRateLimiter({ max = 20, windowMs = 60000, now = Date.now } = {}) {
  let windowStart = now();
  let count = 0;

  return (req, res, next) => {
    const t = now();

    if (t - windowStart >= windowMs) {
      windowStart = t;
      count = 0;
    }

    if (count >= max) {
      res.set("Retry-After", String(Math.ceil((windowStart + windowMs - t) / 1000)));
      return res.status(429).json({
        success: false,
        error: "Too many requests. Wait a minute and try again."
      });
    }

    count++;
    next();
  };
}

module.exports = { originGuard, createRateLimiter };
