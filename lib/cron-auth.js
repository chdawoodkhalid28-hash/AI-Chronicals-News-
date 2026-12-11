import { timingSafeEqual } from "node:crypto";

const SECRET_NAMES = ["ACN_CRON_SECRET", "CRON_SECRET"];
const MIN_SECRET_LENGTH = 32;

function safeEqual(leftValue, rightValue) {
  const left = Buffer.from(leftValue, "utf8");
  const right = Buffer.from(rightValue, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Accept both deployed secret names during migration; never generate, rotate or log secrets. */
export function configuredCronSecrets(env = process.env) {
  return [...new Set(SECRET_NAMES
    .map(name => env[name])
    .filter(value => typeof value === "string" && value.length >= MIN_SECRET_LENGTH))];
}

export function hasConfiguredCronSecret(env = process.env) {
  return configuredCronSecrets(env).length > 0;
}

export function isCronAuthorized(req, env = process.env) {
  const authorization = req.headers?.authorization;
  if (typeof authorization !== "string") return false;
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const supplied = match[1];
  const secrets = configuredCronSecrets(env);
  let matched = false;
  for (const secret of secrets) matched = safeEqual(supplied, secret) || matched;
  return matched;
}
