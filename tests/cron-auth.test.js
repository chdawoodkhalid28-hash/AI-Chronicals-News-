import test from "node:test";
import assert from "node:assert/strict";
import { configuredCronSecrets, hasConfiguredCronSecret, isCronAuthorized } from "../lib/cron-auth.js";

const A = "a".repeat(40);
const B = "b".repeat(40);

test("accepts ACN_CRON_SECRET as the canonical name", () => {
  const env = { ACN_CRON_SECRET: A };
  assert.equal(hasConfiguredCronSecret(env), true);
  assert.equal(isCronAuthorized({ headers: { authorization: "Bearer " + A } }, env), true);
});

test("accepts legacy CRON_SECRET when the canonical name is absent", () => {
  const env = { CRON_SECRET: B };
  assert.equal(isCronAuthorized({ headers: { authorization: "Bearer " + B } }, env), true);
});

test("accepts either configured name during a no-rotation migration", () => {
  const env = { ACN_CRON_SECRET: A, CRON_SECRET: B };
  assert.deepEqual(configuredCronSecrets(env), [A, B]);
  assert.equal(isCronAuthorized({ headers: { authorization: "Bearer " + A } }, env), true);
  assert.equal(isCronAuthorized({ headers: { authorization: "Bearer " + B } }, env), true);
});

test("rejects missing, weak, malformed and incorrect credentials", () => {
  assert.equal(hasConfiguredCronSecret({ ACN_CRON_SECRET: "short", CRON_SECRET: "" }), false);
  assert.equal(isCronAuthorized({ headers: {} }, { ACN_CRON_SECRET: A }), false);
  assert.equal(isCronAuthorized({ headers: { authorization: A } }, { ACN_CRON_SECRET: A }), false);
  assert.equal(isCronAuthorized({ headers: { authorization: "Bearer wrong" } }, { ACN_CRON_SECRET: A }), false);
});
