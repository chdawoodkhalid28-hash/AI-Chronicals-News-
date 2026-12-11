import { createAdminSessionToken } from "../lib/admin-session.js";

export function adminSessionHeaders(password = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD) {
  if (!password) throw new Error("Test admin password must be configured");
  const expiresAt = Date.now() + 15 * 60 * 1000;
  return { cookie: "acn_admin_access=" + createAdminSessionToken(expiresAt, password) };
}
