import { sql } from "drizzle-orm";
import { bigint, index, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appointments } from "./appointments";
import { users } from "./auth";
import { clients } from "./clients";
import { actorType, outboxStatus } from "./enums";

const tz = { withTimezone: true } as const;

/**
 * Transactional outbox for emails. Written in the same transaction as the
 * change that triggers it; the worker sends due rows. `sendAfter` gives staff
 * an undo window, `dedupeKey` prevents duplicate reminders.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid().primaryKey().defaultRandom(),
    toEmail: text().notNull(),
    template: text().notNull(),
    locale: text().notNull().default("en"),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    appointmentId: uuid().references(() => appointments.id, { onDelete: "set null" }),
    clientId: uuid().references(() => clients.id, { onDelete: "set null" }),
    status: outboxStatus().notNull().default("pending"),
    sendAfter: timestamp(tz).notNull().defaultNow(),
    attempts: smallint().notNull().default(0),
    lastError: text(),
    providerMessageId: text(),
    dedupeKey: text(),
    sentAt: timestamp(tz),
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [
    index("email_outbox_due_idx").on(t.sendAfter).where(sql`${t.status} in ('pending', 'sending')`),
    uniqueIndex("email_outbox_dedupe_uq").on(t.dedupeKey),
    index("email_outbox_appointment_idx").on(t.appointmentId),
  ],
);

/** Who changed what and when. Append-only. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp(tz).notNull().defaultNow(),
    actorType: actorType().notNull(),
    actorUserId: text().references(() => users.id, { onDelete: "set null" }),
    actorClientId: uuid().references(() => clients.id, { onDelete: "set null" }),
    action: text().notNull(), // e.g. "appointment.moved"
    entityType: text().notNull(),
    entityId: text().notNull(),
    changes: jsonb().$type<{ before?: unknown; after?: unknown }>(),
    meta: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entityType, t.entityId, t.occurredAt),
    index("audit_log_time_idx").on(t.occurredAt),
  ],
);
