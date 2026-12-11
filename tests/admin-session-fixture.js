import { createHmac } from "node:crypto";

export function adminSessionCookie(password, ttlMs = 10 * 60 * 1000) {
  const expiresAt = String(Date.now() + ttlMs);
  const signature = createHmac("sha256", password)
    .update("acn-admin-email-v2:" + expiresAt)
    .digest("base64url");
  return "acn_admin_access=" + expiresAt + "." + signature;
}
