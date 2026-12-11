import { isAdminRequest } from "../../lib/admin-session.js";
import {
  createOwnerStepUpToken, OWNER_STEP_UP_COOKIE, OWNER_STEP_UP_MS,
  readCookie, verifyTotp, verifyOwnerStepUpToken
} from "../../lib/admin/owner-auth.js";

const ADMIN_COOKIE = "acn_admin_access";

function hasCookie(req, name) {
  return Boolean(readCookie(req, name));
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

function cookie(value, maxAge) {
  return OWNER_STEP_UP_COOKIE + "=" + value + "; Path=/api/admin; Max-Age=" + maxAge +
    "; HttpOnly; Secure; SameSite=Strict";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie, Origin");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const adminPassword = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const totpSecret = process.env.ADMIN_TOTP_SECRET;
  if (!adminPassword || !totpSecret) {
    return res.status(503).json({ ok: false, error: "Owner step-up is not configured; set ADMIN_PASSWORD and ADMIN_TOTP_SECRET in Preview environment." });
  }
  if (!hasCookie(req, ADMIN_COOKIE) || !isAdminRequest(req)) {
    return res.status(401).json({ ok: false, error: "An active Admin browser session is required." });
  }

  if (req.method === "GET") {
    const parts = readCookie(req, OWNER_STEP_UP_COOKIE);
    const active = verifyOwnerStepUpToken(parts, adminPassword, totpSecret);
    return res.status(active ? 200 : 401).json({ ok: active, role: active ? "OWNER" : null, authorization: active ? "active" : "step_up_required" });
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", cookie("", 0));
    return res.status(200).json({ ok: true, authorization: "revoked" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!sameOrigin(req)) return res.status(403).json({ ok: false, error: "Same-origin request required." });
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!verifyTotp(totpSecret, code)) {
    return res.status(401).json({ ok: false, error: "Owner verification failed." });
  }

  const token = createOwnerStepUpToken(adminPassword, totpSecret);
  res.setHeader("Set-Cookie", cookie(token, Math.floor(OWNER_STEP_UP_MS / 1000)));
  return res.status(200).json({ ok: true, role: "OWNER", authorization: "active", expiresInSeconds: Math.floor(OWNER_STEP_UP_MS / 1000) });
}
