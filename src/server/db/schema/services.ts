import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Translated } from "@/lib/i18n/locales";
import { users } from "./auth";
import { bookingMode, priceType } from "./enums";
import { staff } from "./staff";

const tz = { withTimezone: true } as const;

export const serviceCategories = pgTable(
  "service_categories",
  {
    id: uuid().primaryKey().defaultRandom(),
    slug: text().notNull(),
    name: jsonb().$type<Translated>().notNull(),
    description: jsonb().$type<Translated>(),
    sortOrder: integer().notNull().default(0),
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("service_categories_slug_uq").on(t.slug)],
);

const priceConsistency = (t: {
  priceType: unknown;
  priceCents: unknown;
  priceMaxCents: unknown;
}) => sql`(
  (${t.priceType} in ('fixed', 'from') and ${t.priceCents} is not null and ${t.priceMaxCents} is null)
  or (${t.priceType} = 'range' and ${t.priceCents} is not null and ${t.priceMaxCents} >= ${t.priceCents})
  or (${t.priceType} = 'on_request' and ${t.priceMaxCents} is null)
)`;

export const services = pgTable(
  "services",
  {
    id: uuid().primaryKey().defaultRandom(),
    categoryId: uuid()
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
    slug: text().notNull(),
    name: jsonb().$type<Translated>().notNull(),
    description: jsonb().$type<Translated>(),
    durationMinutes: smallint().notNull(),
    bufferAfterMinutes: smallint().notNull().default(0), // cleanup time, blocks the chair but not the client
    priceType: priceType().notNull().default("fixed"),
    priceCents: integer(),
    priceMaxCents: integer(),
    bookingMode: bookingMode().notNull().default("instant"),
    isActive: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    createdAt: timestamp(tz).notNull().defaultNow(),
    updatedAt: timestamp(tz).notNull().defaultNow().$onUpdate(() => new Date()),
    archivedAt: timestamp(tz),
  },
  (t) => [
    uniqueIndex("services_slug_uq").on(t.slug),
    index("services_category_idx").on(t.categoryId, t.sortOrder),
    check("services_duration", sql`${t.durationMinutes} > 0`),
    check("services_buffer", sql`${t.bufferAfterMinutes} >= 0`),
    check("services_price", priceConsistency(t)),
  ],
);

/** Which staff member performs which service, with optional per-person duration/price. */
export const staffServices = pgTable(
  "staff_services",
  {
    staffId: uuid()
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    serviceId: uuid()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    durationMinutes: smallint(), // null = service default
    priceCents: integer(), // null = service default
    priceMaxCents: integer(),
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.staffId, t.serviceId] }),
    check("staff_services_duration", sql`${t.durationMinutes} is null or ${t.durationMinutes} > 0`),
  ],
);

/**
 * Scheduled price list changes ("ab 1. Januar: Herrenschnitt 22 €"). Applied by
 * the worker on the effective date; also serves as price history.
 */
export const servicePriceChanges = pgTable(
  "service_price_changes",
  {
    id: uuid().primaryKey().defaultRandom(),
    serviceId: uuid()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    staffId: uuid().references(() => staff.id, { onDelete: "cascade" }), // null = base price
    effectiveFrom: date({ mode: "string" }).notNull(),
    priceType: priceType().notNull(),
    priceCents: integer(),
    priceMaxCents: integer(),
    durationMinutes: smallint(),
    note: text(),
    appliedAt: timestamp(tz),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp(tz).notNull().defaultNow(),
  },
  (t) => [
    index("service_price_changes_pending_idx").on(t.effectiveFrom).where(sql`${t.appliedAt} is null`),
    check("service_price_changes_price", priceConsistency(t)),
  ],
);
