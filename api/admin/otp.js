import { randomInt, randomUUID, createHmac } from "node:crypto";
import nodemailer from "nodemailer";
import { put } from "@vercel/blob";
import { createOtpCookie, storeOtpChallenge, ADMIN_OTP_COOKIE, ADMIN_OTP_TTL_MS } from "../../lib/admin-email-otp.js";

const sendAttempts = new Map();
const SEND_WINDOW_MS = 60 * 1000;
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && x.reduce((n, v, i) => n | (v ^ y[i]), 0) === 0;
}
function clientKey(req) {
  return String(req.headers?.["x-forwarded-for"] || "unknown").split(",")[0].trim();
}
function readBody(req) { return req.body && typeof req.body === "object" ? req.body : {}; }

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Authorization, Cookie");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const password = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const supplied = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  const email = String(process.env.ADMIN_OTP_EMAIL || "").trim().toLowerCase();
  const smtpUser = String(process.env.GMAIL_SMTP_USER || "").trim();
  const smtpPass = String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  if (!password || !safeEqual(supplied, password)) return res.status(401).json({ ok: false, error: "Admin password is incorrect" });
  if (!email || !smtpUser || !smtpPass || email !== smtpUser.toLowerCase()) {
    return res.status(503).json({ ok: false, error: "Email OTP settings are incomplete or do not match the admin mailbox" });
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({ ok: false, error: "Secure OTP storage is not configured" });

  const key = clientKey(req);
  const now = Date.now();
  const prior = sendAttempts.get(key);
  if (prior && now - prior < SEND_WINDOW_MS) return res.status(429).json({ ok: false, error: "Please wait one minute before requesting another code" });
  sendAttempts.set(key, now);
  for (const [k, t] of sendAttempts) if (now - t > SEND_WINDOW_MS * 5) sendAttempts.delete(k);

  const id = randomUUID();
  const otp = String(randomInt(100000, 1000000));
  const expiresAt = now + ADMIN_OTP_TTL_MS;
  try {
    await storeOtpChallenge({ id, otp, expiresAt, password, email });
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: smtpUser, pass: smtpPass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
    await transporter.sendMail({
      from: { name: "AI Chronicals News Admin", address: smtpUser },
      to: email,
      subject: "Your AI Chronicals News admin login code",
      text: "Your AI Chronicals News admin verification code is " + otp + ". It expires in five minutes. If you did not request this code, ignore this email.",
      html: "<p>Your AI Chronicals News admin verification code is:</p><p style=\"font-size:28px;font-weight:700;letter-spacing:6px\">" + otp + "</p><p>This code expires in five minutes and can be used only once. If you did not request it, ignore this email.</p>"
    });
    const cookie = createOtpCookie(id, expiresAt, password);
    res.setHeader("Set-Cookie", ADMIN_OTP_COOKIE + "=" + cookie + "; Path=/api/admin; Max-Age=300; HttpOnly; Secure; SameSite=Strict");
    return res.status(200).json({ ok: true, sent: true, expiresInSeconds: 300, destination: email.replace(/^(.).+(@.*)$/, "$1***$2") });
  } catch (error) {
    try { await (await import("@vercel/blob")).del("admin-otp/challenges/" + id + ".json", { access: "private" }); } catch {}
    return res.status(502).json({ ok: false, error: "Could not send the verification email. Check the Preview Gmail App Password and try again." });
  }
}
