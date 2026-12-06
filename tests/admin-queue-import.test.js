import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const admin = await readFile(new URL("../admin.html", import.meta.url), "utf8");

test("approval queue import accepts JSON extensions case-insensitively and rejects other files", () => {
  const match = admin.match(/if\(!\/(.*?)\/i\.test\(file\.name\|\|"\|"\)\)/);
  assert.ok(match, "queue import must validate the selected file extension");
  const extension = new RegExp(match[1], "i");
  assert.equal(extension.test("approval-queue.json"), true);
  assert.equal(extension.test("APPROVAL-QUEUE.JSON"), true);
  assert.equal(extension.test("approval-queue.png"), false);
  assert.equal(extension.test("approval-queue.json.png"), false);
});

test("approval queue import reports malformed JSON separately from file-type errors", () => {
  assert.ok(admin.includes("try{parsed=JSON.parse(await file.text());}"));
  assert.ok(admin.includes("catch{throw new Error(\"منتخب فائل درست JSON نہیں۔"));
  assert.ok(admin.includes("صرف .json فائل منتخب کریں"));
});

test("diagnostics reads approval queue persistence from the health configuration object", () => {
  assert.ok(admin.includes('Approval Queue: \"+(c.approvalQueuePersistence||\"browser-local-only\")'));
  assert.ok(!admin.includes('Approval Queue: \"+(data.approvalQueuePersistence||\"browser-local-only\")'));
});
