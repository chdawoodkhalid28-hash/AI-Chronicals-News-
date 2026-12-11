import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE_NAME = "acn_admin_access";
export const ADMIN_SESSION_MS = 30 * 60 * 1000;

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

export function createAdminSessionToken(expiresAt, password) {
  const expiry = String(expiresAt);
  const signature = createHmac("sha256", password).update("acn-admin-email-v2:" + expiry).digest("base64url");
  return expiry + "." + signature;
}

export function validAdminSession(token, password, now = Date.now()) {
  if (!token || !password) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{13}$/.test(parts[0])) return false;
  const expiresAt = Number(parts[0]);
  if (expiresAt <= now || expiresAt > now + ADMIN_SESSION_MS + 60_000) return false;
  return safeEqual(parts[1], createAdminSessionToken(expiresAt, password).split(".")[1]);
}

function decodeBase32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = String(secret || "").toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  if (!/^[A-Z2-7]{16,128}$/.test(normalized)) return null;
  let bits = 0, value = 0;
  const output = [];
  for (const char of normalized) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function verifyTotp(secret, code, now = Date.now()) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  const key = decodeBase32(secret);
  if (!key) return false;
  const counter = Math.floor(now / 30_000);
  for (let drift = -1; drift <= 1; drift++) {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter + drift));
    const digest = createHmac("sha1", key).update(message).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    const expected = String(binary % 1_000_000).padStart(6, "0");
    if (safeEqual(code, expected)) return true;
  }
  return false;
}

export function isAdminRequest(req) {
  const password = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  if (!password) return false;
  return validAdminSession(readCookie(req, ADMIN_COOKIE_NAME), password);
}
