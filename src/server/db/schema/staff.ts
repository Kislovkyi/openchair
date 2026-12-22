import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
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
import { absenceKind, absenceStatus } from "./enums";

const tz = { withTimezone: true } as const;

/**
 * A bookable person. Separate from `users` on purpose: the owner can also be a
 * stylist, a manager may not cut hair, a temp may not need a login.
 */
export const staff = pgTable(
  "staff",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    displayName: text().notNull(),
    slug: text().notNull(),
    title: jsonb().$type<Translated>(), // "Colourist"
    bio: jsonb().$type<Translated>(),
    photoUrl: text(),
    color: text().notNull().default("#C9A227"), // calendar colour
    sortOrder: integer().notNull().default(0),
    isBookableOnline: boolean().notNull().default(true),
    bookableFrom: date({ mode: "string" }), // new colleague becomes bookable from this day
    archivedAt: timestamp(tz), // left the salon: hidden everywhere, history kept
    createdAt: timestamp(tz).notNull().defaultNow(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("staff_slug_uq").on(t.slug),
    uniqueIndex("staff_user_uq").on(t.userId).where(sql`${t.userId} is not null`),
    check("staff_color_hex", sql`${t.color} ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

/**
 * Weekly working-time template. Several rows per weekday = split shift (a gap
 * is a break). validFrom/validTo version the template so changing hours from
 * next month does not rewrite history.
 */
export const staffSchedules = pgTable(
  "staff_schedules",
  {
    id: uuid().primaryKey().defaultRandom(),
    staffId: uuid()
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    weekday: smallint().notNull(), // ISO 1 = Monday … 7 = Sunday
    startsAt: time().notNull(),
    endsAt: time().notNull(),
    validFrom: date({ mode: "string" }).notNull(),
    validTo: date({ mode: "string" }), // inclusive, null = open-ended
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [
    check("staff_schedules_weekday", sql`${t.weekday} between 1 and 7`),
    check("staff_schedules_range", sql`${t.endsAt} > ${t.startsAt}`),
    check("staff_schedules_validity", sql`${t.validTo} is null or ${t.validTo} >= ${t.validFrom}`),
    index("staff_schedules_staff_idx").on(t.staffId, t.weekday),
  ],
);

/** Sick days, vacation, training and ad-hoc blocks (breaks, private appointments). */
export const staffAbsences = pgTable(
  "staff_absences",
  {
    id: uuid().primaryKey().defaultRandom(),
    staffId: uuid()
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    kind: absenceKind().notNull(),
    status: absenceStatus().notNull().default("approved"),
    startsAt: timestamp(tz).notNull(),
    endsAt: timestamp(tz).notNull(),
    note: text(),
    requestedBy: text().references(() => users.id, { onDelete: "set null" }),
    decidedBy: text().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp(tz),
    createdAt: timestamp(tz).notNull().defaultNow(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    check("staff_absences_range", sql`${t.endsAt} > ${t.startsAt}`),
    index("staff_absences_staff_idx").on(t.staffId, t.startsAt),
  ],
);
