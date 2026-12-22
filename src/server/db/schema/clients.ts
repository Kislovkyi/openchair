import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const tz = { withTimezone: true } as const;

/**
 * Salon clients. No accounts: identified by email / phone, verified by a
 * one-time code, managing bookings through signed links.
 */
export const clients = pgTable(
  "clients",
  {
    id: uuid().primaryKey().defaultRandom(),
    firstName: text().notNull(),
    lastName: text(),
    email: text(), // stored lower-cased
    phone: text(), // E.164, e.g. +493023125000
    locale: text().notNull().default("en"),
    emailVerifiedAt: timestamp(tz),
    reviewRequestConsentAt: timestamp(tz), // opt-in for the post-visit review email
    notes: text(), // internal, visible to staff only
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    requiresApproval: boolean().notNull().default(false), // online bookings need salon confirmation
    isBlocked: boolean().notNull().default(false),
    blockedReason: text(),
    lastVisitAt: timestamp(tz),
    mergedIntoId: uuid().references((): AnyPgColumn => clients.id, { onDelete: "set null" }),
    anonymizedAt: timestamp(tz),
    createdAt: timestamp(tz).notNull().defaultNow(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("clients_email_uq")
      .on(t.email)
      .where(sql`${t.email} is not null and ${t.mergedIntoId} is null and ${t.anonymizedAt} is null`),
    index("clients_phone_idx").on(t.phone),
    index("clients_last_name_idx").on(t.lastName, t.firstName),
  ],
);

/** One-time codes that verify a client's email before the first online booking. */
export const clientEmailCodes = pgTable(
  "client_email_codes",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    codeHash: text().notNull(),
    expiresAt: timestamp(tz).notNull(),
    attempts: smallint().notNull().default(0),
    consumedAt: timestamp(tz),
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [index("client_email_codes_email_idx").on(t.email, t.createdAt)],
);
