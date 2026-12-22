import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { db } from "../db/client";
import { sendNow } from "../email/outbox";
import { ac, roles } from "./roles";

/**
 * Staff authentication (owner / manager / staff). Clients never get accounts:
 * they manage bookings through signed links.
 */
export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", usePlural: true }),
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: (process.env.TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // accounts are created by the owner
    minPasswordLength: 10,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    // sent directly (not via the outbox) so the one-time link is never stored
    sendResetPassword: async ({ user, url }) => {
      await sendNow(db, user.email, "en", { template: "password_reset", name: user.name, url });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // staff stay signed in on their phones for 30 days
    updateAge: 60 * 60 * 24,
  },
  rateLimit: { enabled: true, window: 60, max: 30 },
  plugins: [admin({ ac, roles, defaultRole: "staff", adminRoles: ["owner"] }), nextCookies()],
});
