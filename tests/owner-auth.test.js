import test from "node:test";
import assert from "node:assert/strict";
import { verifyTotp, verifyOwnerStepUpToken } from "../lib/admin/owner-auth.js";

test("TOTP validation rejects malformed codes and missing configuration", () => {
  assert.equal(verifyTotp("", "123456"), false);
  assert.equal(verifyTotp("invalid", "abc123"), false);
});

test("owner step-up token rejects absent or malformed credentials", () => {
  assert.equal(verifyOwnerStepUpToken("", "password", "secret"), false);
  assert.equal(verifyOwnerStepUpToken("not-a-token", "password", "secret"), false);
});
