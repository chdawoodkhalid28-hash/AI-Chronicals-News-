import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "acn_admin_access";
const SESSION_MS = 30 * 60 * 1000;

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function cookieValue(req, name) {
  const header = req.headers?.cookie || "";
  for (const part of String(header).split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

function validSession(token, secret) {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\\d{13}$/.test(parts[0])) return false;
  const expiresAt = Number(parts[0]);
  const now = Date.now();
  if (expiresAt <= now || expiresAt > now + SESSION_MS + 60_000) return false;
  const expected = createHmac("sha256", secret).update(parts[0]).digest("base64url");
  return safeEqual(parts[1], expected);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization, Cookie");
  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;

  if (req.method === "GET") {
    const authenticated = validSession(cookieValue(req, COOKIE_NAME), expected);
    return res.status(authenticated ? 200 : 401).json({
      ok: authenticated,
      role: authenticated ? "ADMIN" : null,
      session: authenticated ? "active" : "expired_or_missing"
    });
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", COOKIE_NAME + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict");
    return res.status(200).json({ ok: true, session: "closed" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const supplied = (req.headers.authorization || "").replace(/^Bearer\\s+/i, "");
  if (!safeEqual(supplied, expected)) {
    return res.status(expected ? 401 : 503).json({
      ok: false,
      error: expected ? "Admin authentication failed" : "Admin password is not configured"
    });
  }

  const expiresAt = String(Date.now() + SESSION_MS);
  const signature = createHmac("sha256", expected).update(expiresAt).digest("base64url");
  const token = expiresAt + "." + signature;
  res.setHeader("Set-Cookie", COOKIE_NAME + "=" + token + "; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict");
  return res.status(200).json({
    ok: true,
    role: "ADMIN",
    access: ["connectors", "tools", "integration-status"],
    session: "active",
    expiresAt: Number(expiresAt)
  });
}
