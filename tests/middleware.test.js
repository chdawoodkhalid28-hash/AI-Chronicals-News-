import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import middleware from "../middleware.js";

const SECRET = "test-admin-secret";

function requestWith(cookie) {
  const cookies = new Map(cookie ? [["acn_admin_access", { value: cookie }]] : []);
  return { url: "https://example.test/connectors.html", cookies: { get: name => cookies.get(name) } };
}

function tokenFor(expiresAt, secret = SECRET) {
  const signature = createHmac("sha256", secret).update(String(expiresAt)).digest("base64url");
  return expiresAt + "." + signature;
}

test("middleware lets a valid unexpired admin cookie through", async () => {
  process.env.ADMIN_PASSWORD = SECRET;
  const result = await middleware(requestWith(tokenFor(Date.now() + 60_000)));
  assert.equal(result, undefined);
});

test("middleware redirects when no cookie is present", async () => {
  process.env.ADMIN_PASSWORD = SECRET;
  const result = await middleware(requestWith(""));
  assert.equal(result.status, 302);
});

test("middleware rejects an expired token", async () => {
  process.env.ADMIN_PASSWORD = SECRET;
  const result = await middleware(requestWith(tokenFor(Date.now() - 1000)));
  assert.equal(result.status, 302);
});

test("middleware rejects a token signed with the wrong secret", async () => {
  process.env.ADMIN_PASSWORD = SECRET;
  const result = await middleware(requestWith(tokenFor(Date.now() + 60_000, "other-secret")));
  assert.equal(result.status, 302);
});
