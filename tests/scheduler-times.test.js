import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const engineering = await readFile(new URL("../.github/workflows/cron-engineering.yml", import.meta.url), "utf8");
const newsroom = await readFile(new URL("../.github/workflows/cron-newsroom.yml", import.meta.url), "utf8");
const production = await readFile(new URL("../.github/workflows/cron-production.yml", import.meta.url), "utf8");

test("engineering scheduler runs at 04:00 Pakistan time", () => {
  assert.ok(engineering.includes('cron: "0 23 * * *"'));
  assert.ok(engineering.includes("04:00 Pakistan time"));
});

test("newsroom research scheduler runs at 08:00 Pakistan time", () => {
  assert.ok(newsroom.includes('cron: "0 3 * * *"'));
  assert.ok(newsroom.includes("08:00 Pakistan time"));
});

test("production readiness scheduler runs at 19:00 Pakistan time", () => {
  assert.ok(production.includes('cron: "0 14 * * *"'));
  assert.ok(production.includes("19:00 Pakistan time"));
});
