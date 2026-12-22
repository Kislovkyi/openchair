import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { auth } from "./index";
import { resolvePermissions, type Permission, type PermissionOverrides } from "./permissions";
import { ROLES, type Role } from "./roles";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  staffId: string | null;
  permissions: Permission[];
};

/** Current staff user or null. Reads the session cookie (request-time). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || session.user.banned) return null;
  const role = (ROLES as string[]).includes(session.user.role ?? "") ? (session.user.role as Role) : "staff";
  const [profile] = await db.select().from(s.userProfiles).where(eq(s.userProfiles.userId, session.user.id));
  const [member] = await db.select({ id: s.staff.id }).from(s.staff).where(eq(s.staff.userId, session.user.id));
  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role,
    staffId: member?.id ?? null,
    permissions: [...resolvePermissions(role, profile?.permissionOverrides as PermissionOverrides | undefined)],
  };
}

/** For admin pages and actions: redirects to the login when signed out, to the calendar without permission. */
export async function requireUser(permission?: Permission): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/admin/login");
  if (permission && !user.permissions.includes(permission)) redirect("/admin?denied=1");
  return user;
}

export function can(user: SessionUser, permission: Permission) {
  return user.permissions.includes(permission);
}
