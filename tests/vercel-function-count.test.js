import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

async function collectApiFiles(directory, relative = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    const childRelative = join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await collectApiFiles(path, childRelative));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(childRelative);
  }
  return files;
}

test("Vercel Hobby deployment stays within the 12 serverless function limit", async () => {
  const apiDirectory = fileURLToPath(new URL("../api/", import.meta.url));
  const files = await collectApiFiles(apiDirectory);
  assert.ok(files.length <= 12, `Found ${files.length} API functions; Hobby allows at most 12: ${files.join(", ")}`);
  assert.ok(!files.some(path => path.endsWith("queue-core.js") || path.endsWith("templateflyer-routing.js")),
    "Shared helpers must remain outside /api so Vercel does not deploy them as functions");
});
