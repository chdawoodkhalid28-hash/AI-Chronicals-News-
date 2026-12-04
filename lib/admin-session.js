import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "acn_admin_access";
const SESSION_MS = 30 * 60 * 1000;

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readCookie(req, name) {
  const raw = req?.headers?.cookie || "";
  for (const part of String(raw).split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

function validSession(token, secret) {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{13}$/.test(parts[0])) return false;
  const expiresAt = Number(parts[0]);
  const now = Date.now();
  if (expiresAt <= now || expiresAt > now + SESSION_MS + 60_000) return false;
  const signature = createHmac("sha256", secret).update(parts[0]).digest("base64url");
  return safeEqual(parts[1], signature);
}

export function isAdminRequest(req) {
  const secret = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  if (!secret) return false;
  const authorization = req?.headers?.authorization || "";
  const bearer = String(authorization).replace(/^Bearer\s+/i, "");
  if (safeEqual(bearer, secret)) return true;
  return validSession(readCookie(req, COOKIE_NAME), secret);
}
