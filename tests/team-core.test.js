import test from "node:test";
import assert from "node:assert/strict";
import { canManageRole, canManageStatus, isValidEmail, isValidRole, normalizeEmail, roleCanAccess } from "../api/admin/team-core.js";

test("normalizes and validates email addresses", () => {
  assert.equal(normalizeEmail("  EDITOR@Example.com "), "editor@example.com");
  assert.equal(isValidEmail("Editor@example.com"), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail(""), false);
});

test("accepts only the four supported roles", () => {
  for (const role of ["owner", "admin", "editor", "reporter"]) assert.equal(isValidRole(role), true);
  assert.equal(isValidRole("superadmin"), false);
});

test("owner can grant all non-owner roles but cannot create another owner", () => {
  assert.equal(canManageRole("owner", "admin"), true);
  assert.equal(canManageRole("owner", "editor"), true);
  assert.equal(canManageRole("owner", "reporter"), true);
  assert.equal(canManageRole("owner", "owner"), false);
});

test("admin can grant editor and reporter only", () => {
  assert.equal(canManageRole("admin", "editor"), true);
  assert.equal(canManageRole("admin", "reporter"), true);
  assert.equal(canManageRole("admin", "admin"), false);
  assert.equal(canManageRole("admin", "owner"), false);
});

test("editors and reporters cannot manage membership", () => {
  for (const role of ["editor", "reporter", "invalid"]) {
    assert.equal(canManageRole(role, "reporter"), false);
    assert.equal(canManageStatus(role, "reporter"), false);
  }
});

test("only admin-level roles can access the member management list", () => {
  assert.equal(roleCanAccess("owner", "admin"), true);
  assert.equal(roleCanAccess("admin", "admin"), true);
  assert.equal(roleCanAccess("editor", "admin"), false);
  assert.equal(roleCanAccess("reporter", "admin"), false);
});

test("admins cannot manage other admin or owner accounts", () => {
  assert.equal(canManageStatus("admin", "admin"), false);
  assert.equal(canManageStatus("admin", "owner"), false);
  assert.equal(canManageStatus("admin", "editor"), true);
  assert.equal(canManageStatus("owner", "admin"), true);
});
