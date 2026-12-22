import { pgEnum } from "drizzle-orm/pg-core";

export const appointmentStatus = pgEnum("appointment_status", [
  "requested", // waiting for salon confirmation (on-request services, flagged clients)
  "confirmed",
  "arrived",
  "in_service",
  "completed",
  "no_show",
  "cancelled",
]);

export const bookingSource = pgEnum("booking_source", [
  "online",
  "phone",
  "instagram",
  "whatsapp",
  "walk_in",
  "in_salon", // follow-up booked at the counter
  "other",
]);

export const cancelReason = pgEnum("cancel_reason", [
  "client_request",
  "staff_absence",
  "salon_closure",
  "salon_other",
  "duplicate",
  "other",
]);

export const actorType = pgEnum("actor_type", ["user", "client", "system"]);

export const priceType = pgEnum("price_type", [
  "fixed", // 20 €
  "from", // from 70 €
  "range", // 100–120 €
  "on_request",
]);

export const bookingMode = pgEnum("booking_mode", [
  "instant", // confirmed immediately
  "request", // salon must confirm
  "offline", // shown in price list, not bookable online
]);

export const absenceKind = pgEnum("absence_kind", ["sick", "vacation", "training", "block", "other"]);
export const absenceStatus = pgEnum("absence_status", ["requested", "approved", "rejected", "cancelled"]);

export const exceptionKind = pgEnum("exception_kind", ["closed", "special_hours"]);

export const outboxStatus = pgEnum("outbox_status", ["pending", "sending", "sent", "failed", "cancelled"]);
