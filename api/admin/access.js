import { createAdminSessionToken, validAdminSession, verifyTotp, ADMIN_COOKIE_NAME, ADMIN_SESSION_MS } from "../../lib/admin-session.js";

const attempts = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 6;

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && (awaitlessCompare(left, right));
}
function awaitlessCompare(left, right) {
  // Constant-time comparison for equal-length credential buffers.
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}
function getClientKey(req) {
  const forwarded = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || "unknown";
}
function rateLimited(key, now) {
  const prior = attempts.get(key);
  if (!prior || now - prior.startedAt > WINDOW_MS) {
    attempts.set(key, { startedAt: now, count: 0 });
    return false;
  }
  return prior.count >= MAX_ATTEMPTS;
}
function recordFailure(key, now) {
  const prior = attempts.get(key);
  if (!prior || now - prior.startedAt > WINDOW_MS) attempts.set(key, { startedAt: now, count: 1 });
  else prior.count += 1;
}
function readCookie(req) {
  const header = String(req.headers?.cookie || "");
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === ADMIN_COOKIE_NAME) return part.slice(index + 1).trim();
  }
  return "";
}
function clearCookie(res) {
  res.setHeader("Set-Cookie", ADMIN_COOKIE_NAME + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization, Cookie");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const password = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const totpSecret = process.env.ADMIN_TOTP_SECRET;

  if (req.method === "GET") {
    const authenticated = validAdminSession(readCookie(req), password);
    return res.status(authenticated ? 200 : 401).json({
      ok: authenticated,
      role: authenticated ? "ADMIN" : null,
      session: authenticated ? "active" : "expired_or_missing",
      secondFactor: "totp"
    });
  }

  if (req.method === "DELETE") {
    clearCookie(res);
    return res.status(200).json({ ok: true, session: "closed" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!password || !totpSecret) {
    return res.status(503).json({ ok: false, error: "Admin password or TOTP is not configured" });
  }

  const now = Date.now();
  const clientKey = getClientKey(req);
  if (rateLimited(clientKey, now)) {
    return res.status(429).json({ ok: false, error: "Too many login attempts. Try again in five minutes." });
  }

  const suppliedPassword = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
  if (!safeEqual(suppliedPassword, password) || !verifyTotp(totpSecret, otp, now)) {
    recordFailure(clientKey, now);
    return res.status(401).json({ ok: false, error: "Admin password or authenticator code is incorrect" });
  }

  attempts.delete(clientKey);
  const expiresAt = now + ADMIN_SESSION_MS;
  const token = createAdminSessionToken(expiresAt, password);
  res.setHeader("Set-Cookie", ADMIN_COOKIE_NAME + "=" + token + "; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict");
  return res.status(200).json({
    ok: true,
    role: "ADMIN",
    access: ["connectors", "tools", "integration-status"],
    session: "active",
    secondFactor: "totp",
    expiresAt
  });
}
