import { timingSafeEqual } from "node:crypto";
import { handleNewsRequest } from "../../lib/news-handler.js";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const authorization = req.headers.authorization || "";\n  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : authorization;
  if (!safeEqual(supplied, expected)) {
    return res.status(expected ? 401 : 503).json({
      error: expected ? "Admin authentication failed" : "Admin password is not configured"
    });
  }
  return handleNewsRequest(req, res);
}
