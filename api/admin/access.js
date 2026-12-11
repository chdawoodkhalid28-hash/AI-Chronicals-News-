import { createAdminSessionToken, validAdminSession, isAdminRequest, ADMIN_COOKIE_NAME, ADMIN_SESSION_MS } from "../../lib/admin-session.js";
import { verifyAndConsumeOtp, parseOtpCookie, ADMIN_OTP_COOKIE } from "../../lib/admin-email-otp.js";
import { createOwnerStepUpToken, OWNER_STEP_UP_COOKIE, OWNER_STEP_UP_MS, readCookie, verifyTotp, verifyOwnerStepUpToken } from "../../lib/admin/owner-auth.js";

const attempts = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 6;

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}
function getClientKey(req) {
  return String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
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
function readCookie(req, name) {
  for (const part of String(req.headers?.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
function clearCookie(name, path = "/api/admin") {
  return name + "=; Path=" + path + "; Max-Age=0; HttpOnly; Secure; SameSite=Strict";
}
function sameOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = String(req.headers?.host || "").toLowerCase();
    return parsed.host.toLowerCase() === host &&
      (parsed.protocol === "https:" || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}
function ownerCookie(value, maxAge) {
  return OWNER_STEP_UP_COOKIE + "=" + value + "; Path=/api/admin; Max-Age=" + maxAge +
    "; HttpOnly; Secure; SameSite=Strict";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization, Cookie");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const password = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;

  // Owner step-up shares this existing serverless route to stay within Vercel Hobby's function limit.
  if (req.query?.owner === "step-up") {
    const totpSecret = process.env.ADMIN_TOTP_SECRET;
    if (!password || !totpSecret) {
      return res.status(503).json({ ok: false, error: "Owner step-up is not configured in Preview." });
    }
    if (!readCookie(req, ADMIN_COOKIE_NAME) || !isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: "An active Admin browser session is required." });
    }
    if (req.method === "GET") {
      const active = verifyOwnerStepUpToken(readCookie(req, OWNER_STEP_UP_COOKIE), password, totpSecret);
      return res.status(active ? 200 : 401).json({
        ok: active, role: active ? "OWNER" : null,
        authorization: active ? "active" : "step_up_required"
      });
    }
    if (req.method === "DELETE") {
      res.setHeader("Set-Cookie", ownerCookie("", 0));
      return res.status(200).json({ ok: true, authorization: "revoked" });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST, DELETE");
      return res.status(405).json({ ok: false, error: "Method not allowed" });
    }
    if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: "Same-origin request required." });
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!verifyTotp(totpSecret, code)) return res.status(401).json({ ok: false, error: "Owner verification failed." });
    const token = createOwnerStepUpToken(password, totpSecret);
    res.setHeader("Set-Cookie", ownerCookie(token, Math.floor(OWNER_STEP_UP_MS / 1000)));
    return res.status(200).json({
      ok: true, role: "OWNER", authorization: "active",
      expiresInSeconds: Math.floor(OWNER_STEP_UP_MS / 1000)
    });
  }

  if (req.method === "GET") {
    const authenticated = validAdminSession(readCookie(req, ADMIN_COOKIE_NAME), password);
    return res.status(authenticated ? 200 : 401).json({
      ok: authenticated,
      role: authenticated ? "ADMIN" : null,
      session: authenticated ? "active" : "expired_or_missing",
      secondFactor: "email"
    });
  }
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", [clearCookie(ADMIN_COOKIE_NAME, "/"), clearCookie(ADMIN_OTP_COOKIE)]);
    return res.status(200).json({ ok: true, session: "closed" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  if (!password) return res.status(503).json({ ok: false, error: "Admin password is not configured" });

  const now = Date.now();
  const clientKey = getClientKey(req);
  if (rateLimited(clientKey, now)) return res.status(429).json({ ok: false, error: "Too many login attempts. Try again in five minutes." });

  const suppliedPassword = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
  const challenge = parseOtpCookie(readCookie(req, ADMIN_OTP_COOKIE), password, now);
  if (!safeEqual(suppliedPassword, password) || !challenge || !/^\d{6}$/.test(otp)) {
    recordFailure(clientKey, now);
    return res.status(401).json({ ok: false, error: "Admin password or email verification code is incorrect or expired" });
  }

  let verified;
  try {
    verified = await verifyAndConsumeOtp({ id: challenge.id, otp, password, now });
  } catch {
    return res.status(503).json({ ok: false, error: "Secure OTP verification is temporarily unavailable" });
  }
  if (!verified.ok) {
    recordFailure(clientKey, now);
    if (verified.reason === "used") res.setHeader("Set-Cookie", clearCookie(ADMIN_OTP_COOKIE));
    return res.status(401).json({ ok: false, error: "Admin password or email verification code is incorrect, expired, or already used" });
  }

  attempts.delete(clientKey);
  const expiresAt = now + ADMIN_SESSION_MS;
  const token = createAdminSessionToken(expiresAt, password);
  res.setHeader("Set-Cookie", [
    ADMIN_COOKIE_NAME + "=" + token + "; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict",
    ADMIN_OTP_COOKIE + "=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict"
  ]);
  return res.status(200).json({
    ok: true,
    role: "ADMIN",
    access: ["connectors", "tools", "integration-status"],
    session: "active",
    secondFactor: "email",
    expiresAt
  });
}
