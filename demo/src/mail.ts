/** Stands in for src/server/email/transport.ts: emails go to whoever listens on this page. */
export type Mail = { to: string; subject: string; text: string };

const inboxes = new Set<(mail: Mail) => void>();
export function onMail(inbox: (mail: Mail) => void) {
  inboxes.add(inbox);
}

export const MAIL_FROM = "Salon Nordlicht <bookings@salon-nordlicht.example>";

export function mailer() {
  return {
    async sendMail(mail: Mail) {
      inboxes.forEach((inbox) => inbox(mail));
      return { messageId: crypto.randomUUID() };
    },
  };
}
