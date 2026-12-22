/**
 * Transactional emails (DE/EN). Table-based HTML with inline styles for
 * maximum email-client compatibility, plus a plain-text alternative.
 */
import type { Locale, Translated } from "@/lib/i18n/locales";

export type { Locale };

export type BookingSnapshot = {
  reference: string;
  startsAt: string; // ISO
  endsAt: string; // ISO
  staffName: string;
  clientFirstName: string;
  services: { name: Translated; price: string }[];
  total: string | null;
  manageUrl: string;
  status: "requested" | "confirmed" | "cancelled";
};

export type EmailPayload =
  | { template: "verification_code"; code: string }
  | { template: "booking_confirmed"; booking: BookingSnapshot }
  | { template: "booking_requested"; booking: BookingSnapshot }
  | { template: "booking_rescheduled"; booking: BookingSnapshot }
  | { template: "booking_cancelled_by_client"; booking: BookingSnapshot; late: boolean }
  | { template: "booking_cancelled_by_salon"; booking: BookingSnapshot; message: string | null; rebookUrl: string }
  | { template: "booking_reminder"; booking: BookingSnapshot }
  | { template: "staff_new_booking"; booking: BookingSnapshot; clientName: string; clientPhone: string | null; source: string }
  | { template: "password_reset"; name: string; url: string }
  | { template: "review_request"; firstName: string; staffName: string; reviewUrl: string; bookUrl: string };

export type SalonInfo = { name: string; address: string; phone: string | null; mapsUrl: string | null; policy: Translated | null };

export { formatWhen } from "@/lib/time/format-when";
import { formatWhen } from "@/lib/time/format-when";

const tr = (v: Translated, l: Locale) => v[l] ?? v.en;

const copy = {
  de: {
    hello: (n: string) => `Hallo ${n},`,
    codeSubject: "Dein Bestätigungscode",
    codeText: "hier ist dein Code, um deine E-Mail-Adresse für die Terminbuchung zu bestätigen:",
    codeHint: "Der Code ist 15 Minuten gültig. Wenn du keinen Termin buchen wolltest, kannst du diese E-Mail ignorieren.",
    confirmedSubject: (when: string) => `Termin bestätigt – ${when}`,
    confirmedLead: "dein Termin ist bestätigt. Wir freuen uns auf dich!",
    requestedSubject: "Deine Terminanfrage ist eingegangen",
    requestedLead: "danke für deine Anfrage. Wir prüfen sie und melden uns schnellstmöglich mit einer Bestätigung.",
    rescheduledSubject: (when: string) => `Termin verschoben – ${when}`,
    rescheduledLead: "dein Termin wurde verschoben. Hier sind die neuen Details:",
    cancelledClientSubject: "Termin abgesagt",
    cancelledClientLead: "dein Termin wurde abgesagt. Schade – vielleicht klappt es ein anderes Mal.",
    lateNote: "Hinweis: Die Absage erfolgte kurzfristig. Es gelten unsere Stornobedingungen.",
    cancelledSalonSubject: "Wir mussten deinen Termin absagen",
    cancelledSalonLead: "leider müssen wir deinen Termin absagen. Es tut uns sehr leid!",
    rebook: "Neuen Termin buchen",
    reminderSubject: (when: string) => `Erinnerung: dein Termin ${when}`,
    reminderLead: "kurze Erinnerung an deinen Termin bei uns:",
    staffSubject: (when: string) => `Neue Online-Buchung – ${when}`,
    when: "Wann",
    who: "Bei",
    what: "Leistung",
    total: "Gesamt",
    ref: "Buchungsnummer",
    where: "Wo",
    manage: "Termin ansehen, verschieben oder absagen",
    route: "Route planen",
    payNote: "Bezahlt wird im Salon.",
    footer: "Diese E-Mail wurde automatisch versendet.",
  },
  en: {
    hello: (n: string) => `Hi ${n},`,
    codeSubject: "Your confirmation code",
    codeText: "here is your code to confirm your email address for your booking:",
    codeHint: "The code is valid for 15 minutes. If you didn't try to book, you can ignore this email.",
    confirmedSubject: (when: string) => `Appointment confirmed – ${when}`,
    confirmedLead: "your appointment is confirmed. We're looking forward to seeing you!",
    requestedSubject: "We received your booking request",
    requestedLead: "thanks for your request. We'll review it and confirm as soon as possible.",
    rescheduledSubject: (when: string) => `Appointment moved – ${when}`,
    rescheduledLead: "your appointment has been moved. Here are the new details:",
    cancelledClientSubject: "Appointment cancelled",
    cancelledClientLead: "your appointment has been cancelled. Maybe next time!",
    lateNote: "Note: this was a short-notice cancellation. Our cancellation policy applies.",
    cancelledSalonSubject: "We had to cancel your appointment",
    cancelledSalonLead: "unfortunately we have to cancel your appointment. We're very sorry!",
    rebook: "Book a new appointment",
    reminderSubject: (when: string) => `Reminder: your appointment ${when}`,
    reminderLead: "a quick reminder of your appointment with us:",
    staffSubject: (when: string) => `New online booking – ${when}`,
    when: "When",
    who: "With",
    what: "Service",
    total: "Total",
    ref: "Booking reference",
    where: "Where",
    manage: "View, move or cancel your appointment",
    route: "Get directions",
    payNote: "Payment is made in the salon.",
    footer: "This email was sent automatically.",
  },
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function layout(inner: string, salon: SalonInfo, locale: Locale): string {
  const c = copy[locale];
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#edf3f5;font-family:Helvetica,Arial,sans-serif;color:#10262e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf3f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0b3a47;padding:22px 32px;font-weight:bold;font-size:18px;color:#ffffff">${esc(salon.name)}</td></tr>
<tr><td style="padding:32px">${inner}</td></tr>
<tr><td style="padding:20px 32px;background:#edf3f5;font-size:12px;line-height:1.6;color:#48616a">
${esc(salon.name)} · ${esc(salon.address)}${salon.phone ? ` · ${esc(salon.phone)}` : ""}<br>${c.footer}
</td></tr></table></td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px"><tr><td style="background:#0a7ea4;border-radius:10px">
<a href="${esc(href)}" style="display:inline-block;padding:14px 26px;font-weight:bold;color:#ffffff;text-decoration:none;font-size:15px">${esc(label)}</a></td></tr></table>`;
}

function detailsTable(b: BookingSnapshot, salon: SalonInfo, locale: Locale): string {
  const c = copy[locale];
  const row = (k: string, v: string) =>
    `<tr><td style="padding:10px 0;color:#48616a;font-size:13px;vertical-align:top;width:120px">${k}</td><td style="padding:10px 0;font-size:15px;font-weight:600">${v}</td></tr>`;
  const services = b.services.map((s) => `${esc(tr(s.name, locale))} <span style="color:#075a76">${esc(s.price)}</span>`).join("<br>");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #d3e0e4;border-bottom:1px solid #d3e0e4;margin:20px 0">
${row(c.when, esc(formatWhen(b.startsAt, locale)))}
${row(c.who, esc(b.staffName))}
${row(c.what, services)}
${b.total ? row(c.total, esc(b.total)) : ""}
${row(c.where, `${esc(salon.address)}${salon.mapsUrl ? `<br><a href="${esc(salon.mapsUrl)}" style="color:#075a76;font-weight:normal;font-size:13px">${c.route}</a>` : ""}`)}
${row(c.ref, `<span style="font-family:monospace;letter-spacing:2px">${esc(b.reference)}</span>`)}
</table>`;
}

/** Site origin, taken from the (absolute) manage link so payloads stay self-contained. */
function siteOrigin(b: BookingSnapshot): string | null {
  try {
    return new URL(b.manageUrl).origin;
  } catch {
    return null;
  }
}

/** YYYY-MM-DD of the appointment in the salon's time zone (for the admin calendar link). */
function salonDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function para(s: string): string {
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${s}</p>`;
}

export type RenderedEmail = { subject: string; html: string; text: string };

export function renderEmail(payload: EmailPayload, locale: Locale, salon: SalonInfo): RenderedEmail {
  const c = copy[locale];
  const policy = salon.policy ? tr(salon.policy, locale) : null;
  const small = (s: string) => `<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#48616a">${esc(s)}</p>`;

  const bookingMail = (subject: string, lead: string, b: BookingSnapshot, extra = "", showManage = true): RenderedEmail => {
    const html = layout(
      para(esc(c.hello(b.clientFirstName))) +
        para(esc(lead)) +
        detailsTable(b, salon, locale) +
        extra +
        (showManage ? button(b.manageUrl, c.manage) : "") +
        small(c.payNote) +
        (policy && showManage ? small(policy) : ""),
      salon,
      locale,
    );
    const text = [
      c.hello(b.clientFirstName),
      lead,
      "",
      `${c.when}: ${formatWhen(b.startsAt, locale)}`,
      `${c.who}: ${b.staffName}`,
      `${c.what}: ${b.services.map((s) => `${tr(s.name, locale)} (${s.price})`).join(", ")}`,
      b.total ? `${c.total}: ${b.total}` : "",
      `${c.where}: ${salon.address}`,
      `${c.ref}: ${b.reference}`,
      "",
      showManage ? `${c.manage}: ${b.manageUrl}` : "",
      c.payNote,
    ]
      .filter((l) => l !== "")
      .join("\n");
    return { subject, html, text };
  };

  switch (payload.template) {
    case "verification_code": {
      const html = layout(
        para(esc(c.codeText)) +
          `<div style="margin:24px 0;padding:20px;background:#edf3f5;border-radius:12px;text-align:center;font-family:monospace;font-size:34px;letter-spacing:10px;font-weight:bold">${esc(payload.code)}</div>` +
          small(c.codeHint),
        salon,
        locale,
      );
      return { subject: `${payload.code} – ${c.codeSubject}`, html, text: `${c.codeText}\n\n${payload.code}\n\n${c.codeHint}` };
    }
    case "booking_confirmed":
      return bookingMail(c.confirmedSubject(formatWhen(payload.booking.startsAt, locale)), c.confirmedLead, payload.booking);
    case "booking_requested":
      return bookingMail(c.requestedSubject, c.requestedLead, payload.booking);
    case "booking_rescheduled":
      return bookingMail(c.rescheduledSubject(formatWhen(payload.booking.startsAt, locale)), c.rescheduledLead, payload.booking);
    case "booking_reminder":
      return bookingMail(c.reminderSubject(formatWhen(payload.booking.startsAt, locale)), c.reminderLead, payload.booking);
    case "booking_cancelled_by_client": {
      const origin = siteOrigin(payload.booking);
      const rebook = origin ? button(`${origin}${locale === "de" ? "/de" : ""}/`, c.rebook) : "";
      return bookingMail(c.cancelledClientSubject, c.cancelledClientLead, payload.booking, (payload.late ? small(c.lateNote) : "") + rebook, false);
    }
    case "booking_cancelled_by_salon":
      return bookingMail(
        c.cancelledSalonSubject,
        c.cancelledSalonLead,
        payload.booking,
        (payload.message ? para(`<em>${esc(payload.message)}</em>`) : "") + button(payload.rebookUrl, c.rebook),
        false,
      );
    case "review_request": {
      const de = locale === "de";
      const lines = de
        ? [
            `Hallo ${payload.firstName},`,
            `danke für deinen Besuch bei ${payload.staffName}! Wenn du zufrieden warst, hilft uns eine kurze Bewertung sehr. Sie dauert nur eine Minute.`,
          ]
        : [
            `Hi ${payload.firstName},`,
            `thanks for visiting ${payload.staffName}! If you liked it, a short review would help us a lot. It only takes a minute.`,
          ];
      const note = de
        ? "Du bekommst diese E-Mail nur einmal, weil du bei der Buchung zugestimmt hast."
        : "You get this email only once, because you agreed to it when booking.";
      return {
        subject: de ? "Wie war dein Besuch?" : "How was your visit?",
        html: layout(
          lines.map((l) => para(esc(l))).join("") +
            button(payload.reviewUrl, de ? "Bewertung schreiben" : "Write a review") +
            para(`<a href="${esc(payload.bookUrl)}" style="color:#075a76">${de ? "Nächsten Termin buchen" : "Book your next appointment"}</a>`) +
            small(note),
          salon,
          locale,
        ),
        text: [...lines, "", payload.reviewUrl, "", payload.bookUrl, "", note].join("\n"),
      };
    }
    case "password_reset": {
      // staff area only: always English
      const lines = [
        `Hi ${payload.name},`,
        "someone asked for a new password for your openchair account. Use the button to set it. The link is valid for one hour.",
      ];
      const hint = "If this was not you, ignore this email. Your current password stays valid.";
      return {
        subject: "Set a new password",
        html: layout(lines.map((l) => para(esc(l))).join("") + button(payload.url, "Set a new password") + small(hint), salon, "en"),
        text: [...lines, "", payload.url, "", hint].join("\n"),
      };
    }
    case "staff_new_booking": {
      const b = payload.booking;
      const lines = [
        `${b.reference} · ${formatWhen(b.startsAt, "en")}`,
        `With: ${b.staffName}`,
        `Client: ${payload.clientName}${payload.clientPhone ? ` · ${payload.clientPhone}` : ""}`,
        `Service: ${b.services.map((s) => tr(s.name, "en")).join(", ")}`,
        `Status: ${b.status === "requested" ? "request, please confirm" : "confirmed"} · Source: ${payload.source}`,
      ];
      const origin = siteOrigin(b);
      const calendar = origin ? `${origin}/admin?d=${salonDate(b.startsAt)}` : null;
      return {
        subject: c.staffSubject(formatWhen(b.startsAt, "en")),
        html: layout(lines.map((l) => para(esc(l))).join("") + (calendar ? button(calendar, "Open in calendar") : ""), salon, "en"),
        text: [...lines, ...(calendar ? ["", `Calendar: ${calendar}`] : [])].join("\n"),
      };
    }
  }
}
