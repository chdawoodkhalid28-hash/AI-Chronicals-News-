import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const engineering = await readFile(new URL("../.github/workflows/cron-engineering.yml", import.meta.url), "utf8");
const newsroom = await readFile(new URL("../.github/workflows/cron-newsroom.yml", import.meta.url), "utf8");
const production = await readFile(new URL("../.github/workflows/cron-production.yml", import.meta.url), "utf8");

test("engineering scheduler runs at 04:00 Pakistan time", () => {
  assert.match(engineering, /cron: "0 23 \\* \\* \\*"/);
  assert.match(engineering, /04:00 Pakistan time/);
});

test("newsroom research scheduler runs at 08:00 Pakistan time", () => {
  assert.match(newsroom, /cron: "0 3 \\* \\* \\*"/);
  assert.match(newsroom, /08:00 Pakistan time/);
});

test("production readiness scheduler runs at 19:00 Pakistan time", () => {
  assert.match(production, /cron: "0 14 \\* \\* \\*"/);
  assert.match(production, /19:00 Pakistan time/);
});
