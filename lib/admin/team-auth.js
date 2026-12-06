import { timingSafeEqual } from "node:crypto";

const ROLES = Object.freeze(["owner", "admin", "editor", "reporter"]);

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function safeEqual(leftValue, rightValue) {
  if (typeof leftValue !== "string" || typeof rightValue !== "string" || !leftValue || !rightValue) return false;
  const left = Buffer.from(leftValue);
  const right = Buffer.from(rightValue);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function authorizeTeamRequest(req, allowedRoles = ROLES) {
  const authorization = req?.headers?.authorization || req?.headers?.get?.("authorization") || "";
  const supplied = authorization.replace(/^Bearer\s+/i, "");
  if (!supplied) return { ok: false, status: 401, error: "Authentication required" };

  // Keep the current owner-only Admin password flow working until the team
  // migration, Supabase Auth identity and secrets have all been configured.
  // Enabling TEAM_MANAGEMENT_ENABLED switches every protected API to Supabase
  // JWT + active database membership and disables this compatibility path.
  if (process.env.TEAM_MANAGEMENT_ENABLED !== "true") {
    const legacyPassword = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD || "";
    if (!legacyPassword) return { ok: false, status: 503, error: "Admin authentication is not configured" };
    if (!safeEqual(supplied, legacyPassword)) return { ok: false, status: 401, error: "Authentication required" };
    if (!allowedRoles.includes("owner")) return { ok: false, status: 403, error: "Your team role does not permit this action" };
    return {
      ok: true,
      actor: {
        role: "owner",
        email: normalizeEmail(process.env.TEAM_OWNER_EMAIL) || "legacy-admin@local.invalid",
        userId: null,
        authMode: "legacy-admin-password"
      }
    };
  }

  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1 || "";
  const publicKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!url || !serviceKey || !publicKey) {
    return { ok: false, status: 503, error: "Team authentication is not configured" };
  }

  try {
    const userResponse = await fetch(url + "/auth/v1/user", {
      headers: { apikey: publicKey, Authorization: "Bearer " + supplied },
      cache: "no-store"
    });
    if (!userResponse.ok) return { ok: false, status: 401, error: "Supabase session is invalid or expired" };
    const user = await userResponse.json();
    const email = normalizeEmail(user.email);
    if (!user.id || !email || !user.email_confirmed_at) return { ok: false, status: 403, error: "A verified email is required for team access" };

    const ownerEmail = normalizeEmail(process.env.TEAM_OWNER_EMAIL);
    let member;
    if (ownerEmail && email === ownerEmail) {
      const ownerResponse = await fetch(url + "/rest/v1/acn_team_members?on_conflict=email", {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: "Bearer " + serviceKey,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify([{ auth_user_id: user.id, email, role: "owner", status: "active" }])
      });
      if (!ownerResponse.ok) throw new Error("Owner membership could not be synchronized");
      member = { role: "owner", status: "active" };
    } else {
      const query = url + "/rest/v1/acn_team_members?select=id,email,role,status&auth_user_id=eq." +
        encodeURIComponent(user.id) + "&limit=1";
      const memberResponse = await fetch(query, {
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey },
        cache: "no-store"
      });
      if (!memberResponse.ok) throw new Error("Team membership lookup failed");
      const rows = await memberResponse.json();
      member = Array.isArray(rows) ? rows[0] : null;
      if (member?.status === "invited") {
        const activate = await fetch(url + "/rest/v1/acn_team_members?id=eq." + encodeURIComponent(member.id), {
          method: "PATCH",
          headers: {
            apikey: serviceKey,
            Authorization: "Bearer " + serviceKey,
            "Content-Type": "application/json",
            Prefer: "return=minimal"
          },
          body: JSON.stringify({ status: "active", updated_at: new Date().toISOString() })
        });
        if (!activate.ok) throw new Error("Invited membership could not be activated");
        member.status = "active";
      }
    }

    if (!member || member.status !== "active" || !ROLES.includes(member.role)) {
      return { ok: false, status: 403, error: "This account is not an active AI Chronicals News team member" };
    }
    if (!allowedRoles.includes(member.role)) {
      return { ok: false, status: 403, error: "Your team role does not permit this action" };
    }
    return { ok: true, actor: { role: member.role, email, userId: user.id } };
  } catch {
    return { ok: false, status: 503, error: "Team authorization service is unavailable" };
  }
}
