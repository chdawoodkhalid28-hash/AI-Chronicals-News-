export const TEAM_ROLES = Object.freeze(["owner", "admin", "editor", "reporter"]);
export const TEAM_STATUSES = Object.freeze(["invited", "active", "suspended", "removed"]);

const ROLE_LEVEL = Object.freeze({ owner: 4, admin: 3, editor: 2, reporter: 1 });

export function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(value) {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email);
}

export function isValidRole(role) {
  return TEAM_ROLES.includes(role);
}

export function canManageRole(actorRole, targetRole) {
  if (!isValidRole(actorRole) || !isValidRole(targetRole)) return false;
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  return actorRole === "admin" && (targetRole === "editor" || targetRole === "reporter");
}

export function canManageStatus(actorRole, targetRole) {
  if (!isValidRole(actorRole) || !isValidRole(targetRole) || targetRole === "owner") return false;
  return actorRole === "owner" || (actorRole === "admin" && (targetRole === "editor" || targetRole === "reporter"));
}

export function roleCanAccess(actorRole, minimumRole = "reporter") {
  return Boolean(ROLE_LEVEL[actorRole] && ROLE_LEVEL[minimumRole] && ROLE_LEVEL[actorRole] >= ROLE_LEVEL[minimumRole]);
}

export function sanitizeMember(member) {
  return {
    id: member.id,
    email: normalizeEmail(member.email),
    role: member.role,
    status: member.status,
    created_at: member.created_at,
    updated_at: member.updated_at
  };
}
