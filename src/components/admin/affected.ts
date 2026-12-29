import { counted } from "@/lib/format";
import type { AffectedAppointment } from "@/app/admin/actions/team";

type Contact = Pick<AffectedAppointment, "hasEmail" | "phone">;

/** What the team has to know after cancelling. Only clients with an email address hear about it from the system. */
export function cancelledText({ hasEmail, phone }: Contact): string {
  if (hasEmail) return "Cancelled, client told";
  return phone ? "Cancelled. No email address, please call or write" : "Cancelled. No email address or phone number";
}

export function cancelAllQuestion(open: Contact[]): string {
  const silent = open.filter((a) => !a.hasEmail).length;
  const told = silent === 0 ? "The clients get an email." : silent === open.length ? "None of the clients has an email address, so nobody is told." : `${silent} of the clients ${silent === 1 ? "has" : "have"} no email address and will not be told.`;
  return `Cancel ${counted(open.length, "open appointment")}? ${told}`;
}
