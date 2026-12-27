"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { normalizePhone } from "@/lib/phone";
import { getAppointmentDetail, searchClients as search } from "@/server/admin/data";
import { audit } from "@/server/audit";
import { can, requireUser, type SessionUser } from "@/server/auth/session";
import { BookingError } from "@/server/booking/load";
import { cancelBooking, createBooking, rescheduleBooking, setAppointmentStatus } from "@/server/booking/service";
import { manageUrl } from "@/server/booking/tokens";
import { db } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { processOutbox } from "@/server/email/outbox";
import { eq } from "drizzle-orm";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  slot_taken: "This time overlaps another appointment.",
  changed: "Somebody else has just changed this appointment. Open it again.",
  slot_unavailable: "This time is not free. Pick another one or enter the time by hand.",
  staff_unavailable: "This person does not offer all the selected services.",
  not_allowed: "This is no longer possible for this appointment.",
  forbidden: "You are not allowed to do that.",
  not_found: "Appointment not found.",
  invalid_input: "Please check your input.",
};

function fail(error: unknown): { ok: false; error: string } {
  if (error instanceof BookingError) return { ok: false, error: ERRORS[error.code] ?? error.message };
  if (error instanceof z.ZodError) return { ok: false, error: ERRORS.invalid_input };
  if (error instanceof Error && error.message === "forbidden") return { ok: false, error: ERRORS.forbidden };
  console.error("[admin]", error);
  return { ok: false, error: "Something went wrong." };
}

function flushEmailsSoon() {
  // delayed (undo window) mails are picked up by the worker; immediate ones go out now
  after(async () => {
    await processOutbox(db).catch(() => {});
  });
}

async function assertCanManage(user: SessionUser, staffId: string) {
  if (can(user, "appointments.manage_all")) return;
  if (can(user, "appointments.manage_own") && user.staffId === staffId) return;
  throw new Error("forbidden");
}

const actorOf = (user: SessionUser) => ({ type: "user" as const, userId: user.id, name: user.name });

export async function loadAppointment(id: string) {
  const user = await requireUser();
  const detail = await getAppointmentDetail(id);
  if (!detail) return null;
  const showContact = can(user, "clients.view_contact") || user.staffId === detail.appointment.staffId;
  const canManage = can(user, "appointments.manage_all") || (can(user, "appointments.manage_own") && user.staffId === detail.appointment.staffId);
  const { appointment: a, client: c, staff: m, items } = detail;
  return {
    canManage,
    appointment: {
      id: a.id,
      reference: a.reference,
      status: a.status,
      source: a.source,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      staffId: a.staffId,
      staffName: m.displayName,
      customerNote: a.customerNote,
      internalNote: a.internalNote,
      isLateCancellation: a.isLateCancellation,
      cancelReason: a.cancelReason,
      createdAt: a.createdAt.toISOString(),
      locale: a.locale,
      // whoever has this link can move and cancel like the client
      manageUrl: canManage ? manageUrl(a.id, a.locale) : null,
    },
    items: items.map((i) => ({ serviceId: i.serviceId, name: (i.name as { en: string }).en, durationMinutes: i.durationMinutes, priceCents: i.priceCents, priceType: i.priceType })),
    client: {
      id: c.id,
      name: [c.firstName, c.lastName].filter(Boolean).join(" "),
      firstName: c.firstName,
      phone: showContact ? c.phone : null,
      email: showContact ? c.email : null,
      notes: c.notes,
      visits: detail.visits,
      noShows: detail.noShows,
      isBlocked: c.isBlocked,
    },
    history: detail.history.map((h) => ({ at: h.log.occurredAt.toISOString(), action: h.log.action, by: h.user ?? (h.log.actorType === "client" ? "Client (online)" : "System") })),
  };
}
export type LoadedAppointment = NonNullable<Awaited<ReturnType<typeof loadAppointment>>>;

export async function changeStatus(id: string, status: "confirmed" | "arrived" | "in_service" | "completed" | "no_show"): Promise<Result> {
  try {
    const user = await requireUser();
    const detail = await getAppointmentDetail(id);
    if (!detail) return fail(new BookingError("not_found", ""));
    await assertCanManage(user, detail.appointment.staffId);
    await setAppointmentStatus(db, id, status, actorOf(user));
    flushEmailsSoon();
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function cancelAppointment(input: { id: string; reason: "client_request" | "staff_absence" | "salon_closure" | "salon_other" | "duplicate" | "other"; note?: string; notify: boolean }): Promise<Result> {
  try {
    const user = await requireUser();
    const detail = await getAppointmentDetail(input.id);
    if (!detail) return fail(new BookingError("not_found", ""));
    await assertCanManage(user, detail.appointment.staffId);
    await cancelBooking(db, input.id, actorOf(user), { reason: input.reason, note: input.note, notifyClient: input.notify });
    flushEmailsSoon();
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function moveAppointment(input: { id: string; startsAt: string; staffId: string; force: boolean; notify: boolean }): Promise<Result> {
  try {
    const user = await requireUser();
    const detail = await getAppointmentDetail(input.id);
    if (!detail) return fail(new BookingError("not_found", ""));
    await assertCanManage(user, detail.appointment.staffId);
    await assertCanManage(user, input.staffId);
    await rescheduleBooking(db, input.id, actorOf(user), { startsAt: new Date(input.startsAt), staffId: input.staffId, force: input.force, notifyClient: input.notify });
    flushEmailsSoon();
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function saveNotes(input: { id: string; internalNote: string; clientNotes?: string }): Promise<Result> {
  try {
    const user = await requireUser();
    const detail = await getAppointmentDetail(input.id);
    if (!detail) return fail(new BookingError("not_found", ""));
    await assertCanManage(user, detail.appointment.staffId);
    await db.update(s.appointments).set({ internalNote: input.internalNote.trim() || null }).where(eq(s.appointments.id, input.id));
    if (input.clientNotes !== undefined) {
      await db.update(s.clients).set({ notes: input.clientNotes.trim() || null }).where(eq(s.clients.id, detail.client.id));
    }
    await audit(db, actorOf(user), "appointment.notes", { type: "appointment", id: input.id });
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function findClients(q: string) {
  const user = await requireUser();
  if (q.trim().length < 2) return [];
  const rows = await search(q);
  const contact = can(user, "clients.view_contact");
  return rows.map((c) => ({
    id: c.id,
    name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    phone: contact ? c.phone : null,
    email: contact ? c.email : null,
    isBlocked: c.isBlocked,
  }));
}

const createInput = z.object({
  clientId: z.uuid().optional(),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email(), z.literal("")]).optional(),
  serviceIds: z.array(z.uuid()).min(1).max(5),
  staffId: z.uuid(),
  startsAt: z.iso.datetime(),
  force: z.boolean(),
  source: z.enum(["phone", "instagram", "whatsapp", "walk_in", "in_salon", "other"]),
  note: z.string().trim().max(500).optional(),
  notify: z.boolean(),
});

export async function createAppointment(raw: z.input<typeof createInput>): Promise<Result<{ id: string; reference: string; manageUrl: string }>> {
  try {
    const user = await requireUser();
    const input = createInput.parse(raw);
    await assertCanManage(user, input.staffId);
    if (!input.clientId && !input.firstName) return { ok: false, error: "Pick a client or enter a name." };
    // booking for a client is one thing, changing their name and address another
    const known = input.clientId !== undefined && !can(user, "clients.manage");
    const phone = input.phone && !known ? normalizePhone(input.phone) : null;
    if (input.phone && !known && !phone) return { ok: false, error: "The phone number looks invalid." };
    const { appointment, manageUrl: url } = await createBooking(
      db,
      {
        serviceIds: input.serviceIds,
        staffId: input.staffId,
        startsAt: new Date(input.startsAt),
        client: {
          id: input.clientId,
          firstName: (!known && input.firstName) || "",
          lastName: (!known && input.lastName) || null,
          email: (!known && input.email) || null,
          phone,
          locale: "en",
        },
        internalNote: input.note,
        source: input.source,
        channel: "staff",
        force: input.force,
        notifyClient: input.notify,
      },
      actorOf(user),
    );
    flushEmailsSoon();
    revalidatePath("/admin", "layout");
    return { ok: true, id: appointment.id, reference: appointment.reference, manageUrl: url };
  } catch (error) {
    return fail(error);
  }
}
