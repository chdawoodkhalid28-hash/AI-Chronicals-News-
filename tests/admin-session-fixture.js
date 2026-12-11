import { createAdminSessionToken } from "../lib/admin-session.js";

export function adminSessionCookie(password, ttlMs = 10 * 60 * 1000) {
  const token = createAdminSessionToken(Date.now() + ttlMs, password);
  return "acn_admin_access=" + token;
}
