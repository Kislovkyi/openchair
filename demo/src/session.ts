/** Stands in for src/server/auth/session.ts: whoever opens the demo runs the salon. */
import { PERMISSIONS, type Permission } from "@/server/auth/permissions";
import type { SessionUser } from "../../src/server/auth/session";

export type { SessionUser };

export const OWNER: SessionUser = { id: "owner", name: "Mara", email: "owner@openchair.test", role: "owner", staffId: null, permissions: [...PERMISSIONS] };

export const getSessionUser = async () => OWNER;
export const requireUser = async () => OWNER;
export const can = (user: SessionUser, permission: Permission) => user.permissions.includes(permission);
