import { del, get, list, put } from "@vercel/blob";
import { timingSafeEqual } from "node:crypto";
import { ALLOWED_DECISIONS, canCreateRecord, isValidId, sanitizeItem, validateItem } from "./queue-core.js";

const PREFIX = "approval-queue/";
const MAX_RECORDS = 20;
const TABLE = "approval_queue";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function recordPath(id) {
  return PREFIX + id + ".json";
}

function supabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1 || "";
  if (!url || !key) return null;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    throw new Error("SUPABASE_URL must be a valid Supabase project URL");
  }
  return { url, key };
}

async function supabaseRequest(path, options = {}) {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase server credentials are not configured");
  const response = await fetch(config.url + "/rest/v1/" + TABLE + path, {
    ...options,
    headers: {
      apikey: config.key,
      Authorization: "Bearer " + config.key,
      Accept: "application/json",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(12000)
  });
  const bodyText = await response.text();
  let data = null;
  if (bodyText) {
    try { data = JSON.parse(bodyText); }
    catch { throw new Error("Supabase returned a non-JSON response"); }
  }
  if (!response.ok) {
    const detail = data && (data.message || data.details || data.hint) || "Supabase request failed";
    const error = new Error("Supabase " + response.status + ": " + detail);
    error.statusCode = response.status;
    throw error;
  }
  return data;
}

async function supabaseReadAll() {
  const rows = await supabaseRequest("?select=id,saved_at,record&order=saved_at.desc&limit=100");
  if (!Array.isArray(rows)) throw new Error("Supabase approval_queue returned an invalid response");
  return rows
    .map(row => {
      const item = row && row.record && typeof row.record === "object" ? row.record : null;
      if (!item || !validateItem(item)) return null;
      try {
        const safeItem = sanitizeItem(item);
        if (typeof item.decisionAt === "string") safeItem.decisionAt = item.decisionAt.slice(0, 64);
        return safeItem;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")))
    .slice(0, MAX_RECORDS);
}

async function supabaseWrite(item) {
  await supabaseRequest("?on_conflict=id", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    },
    body: JSON.stringify([{
      id: item.id,
      saved_at: item.savedAt,
      record: item
    }])
  });
}

async function supabaseGetOne(id) {
  const rows = await supabaseRequest("?select=id,saved_at,record&id=eq." + encodeURIComponent(id) + "&limit=1");
  const item = Array.isArray(rows) && rows[0] && rows[0].record ? rows[0].record : null;
  if (!item || !validateItem(item)) return null;
  const safeItem = sanitizeItem(item);
  if (typeof item.decisionAt === "string") safeItem.decisionAt = item.decisionAt.slice(0, 64);
  return safeItem;
}

async function supabaseDelete(id) {
  await supabaseRequest("?id=eq." + encodeURIComponent(id), {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

async function readRecord(pathname) {
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const raw = await new Response(result.stream).text();
  return JSON.parse(raw);
}

async function writeRecord(item) {
  await put(recordPath(item.id), JSON.stringify(item), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json; charset=utf-8",
    cacheControlMaxAge: 60
  });
}

async function readBlobRecords() {
  const found = [];
  let cursor;
  let hasMore = true;
  while (hasMore && found.length < MAX_RECORDS * 5) {
    const page = await list({ prefix: PREFIX, limit: 100, cursor });
    for (const blob of page.blobs || []) {
      if (!blob.pathname.endsWith(".json")) continue;
      try {
        const item = await readRecord(blob.pathname);
        if (item && validateItem(item)) found.push(item);
      } catch {
        // Skip a corrupt record without failing the entire admin queue.
      }
    }
    hasMore = Boolean(page.hasMore);
    cursor = page.cursor;
    if (!cursor) break;
  }
  return found
    .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")))
    .slice(0, MAX_RECORDS);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(supplied, expected)) {
    return res.status(expected ? 401 : 503).json({
      error: expected ? "Admin authentication failed" : "Admin password is not configured"
    });
  }

  const useSupabase = Boolean(process.env.SUPABASE_URL &&
    (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1));
  const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

  try {
    if (useSupabase) {
      if (req.method === "GET") {
        const items = await supabaseReadAll();
        return res.status(200).json({ ok: true, items, count: items.length, persistence: "supabase", publication: "DISABLED" });
      }
      if (req.method === "POST") {
        const item = req.body && req.body.item;
        if (!validateItem(item)) return res.status(400).json({ error: "Invalid approval queue record" });
        const safeItem = sanitizeItem(item);
        const existingItems = await supabaseReadAll();
        if (!canCreateRecord(existingItems, safeItem.id, MAX_RECORDS)) {
          return res.status(409).json({ error: "Approval queue is full", maxRecords: MAX_RECORDS, publication: "DISABLED" });
        }
        await supabaseWrite(safeItem);
        return res.status(200).json({ ok: true, item: safeItem, persistence: "supabase", publication: "DISABLED" });
      }
      if (req.method === "PATCH") {
        const id = req.body && req.body.id;
        const decision = req.body && req.body.decision;
        if (!isValidId(id) || !ALLOWED_DECISIONS.has(decision)) return res.status(400).json({ error: "Invalid queue decision" });
        const item = await supabaseGetOne(id);
        if (!item || !validateItem(item)) return res.status(404).json({ error: "Queue record not found" });
        const safeItem = sanitizeItem(item);
        safeItem.decision = decision;
        safeItem.decisionAt = new Date().toISOString();
        safeItem.savedAt = safeItem.savedAt || safeItem.decisionAt;
        await supabaseWrite(safeItem);
        return res.status(200).json({ ok: true, item: safeItem, persistence: "supabase", publication: "DISABLED" });
      }
      if (req.method === "DELETE") {
        const id = req.body && req.body.id;
        if (!isValidId(id)) return res.status(400).json({ error: "Invalid queue record id" });
        await supabaseDelete(id);
        return res.status(200).json({ ok: true, id, persistence: "supabase", publication: "DISABLED" });
      }
      res.setHeader("Allow", "GET, POST, PATCH, DELETE");
      return res.status(405).json({ error: "Method not allowed" });
    }

    if (!useBlob) return res.status(503).json({ error: "Neither Supabase nor private Blob storage is configured" });

    if (req.method === "GET") {
      const items = await readBlobRecords();
      return res.status(200).json({ ok: true, items, count: items.length, persistence: "private-vercel-blob", publication: "DISABLED" });
    }
    if (req.method === "POST") {
      const item = req.body && req.body.item;
      if (!validateItem(item)) return res.status(400).json({ error: "Invalid approval queue record" });
      const safeItem = sanitizeItem(item);
      const existingItems = await readBlobRecords();
      if (!canCreateRecord(existingItems, safeItem.id, MAX_RECORDS)) {
        return res.status(409).json({ error: "Approval queue is full", maxRecords: MAX_RECORDS, publication: "DISABLED" });
      }
      await writeRecord(safeItem);
      return res.status(200).json({ ok: true, item: safeItem, persistence: "private-vercel-blob", publication: "DISABLED" });
    }
    if (req.method === "PATCH") {
      const id = req.body && req.body.id;
      const decision = req.body && req.body.decision;
      if (!isValidId(id) || !ALLOWED_DECISIONS.has(decision)) return res.status(400).json({ error: "Invalid queue decision" });
      const item = await readRecord(recordPath(id));
      if (!item || !validateItem(item)) return res.status(404).json({ error: "Queue record not found" });
      item.decision = decision;
      item.decisionAt = new Date().toISOString();
      await writeRecord(item);
      return res.status(200).json({ ok: true, item, persistence: "private-vercel-blob", publication: "DISABLED" });
    }
    if (req.method === "DELETE") {
      const id = req.body && req.body.id;
      if (!isValidId(id)) return res.status(400).json({ error: "Invalid queue record id" });
      await del(recordPath(id), { access: "private" });
      return res.status(200).json({ ok: true, id, persistence: "private-vercel-blob", publication: "DISABLED" });
    }
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? (error.statusCode >= 500 ? 502 : error.statusCode) : 500;
    return res.status(status).json({
      error: "Approval queue operation failed",
      detail: error.message
    });
  }
}
