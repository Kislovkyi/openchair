import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Translated } from "@/lib/i18n/locales";
import { users } from "./auth";
import { clients } from "./clients";
import {
  actorType,
  appointmentStatus,
  bookingSource,
  cancelReason,
  priceType,
} from "./enums";
import { services } from "./services";
import { staff } from "./staff";

const tz = { withTimezone: true } as const;

/**
 * One visit of one person with one staff member. Several services with the
 * same staff member are items of a single appointment; two people booked
 * together are two appointments sharing a groupId.
 *
 * Double bookings are impossible at the database level: see the exclusion
 * constraint `appointments_no_overlap` in the custom migration.
 */
export const appointments = pgTable(
  "appointments",
  {
    id: uuid().primaryKey().defaultRandom(),
    reference: text().notNull(), // short human-readable code, e.g. "K7M3QX"
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    guestName: text(), // booked for someone else (e.g. a child)
    staffId: uuid()
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    staffRequested: boolean().notNull().default(false), // client explicitly chose this person
    groupId: uuid(),
    startsAt: timestamp(tz).notNull(),
    endsAt: timestamp(tz).notNull(), // end of service for the client
    busyUntil: timestamp(tz).notNull(), // endsAt + cleanup buffer: chair is blocked until then
    status: appointmentStatus().notNull().default("confirmed"),
    source: bookingSource().notNull(),
    locale: text().notNull().default("en"),
    customerNote: text(),
    internalNote: text(),
    totalPriceCents: integer(), // snapshot at booking time
    totalPriceMaxCents: integer(),
    hasPriceOnRequest: boolean().notNull().default(false),
    manageTokenHash: text(), // sha256 of the token in the client's manage link
    confirmedAt: timestamp(tz),
    arrivedAt: timestamp(tz),
    startedAt: timestamp(tz),
    completedAt: timestamp(tz),
    noShowAt: timestamp(tz),
    cancelledAt: timestamp(tz),
    cancelledByType: actorType(),
    cancelledBy: text().references(() => users.id, { onDelete: "set null" }),
    cancelReason: cancelReason(),
    cancelNote: text(),
    isLateCancellation: boolean().notNull().default(false),
    reminderSentAt: timestamp(tz),
    reviewRequestSentAt: timestamp(tz),
    createdByType: actorType().notNull(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    version: integer().notNull().default(1), // optimistic locking for concurrent edits
    createdAt: timestamp(tz).notNull().defaultNow(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("appointments_reference_uq").on(t.reference),
    uniqueIndex("appointments_manage_token_uq").on(t.manageTokenHash),
    index("appointments_staff_time_idx").on(t.staffId, t.startsAt),
    index("appointments_client_time_idx").on(t.clientId, t.startsAt),
    index("appointments_status_time_idx").on(t.status, t.startsAt),
    index("appointments_group_idx").on(t.groupId).where(sql`${t.groupId} is not null`),
    check("appointments_time_order", sql`${t.endsAt} > ${t.startsAt} and ${t.busyUntil} >= ${t.endsAt}`),
    check(
      "appointments_cancel_consistency",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`,
    ),
  ],
);

/** Services within an appointment, with name/price/duration frozen at booking time. */
export const appointmentItems = pgTable(
  "appointment_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    appointmentId: uuid()
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    serviceId: uuid()
      .notNull()
      .references(() => services.id, { onDelete: "restrict" }),
    position: smallint().notNull(),
    name: jsonb().$type<Translated>().notNull(),
    durationMinutes: smallint().notNull(),
    priceType: priceType().notNull(),
    priceCents: integer(),
    priceMaxCents: integer(),
    staffNote: text(), // e.g. colour formula, clipper guard lengths
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("appointment_items_position_uq").on(t.appointmentId, t.position),
    index("appointment_items_service_idx").on(t.serviceId),
  ],
);
