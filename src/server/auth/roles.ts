import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";

/**
 * Better Auth access control covers account management only (who may create
 * users, reset passwords, revoke sessions). Salon permissions (bookings,
 * prices, content) are handled by our own permission layer.
 */
export const ac = createAccessControl(defaultStatements);

export const roles = {
  owner: ac.newRole(adminAc.statements),
  manager: ac.newRole(userAc.statements),
  staff: ac.newRole(userAc.statements),
};

export type Role = keyof typeof roles;
export const ROLES = Object.keys(roles) as Role[];
