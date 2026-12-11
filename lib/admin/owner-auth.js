import { createHmac, timingSafeEqual } from "node:crypto";

export const OWNER_STEP_UP_COOKIE = "acn_owner_stepup";
export const OWNER_STEP_UP_MS = 5 * 60 * 1000;
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = String(value || "").toUpperCase().replace(/=+$/g, "").replace(/\\s+/g, "");
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) return null;
  let bits = "";
  for (const char of normalized) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function generateTotp(secret, timestamp = Date.now()) {
  const key = decodeBase32(secret);
  if (!key || key.length < 20) throw new Error("ADMIN_TOTP_SECRET must be a Base32 secret of at least 160 bits");
  const counter = Math.floor(timestamp / 1000 / TOTP_STEP_SECONDS);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(binary % (10 ** TOTP_DIGITS)).padStart(TOTP_DIGITS, "0");
}

export function verifyTotp(secret, code, timestamp = Date.now()) {
  if (!/^\\d{6}$/.test(String(code || ""))) return false;
  try {
    return [-1, 0, 1].some(window => safeEqual(generateTotp(secret, timestamp + window * TOTP_STEP_SECONDS * 1000), String(code)));
  } catch {
    return false;
  }
}

function signingKey(adminPassword, totpSecret) {
  return createHmac("sha256", adminPassword).update("ACN owner step-up v1:").update(totpSecret).digest();
}

export function createOwnerStepUpToken(adminPassword, totpSecret, now = Date.now()) {
  const expiresAt = String(now + OWNER_STEP_UP_MS);
  const signature = createHmac("sha256", signingKey(adminPassword, totpSecret)).update(OWNER_STEP_UP_COOKIE + ":" + expiresAt).digest("base64url");
  return expiresAt + "." + signature;
}

export function verifyOwnerStepUpToken(token, adminPassword, totpSecret, now = Date.now()) {
  if (!token || !adminPassword || !totpSecret) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2 || !/^\\d{13}$/.test(parts[0])) return false;
  const expiresAt = Number(parts[0]);
  if (expiresAt <= now || expiresAt > now + OWNER_STEP_UP_MS + 30_000) return false;
  const expected = createHmac("sha256", signingKey(adminPassword, totpSecret)).update(OWNER_STEP_UP_COOKIE + ":" + parts[0]).digest("base64url");
  return safeEqual(parts[1], expected);
}

export function readCookie(req, name) {
  const raw = req?.headers?.cookie || "";
  for (const part of String(raw).split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

export function isOwnerStepUpRequest(req, now = Date.now()) {
  const adminPassword = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const totpSecret = process.env.ADMIN_TOTP_SECRET;
  return verifyOwnerStepUpToken(readCookie(req, OWNER_STEP_UP_COOKIE), adminPassword, totpSecret, now);
}
