// Applies HTTP security headers to protect the application against common web attacks.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'", // puzzle images are proxied through our server
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'", // other sites cannot embed the game (clickjacking)
].join("; ");

export function securityHeaders(req, res, next) {
  res.set({
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff", // never guess a different file type
    "X-Frame-Options": "SAMEORIGIN", // older browsers' version of frame-ancestors
    "Referrer-Policy": "no-referrer", // don't leak game URLs to other sites
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  });
  next();
}
