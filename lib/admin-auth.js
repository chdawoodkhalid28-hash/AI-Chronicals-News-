import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "acn_admin_access";
const SESSION_TTL_SECONDS = 30 * 60;

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function signingSecret() {
  return process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD || "";
}

function signature(payload) {
  const secret = signingSecret();
  return secret ? createHmac("sha256", secret).update(payload).digest("base64url") : "";
}

export function createAdminSession() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = randomBytes(16).toString("base64url");
  const payload = expiresAt + "." + nonce;
  const signed = signature(payload);
  return signed ? { token: payload + "." + signed, expiresAt: expiresAt * 1000 } : null;
}

function cookieValue(req) {
  const header = typeof req.headers?.cookie === "string" ? req.headers.cookie : "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === COOKIE_NAME) return part.slice(index + 1).trim();
  }
  return "";
}

function validSession(req) {
  const parts = cookieValue(req).split(".");
  if (parts.length !== 3) return false;
  const [expiresText, nonce, suppliedSignature] = parts;
  if (!/^\d{10}$/.test(expiresText) || !/^[A-Za-z0-9_-]{20,30}$/.test(nonce)) return false;
  const expiresAt = Number(expiresText);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + SESSION_TTL_SECONDS + 60) return false;
  return safeEqual(signature(expiresText + "." + nonce), suppliedSignature);
}

function sameOrigin(req) {
  try {
    return new URL(req.headers?.origin || "").host.toLowerCase() === String(req.headers?.host || "").toLowerCase();
  } catch {
    return false;
  }
}

export function isAdminRequest(req) {
  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD || "";
  const supplied = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  if (safeEqual(supplied, expected)) return true;
  if (!validSession(req)) return false;
  const method = String(req.method || "GET").toUpperCase();
  return ["GET", "HEAD", "OPTIONS"].includes(method) || sameOrigin(req);
}

export function adminSessionCookie(token) {
  return COOKIE_NAME + "=" + token + "; Path=/; Max-Age=" + SESSION_TTL_SECONDS + "; HttpOnly; Secure; SameSite=Strict";
}

export function clearAdminSessionCookie() {
  return COOKIE_NAME + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict";
}
