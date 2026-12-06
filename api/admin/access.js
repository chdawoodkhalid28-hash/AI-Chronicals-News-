import { createHmac } from "node:crypto";
import { authorizeTeamRequest } from "../../lib/admin/team-auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const auth = await authorizeTeamRequest(req, ["owner", "admin"]);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const secret = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  if (!secret) return res.status(503).json({ ok: false, error: "Admin connector session signing is not configured" });
  const expiresAt = String(Date.now() + 30 * 60 * 1000);
  const signature = createHmac("sha256", secret).update(expiresAt).digest("base64url");
  const token = expiresAt + "." + signature;
  res.setHeader("Set-Cookie", "acn_admin_access=" + token + "; Path=/connectors.html; Max-Age=1800; HttpOnly; Secure; SameSite=Strict");
  return res.status(200).json({
    ok: true,
    role: auth.actor.role.toUpperCase(),
    access: ["connectors", "tools", "integration-status"],
    expiresAt: Number(expiresAt)
  });
}
