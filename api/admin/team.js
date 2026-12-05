import { timingSafeEqual } from "node:crypto";
import { canManageRole, canManageStatus, isValidEmail, isValidRole, normalizeEmail, roleCanAccess, sanitizeMember } from "../../lib/admin/team-core.js";

const TABLE = "acn_team_members";
const AUDIT_TABLE = "acn_team_audit_log";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function config() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const publicKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || serviceKey;
  if (!url || !serviceKey || !publicKey) {
    const error = new Error("Team Management requires SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY.");
    error.status = 503;
    throw error;
  }
  return { url, serviceKey, publicKey };
}

async function supabaseRequest(path, { method = "GET", key, token, body, prefer } = {}) {
  const { url } = config();
  const response = await fetch(url + path, {
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + (token || key),
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(prefer ? { Prefer: prefer } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store"
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) {
    const error = new Error(data?.msg || data?.message || data?.error_description || data?.error || "Supabase request failed");
    error.status = response.status;
    throw error;
  }
  return data;
}

async function writeAudit(actor, action, targetEmail, details = {}) {
  const { serviceKey } = config();
  await supabaseRequest("/rest/v1/" + AUDIT_TABLE, {
    method: "POST",
    key: serviceKey,
    body: [{
      actor_user_id: actor.userId || null,
      actor_email: actor.email,
      action,
      target_email: targetEmail || null,
      details
    }],
    prefer: "return=minimal"
  });
}

async function authenticate(req) {
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const legacyPassword = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const ownerEmail = normalizeEmail(process.env.TEAM_OWNER_EMAIL);
  if (safeEqual(supplied, legacyPassword)) {
    if (!isValidEmail(ownerEmail)) {
      const error = new Error("Set TEAM_OWNER_EMAIL to the account owner's email before managing team access.");
      error.status = 503;
      throw error;
    }
    return { email: ownerEmail, userId: null, role: "owner", bootstrap: true };
  }
  if (!supplied) {
    const error = new Error("Authentication required");
    error.status = 401;
    throw error;
  }

  const { url, publicKey, serviceKey } = config();
  const userResponse = await fetch(url + "/auth/v1/user", {
    headers: { apikey: publicKey, Authorization: "Bearer " + supplied },
    cache: "no-store"
  });
  if (!userResponse.ok) {
    const error = new Error("Supabase session is invalid or expired");
    error.status = 401;
    throw error;
  }
  const user = await userResponse.json();
  const email = normalizeEmail(user.email);
  if (!user.id || !isValidEmail(email)) {
    const error = new Error("Authenticated account has no valid email");
    error.status = 403;
    throw error;
  }

  if (email === ownerEmail) {
    await supabaseRequest("/rest/v1/" + TABLE + "?on_conflict=email", {
      method: "POST",
      key: serviceKey,
      body: [{ auth_user_id: user.id, email, role: "owner", status: "active" }],
      prefer: "resolution=merge-duplicates,return=minimal"
    });
    return { email, userId: user.id, role: "owner", bootstrap: false };
  }

  const rows = await supabaseRequest("/rest/v1/" + TABLE +
    "?select=id,email,role,status&auth_user_id=eq." + encodeURIComponent(user.id) + "&limit=1", {
    key: serviceKey
  });
  const member = Array.isArray(rows) ? rows[0] : null;
  if (!member || !["active", "invited"].includes(member.status) || !isValidRole(member.role)) {
    const error = new Error("This account is not an active AI Chronicals News team member");
    error.status = 403;
    throw error;
  }
  if (member.status === "invited") {
    await supabaseRequest("/rest/v1/" + TABLE + "?id=eq." + encodeURIComponent(member.id), {
      method: "PATCH", key: serviceKey, body: { status: "active", updated_at: new Date().toISOString() }, prefer: "return=minimal"
    });
  }
  return { email, userId: user.id, role: member.role, memberId: member.id, bootstrap: false };
}

async function listMembers(actor) {
  if (!roleCanAccess(actor.role, "admin")) {
    const error = new Error("Only Owner or Admin can view team members");
    error.status = 403;
    throw error;
  }
  const { serviceKey } = config();
  const rows = await supabaseRequest("/rest/v1/" + TABLE +
    "?select=id,email,role,status,created_at,updated_at&order=created_at.asc", { key: serviceKey });
  return (Array.isArray(rows) ? rows : []).map(sanitizeMember);
}

async function inviteMember(actor, body) {
  const email = normalizeEmail(body.email);
  const role = body.role;
  if (!isValidEmail(email)) {
    const error = new Error("Enter a valid email address");
    error.status = 400;
    throw error;
  }
  if (!canManageRole(actor.role, role)) {
    const error = new Error("Your role cannot grant the requested access level");
    error.status = 403;
    throw error;
  }
  if (email === normalizeEmail(process.env.TEAM_OWNER_EMAIL)) {
    const error = new Error("The configured Owner account cannot be invited as another role");
    error.status = 409;
    throw error;
  }

  const { url, serviceKey } = config();
  const redirect = process.env.TEAM_INVITE_REDIRECT_URL || process.env.SITE_URL || "https://ai-chronicals-news.vercel.app/team-management.html";
  const invite = await supabaseRequest("/auth/v1/invite?redirect_to=" + encodeURIComponent(redirect), {
    method: "POST",
    key: serviceKey,
    body: { email, data: { acn_role: role, invited_by: actor.email } }
  });
  const userId = invite?.id;
  if (!userId) {
    const error = new Error("Supabase did not return an invited user ID");
    error.status = 502;
    throw error;
  }

  const memberRows = await supabaseRequest("/rest/v1/" + TABLE + "?on_conflict=email", {
    method: "POST",
    key: serviceKey,
    body: [{ auth_user_id: userId, email, role, status: "invited" }],
    prefer: "resolution=merge-duplicates,return=representation"
  });
  await writeAudit(actor, "member.invited", email, { role });
  return sanitizeMember(Array.isArray(memberRows) ? memberRows[0] : { email, role, status: "invited" });
}

async function updateMember(actor, body) {
  const id = typeof body.id === "string" ? body.id : "";
  const { serviceKey } = config();
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    const error = new Error("Invalid team member ID");
    error.status = 400;
    throw error;
  }
  const rows = await supabaseRequest("/rest/v1/" + TABLE +
    "?select=id,email,role,status&id=eq." + encodeURIComponent(id), { key: serviceKey });
  const target = Array.isArray(rows) ? rows[0] : null;
  if (!target) {
    const error = new Error("Team member not found");
    error.status = 404;
    throw error;
  }

  const changes = {};
  if (body.role !== undefined) {
    if (!canManageRole(actor.role, target.role) || !canManageRole(actor.role, body.role)) {
      const error = new Error("Your role cannot change this member's access level");
      error.status = 403;
      throw error;
    }
    changes.role = body.role;
  }
  if (body.status !== undefined) {
    if (!["active", "suspended", "removed"].includes(body.status) || !canManageStatus(actor.role, target.role) || (body.status === "removed" && actor.role !== "owner")) {
      const error = new Error("Your role cannot change this member's status");
      error.status = 403;
      throw error;
    }
    changes.status = body.status;
  }
  if (!Object.keys(changes).length) {
    const error = new Error("No valid member changes supplied");
    error.status = 400;
    throw error;
  }
  changes.updated_at = new Date().toISOString();
  const updated = await supabaseRequest("/rest/v1/" + TABLE + "?id=eq." + encodeURIComponent(id), {
    method: "PATCH",
    key: serviceKey,
    body: changes,
    prefer: "return=representation"
  });
  await writeAudit(actor, "member.updated", target.email, changes);
  return sanitizeMember(Array.isArray(updated) ? updated[0] : { ...target, ...changes });
}

async function removeMember(actor, body) {
  return updateMember(actor, { id: body.id, status: "removed" });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const actor = await authenticate(req);
    if (req.method === "GET") {
      return res.status(200).json({ ok: true, actor: { email: actor.email, role: actor.role }, members: await listMembers(actor) });
    }
    if (req.method === "POST") {
      const result = await inviteMember(actor, req.body || {});
      return res.status(201).json({ ok: true, member: result, message: "Invitation request accepted by Supabase Auth" });
    }
    if (req.method === "PATCH") {
      const result = await updateMember(actor, req.body || {});
      return res.status(200).json({ ok: true, member: result });
    }
    if (req.method === "DELETE") {
      const result = await removeMember(actor, req.body || {});
      return res.status(200).json({ ok: true, member: result, message: "Membership removed; Supabase account is retained" });
    }
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({ error: status >= 500 ? "Team Management request failed" : error.message });
  }
}
