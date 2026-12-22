/** Demo staff accounts for local testing / the preview (password from SEED_DEMO_PASSWORD). */
import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import type { Role } from "@/server/auth/roles";
import type { Database } from "./client";
import * as s from "./schema";

export const DEMO_USERS: { email: string; name: string; role: Role; staff?: string }[] = [
  { email: "owner@openchair.test", name: "Mara", role: "owner", staff: "mara" },
  { email: "desk@openchair.test", name: "Front desk", role: "manager" },
  { email: "timo@openchair.test", name: "Timo", role: "staff", staff: "timo" },
];

export async function seedUsers(db: Database, staffIds: Record<string, string>, password: string) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  for (const u of DEMO_USERS) {
    const user = await ctx.internalAdapter.createUser({ email: u.email, name: u.name, emailVerified: true }, { method: "admin" });
    await db.update(s.users).set({ role: u.role }).where(eq(s.users.id, user.id));
    await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
    await db.insert(s.userProfiles).values({ userId: user.id });
    if (u.staff) await db.update(s.staff).set({ userId: user.id }).where(eq(s.staff.id, staffIds[u.staff]));
  }
}
