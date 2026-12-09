// Server/services/rbacService.js
// Role-based access control. Roles, permissions and assignments live in the database
// (migrations/20261203_rbac.sql); this file only reads and edits them.
import { QueryTypes } from "sequelize";
import { Permission, Role, RolePermission, User, UserRole, sequelize } from "../models/index.js";
import { recordAuditEntry } from "./auditLogService.js";

export class RbacError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Default role code for a new account of each account type. */
export const DEFAULT_ROLE_BY_ACCOUNT_TYPE = {
  Student: "STUDENT",
  Librarian: "LIBRARIAN_CIRCULATION",
  Admin: "ADMIN",
};

/** Roles and the union of their permission codes for one user. */
export async function getUserAccess(userId, { transaction = null } = {}) {
  const rows = await sequelize.query(
    `SELECT r.role_id, r.code AS role_code, r.name AS role_name, p.code AS permission
       FROM public.user_roles ur
       JOIN public.roles r ON r.role_id = ur.role_id
       LEFT JOIN public.role_permissions rp ON rp.role_id = r.role_id
       LEFT JOIN public.permissions p ON p.permission_id = rp.permission_id
      WHERE ur.user_id = :userId`,
    { replacements: { userId }, type: QueryTypes.SELECT, transaction },
  );
  const roles = new Map();
  const permissions = new Set();
  for (const row of rows) {
    roles.set(row.role_id, { id: String(row.role_id), code: row.role_code, name: row.role_name });
    if (row.permission) permissions.add(row.permission);
  }
  return { roles: [...roles.values()], permissions: [...permissions].sort() };
}

/** Staff = holds any permission beyond the student one (so an upgraded student counts when they hold a librarian role). */
export const hasStaffAccess = (access) => access.permissions.some((code) => code !== "STUDENT_SELF");

async function rolesByCode(codes, transaction) {
  const roles = await Role.findAll({ where: { code: codes }, transaction });
  if (roles.length !== new Set(codes).size) throw new RbacError(422, "One or more roles do not exist.");
  return roles;
}

/** Gives a new account its roles (default for its account type when none are given). */
export async function assignRoles(userId, { accountType, roleCodes, assignedBy = null, transaction }) {
  const codes = roleCodes?.length ? roleCodes : [DEFAULT_ROLE_BY_ACCOUNT_TYPE[accountType]];
  const roles = await rolesByCode(codes, transaction);
  await UserRole.bulkCreate(
    roles.map((role) => ({ user_id: userId, role_id: role.role_id, assigned_by: assignedBy })),
    { transaction, ignoreDuplicates: true },
  );
}

function formatRole(role, userCount = 0) {
  return {
    id: String(role.role_id),
    code: role.code,
    name: role.name,
    description: role.description ?? null,
    isSystem: role.is_system === true,
    permissions: (role.permissions ?? []).map((p) => p.code).sort(),
    userCount: Number(userCount),
  };
}

export async function listPermissions() {
  const rows = await Permission.findAll({ order: [["permission_id", "ASC"]] });
  return rows.map((p) => ({ code: p.code, description: p.description }));
}

export async function listRoles() {
  const [roles, counts] = await Promise.all([
    Role.findAll({ include: [{ model: Permission, as: "permissions", through: { attributes: [] } }], order: [["role_id", "ASC"]] }),
    sequelize.query("SELECT role_id, COUNT(*)::int AS n FROM public.user_roles GROUP BY role_id", { type: QueryTypes.SELECT }),
  ]);
  const countByRole = new Map(counts.map((c) => [String(c.role_id), c.n]));
  return roles.map((role) => formatRole(role, countByRole.get(String(role.role_id)) ?? 0));
}

function cleanRoleInput({ name, description, permissions }) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName || cleanName.length > 100) throw new RbacError(422, "Role name is required (max 100 characters).");
  if (description != null && (typeof description !== "string" || description.length > 255)) {
    throw new RbacError(422, "Description must be at most 255 characters.");
  }
  if (!Array.isArray(permissions) || permissions.some((code) => typeof code !== "string")) {
    throw new RbacError(422, "permissions must be a list of permission codes.");
  }
  return { name: cleanName, description: description?.trim() || null, permissions: [...new Set(permissions)] };
}

async function setRolePermissions(role, codes, transaction) {
  const permissions = await Permission.findAll({ where: { code: codes }, transaction });
  if (permissions.length !== codes.length) throw new RbacError(422, "One or more permissions do not exist.");
  await RolePermission.destroy({ where: { role_id: role.role_id }, transaction });
  await RolePermission.bulkCreate(permissions.map((p) => ({ role_id: role.role_id, permission_id: p.permission_id })), { transaction });
}

async function loadRole(roleId, transaction) {
  return Role.findByPk(roleId, { include: [{ model: Permission, as: "permissions", through: { attributes: [] } }], transaction });
}

export async function createRole(input, actorId) {
  const { name, description, permissions } = cleanRoleInput(input);
  const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 50) || "ROLE";
  return sequelize.transaction(async (transaction) => {
    if (await Role.findOne({ where: { code }, transaction }) || await Role.findOne({ where: { name }, transaction })) {
      throw new RbacError(409, "A role with that name already exists.");
    }
    const role = await Role.create({ code, name, description, is_system: false }, { transaction });
    await setRolePermissions(role, permissions, transaction);
    await recordAuditEntry({ actorUserId: actorId, action: "ROLE_CREATED", entityTable: "roles", entityId: role.role_id, summary: `Created role "${name}" with ${permissions.join(", ") || "no permissions"}.`, transaction });
    return formatRole(await loadRole(role.role_id, transaction));
  });
}

export async function updateRole(roleId, input, actorId) {
  const { name, description, permissions } = cleanRoleInput(input);
  return sequelize.transaction(async (transaction) => {
    const role = await loadRole(roleId, transaction);
    if (!role) throw new RbacError(404, "Role not found.");
    if (role.is_system) throw new RbacError(409, "Built-in roles (Student, Administrator) can't be changed.");
    const clash = await Role.findOne({ where: { name }, transaction });
    if (clash && clash.role_id !== role.role_id) throw new RbacError(409, "A role with that name already exists.");
    const before = role.permissions.map((p) => p.code).sort();
    await role.update({ name, description }, { transaction });
    await setRolePermissions(role, permissions, transaction);
    await recordAuditEntry({ actorUserId: actorId, action: "ROLE_UPDATED", entityTable: "roles", entityId: role.role_id, summary: `Updated role "${name}": ${permissions.sort().join(", ") || "no permissions"}.`, oldValues: { permissions: before }, newValues: { permissions }, transaction });
    return formatRole(await loadRole(role.role_id, transaction));
  });
}

export async function deleteRole(roleId, actorId) {
  return sequelize.transaction(async (transaction) => {
    const role = await Role.findByPk(roleId, { transaction });
    if (!role) throw new RbacError(404, "Role not found.");
    if (role.is_system) throw new RbacError(409, "Built-in roles can't be deleted.");
    if (await UserRole.count({ where: { role_id: role.role_id }, transaction }) > 0) {
      throw new RbacError(409, "Remove this role from every user before deleting it.");
    }
    await role.destroy({ transaction });
    await recordAuditEntry({ actorUserId: actorId, action: "ROLE_DELETED", entityTable: "roles", entityId: role.role_id, summary: `Deleted role "${role.name}".`, transaction });
  });
}

/** Replaces a user's roles. Guards: at least one role; the last administrator can't lose ADMIN. */
export async function setUserRoles(userId, roleCodes, actorId) {
  if (!Array.isArray(roleCodes) || roleCodes.length === 0 || roleCodes.some((c) => typeof c !== "string")) {
    throw new RbacError(422, "Pick at least one role.");
  }
  return sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) throw new RbacError(404, "User not found.");
    const roles = await rolesByCode([...new Set(roleCodes)], transaction);
    const before = await getUserAccess(userId, { transaction });
    const hadAdmin = before.roles.some((r) => r.code === "ADMIN");
    const keepsAdmin = roles.some((r) => r.code === "ADMIN");
    if (hadAdmin && !keepsAdmin) {
      const [{ n }] = await sequelize.query(
        `SELECT COUNT(*)::int AS n FROM public.user_roles ur JOIN public.roles r ON r.role_id = ur.role_id
          WHERE r.code = 'ADMIN' AND ur.user_id <> :userId`,
        { replacements: { userId }, type: QueryTypes.SELECT, transaction },
      );
      if (n === 0) throw new RbacError(409, "This is the last administrator; the Administrator role can't be removed.");
    }
    await UserRole.destroy({ where: { user_id: userId }, transaction });
    await UserRole.bulkCreate(roles.map((r) => ({ user_id: userId, role_id: r.role_id, assigned_by: actorId })), { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "USER_ROLES_CHANGED", entityTable: "user_roles", entityId: userId,
      summary: `Set roles of ${user.email} to ${roles.map((r) => r.name).join(", ")}.`,
      oldValues: { roles: before.roles.map((r) => r.code) }, newValues: { roles: roles.map((r) => r.code) }, transaction,
    });
    return getUserAccess(userId, { transaction });
  });
}
