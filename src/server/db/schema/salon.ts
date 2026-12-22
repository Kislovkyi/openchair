import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Translated } from "@/lib/i18n/locales";
import { users } from "./auth";
import { exceptionKind } from "./enums";

const tz = { withTimezone: true } as const;

/** Single-row table with salon data and booking rules. */
export const settings = pgTable(
  "settings",
  {
    id: smallint().primaryKey().default(1),
    // Salon data
    salonName: text().notNull(),
    phone: text(),
    whatsapp: text(),
    email: text(),
    street: text(),
    postalCode: text(),
    city: text(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    instagramUrl: text(),
    googleMapsUrl: text(),
    googleReviewUrl: text(),
    timezone: text().notNull().default("Europe/Berlin"),
    // Booking rules
    slotStepMinutes: smallint().notNull().default(15),
    minLeadTimeMinutes: smallint().notNull().default(60),
    bookingHorizonDays: smallint().notNull().default(56),
    freeCancellationHours: smallint().notNull().default(23),
    maxActiveBookingsPerClient: smallint().notNull().default(3),
    noShowApprovalThreshold: smallint().notNull().default(2),
    requireEmailVerification: boolean().notNull().default(true),
    anyStaffStrategy: text().$type<"balanced" | "first_free">().notNull().default("balanced"),
    reminderHoursBefore: smallint().notNull().default(24),
    notificationDelaySeconds: smallint().notNull().default(15), // undo window before emails go out
    clientRetentionMonths: smallint().notNull().default(36), // anonymise inactive clients after this
    cancellationPolicy: jsonb().$type<Translated>(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
    updatedBy: text().references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    check("settings_singleton", sql`${t.id} = 1`),
    check("settings_slot_step", sql`${t.slotStepMinutes} in (5, 10, 15, 20, 30, 60)`),
    check("settings_strategy", sql`${t.anyStaffStrategy} in ('balanced', 'first_free')`),
  ],
);

/** Regular opening hours of the salon (ISO weekday 1 = Monday … 7 = Sunday). No row = closed. */
export const openingHours = pgTable(
  "opening_hours",
  {
    id: uuid().primaryKey().defaultRandom(),
    weekday: smallint().notNull(),
    opensAt: time().notNull(),
    closesAt: time().notNull(),
  },
  (t) => [
    check("opening_hours_weekday", sql`${t.weekday} between 1 and 7`),
    check("opening_hours_range", sql`${t.closesAt} > ${t.opensAt}`),
    index("opening_hours_weekday_idx").on(t.weekday),
  ],
);

/** Salon-wide exceptions: public holidays, closures, shortened days (e.g. 24.12 until 14:00). */
export const calendarExceptions = pgTable(
  "calendar_exceptions",
  {
    id: uuid().primaryKey().defaultRandom(),
    date: date({ mode: "string" }).notNull(),
    kind: exceptionKind().notNull(),
    opensAt: time(),
    closesAt: time(),
    label: jsonb().$type<Translated>(),
    source: text().$type<"holiday" | "manual">().notNull().default("manual"),
    createdAt: timestamp(tz).notNull().defaultNow(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("calendar_exceptions_date_uq").on(t.date),
    check(
      "calendar_exceptions_hours",
      sql`(${t.kind} = 'closed' and ${t.opensAt} is null and ${t.closesAt} is null)
        or (${t.kind} = 'special_hours' and ${t.opensAt} is not null and ${t.closesAt} > ${t.opensAt})`,
    ),
  ],
);
