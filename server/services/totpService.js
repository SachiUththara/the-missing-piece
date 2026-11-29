// Two-factor login codes (TOTP, RFC 6238), the standard used by Google Authenticator,
// Microsoft Authenticator and similar apps: https://www.rfc-editor.org/rfc/rfc6238

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP = Object.freeze({ stepSeconds: 30, digits: 6, window: 1 }); // window: also accept 1 step before/after

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// Authenticator apps expect the secret in Base32 (letters A-Z and digits 2-7).
export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Invalid Base32 character");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// A new random secret: 20 bytes (160 bits)
export function generateSecret() {
  return base32Encode(randomBytes(20));
}

export function stepAt(timeMs, stepSeconds = TOTP.stepSeconds) {
  return Math.floor(timeMs / 1000 / stepSeconds);
}

// The code for one time step.
export function codeForStep(secretBase32, step, digits = TOTP.digits) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secretBase32)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const number = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(number).padStart(digits, "0");
}

export function totpCode(secretBase32, timeMs) {
  return codeForStep(secretBase32, stepAt(timeMs));
}

// Checks a code typed by the player. Returns the time step it matched, or null.
// `afterStep` blocks replay: a code that was already used (same or older step) is refused.
export function verifyTotp(secretBase32, code, timeMs, { afterStep = null, window = TOTP.window } = {}) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const current = stepAt(timeMs);
  for (let step = current - window; step <= current + window; step++) {
    if (afterStep !== null && step <= afterStep) continue;
    const expected = codeForStep(secretBase32, step);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
  }
  return null;
}

// The link an authenticator app understands (it can also be typed in by hand as "setup key").
export function otpauthUrl(secretBase32, accountName, issuer = "The Missing Piece") {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({ secret: secretBase32, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params}`;
}
