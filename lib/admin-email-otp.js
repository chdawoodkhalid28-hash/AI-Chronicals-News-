import { createHmac, timingSafeEqual } from "node:crypto";
import { del, get, put } from "@vercel/blob";

const PREFIX = "admin-otp/";
const COOKIE = "acn_admin_otp_challenge";
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function mac(value, key) {
  return createHmac("sha256", key).update(value).digest("base64url");
}
function equal(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}
export function createOtpCookie(id, expiresAt, password) {
  const payload = id + "." + expiresAt;
  return payload + "." + mac("acn-email-otp-v1:" + payload, password);
}
export function parseOtpCookie(value, password, now = Date.now()) {
  const parts = String(value || "").split(".");
  if (parts.length !== 3 || !/^[a-f0-9-]{36}$/i.test(parts[0]) || !/^\d{13}$/.test(parts[1])) return null;
  const payload = parts[0] + "." + parts[1];
  if (Number(parts[1]) <= now || Number(parts[1]) > now + OTP_TTL_MS + 10000) return null;
  return equal(parts[2], mac("acn-email-otp-v1:" + payload, password)) ? { id: parts[0], expiresAt: Number(parts[1]) } : null;
}
export function otpDigest(id, otp, password) {
  return mac("acn-email-otp-code-v1:" + id + ":" + otp, password);
}
async function readPrivate(path) {
  const result = await get(path, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return JSON.parse(await new Response(result.stream).text());
}
export async function storeOtpChallenge({ id, otp, expiresAt, password, email }) {
  await put(PREFIX + "challenges/" + id + ".json", JSON.stringify({
    id, email, expiresAt, otpHash: otpDigest(id, otp, password), attempts: 0
  }), { access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "application/json" });
}
export async function verifyAndConsumeOtp({ id, otp, password, now = Date.now() }) {
  const path = PREFIX + "challenges/" + id + ".json";
  const record = await readPrivate(path);
  if (!record || record.id !== id || record.expiresAt <= now || record.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "invalid" };
  if (!/^\d{6}$/.test(String(otp || "")) || !equal(record.otpHash, otpDigest(id, String(otp), password))) {
    record.attempts += 1;
    if (record.attempts >= MAX_ATTEMPTS) await del(path, { access: "private" });
    else await put(path, JSON.stringify(record), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
    return { ok: false, reason: "invalid" };
  }
  try {
    await put(PREFIX + "consumed/" + id + ".json", JSON.stringify({ consumedAt: now }), {
      access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "application/json"
    });
  } catch {
    return { ok: false, reason: "used" };
  }
  await del(path, { access: "private" });
  return { ok: true };
}
export const ADMIN_OTP_COOKIE = COOKIE;
export const ADMIN_OTP_TTL_MS = OTP_TTL_MS;
