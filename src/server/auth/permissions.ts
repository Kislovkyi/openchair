import type { Role } from "./roles";

/**
 * Salon-level permissions. Each role has sensible defaults; the owner can
 * grant or revoke individual permissions per person (stored in
 * user_profiles.permission_overrides).
 */
export const PERMISSIONS = [
  "calendar.view_all", // see every staff member's calendar
  "appointments.manage_all", // create / move / cancel any appointment
  "appointments.manage_own", // create / move / cancel own appointments
  "clients.view_contact", // see phone + email of clients
  "clients.manage", // edit, merge, block clients
  "clients.privacy", // GDPR export / anonymise
  "services.manage", // services, prices, durations
  "schedules.manage", // working hours, closures
  "absences.manage", // approve vacations, record sick days, reassign
  "staff.manage", // staff profiles, user accounts, roles
  "content.manage", // website content: gallery, testimonials, banner
  "reports.view", // operational reports
  "reports.view_revenue", // revenue figures
  "settings.manage", // booking rules, salon data, legal texts
  "audit.view", // change history
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type PermissionOverrides = {
  grant?: Permission[];
  revoke?: Permission[];
};

const ALL = [...PERMISSIONS];

export const ROLE_DEFAULTS: Record<Role, readonly Permission[]> = {
  owner: ALL,
  manager: [
    "calendar.view_all",
    "appointments.manage_all",
    "appointments.manage_own",
    "clients.view_contact",
    "clients.manage",
    "schedules.manage",
    "absences.manage",
    "reports.view",
    "audit.view",
  ],
  staff: ["calendar.view_all", "appointments.manage_own"],
};

export function resolvePermissions(role: Role, overrides?: PermissionOverrides | null): Set<Permission> {
  const result = new Set<Permission>(ROLE_DEFAULTS[role]);
  if (role === "owner") return result; // owner can never lock themselves out
  for (const p of overrides?.grant ?? []) result.add(p);
  for (const p of overrides?.revoke ?? []) result.delete(p);
  return result;
}
