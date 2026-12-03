import { adminSessionCookie, clearAdminSessionCookie, createAdminSession, isAdminRequest, safeEqual } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie, Authorization");

  if (req.method === "GET") {
    const ok = isAdminRequest(req);
    return res.status(ok ? 200 : 401).json({ ok, role: ok ? "ADMIN" : null });
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearAdminSessionCookie());
    return res.status(200).json({ ok: true, loggedOut: true });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD || "";
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(supplied, expected)) {
    return res.status(expected ? 401 : 503).json({
      ok: false,
      error: expected ? "Admin authentication failed" : "Admin password is not configured"
    });
  }

  const session = createAdminSession();
  if (!session) return res.status(503).json({ ok: false, error: "Admin session signing is not configured" });
  res.setHeader("Set-Cookie", adminSessionCookie(session.token));
  return res.status(200).json({ ok: true, role: "ADMIN", expiresAt: session.expiresAt });
}
