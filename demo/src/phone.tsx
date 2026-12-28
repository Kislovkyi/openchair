import "./frame.css";
import { app, catchLinks } from "./frame";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BookingFlow } from "@/components/booking/booking-flow";
import { ManageAppointment } from "@/components/booking/manage-appointment";
import { Footer } from "@/components/site/footer";
import { SalonTime } from "@/components/salon-time";
import { Header } from "@/components/site/header";
import { getDictionary } from "@/lib/i18n";
import { getBookingDictionary } from "@/lib/i18n/booking";
import { isLocale, type Locale } from "@/lib/i18n/locales";
import { flowProps } from "@/server/salon/flow-props";
import type { Mail } from "./mail";
import { Hand } from "./hand";

const salon = await app.salon();

type Screen = { path: string; visit: number; locale: Locale; manage?: Awaited<ReturnType<typeof app.manage>> };

let go: (path: string) => Promise<void> = async () => {};

function Phone() {
  const [screen, setScreen] = useState<Screen>({ path: "/", visit: 0, locale: "en" });
  const [mail, setMail] = useState<Mail | null>(null);
  const { locale } = screen;
  const t = getBookingDictionary(locale);

  useEffect(() => {
    go = async (path) => {
      const [, first] = path.split("/");
      const language: Locale = isLocale(first) ? first : "en";
      const token = /\/book\/manage\/(.+)$/.exec(path)?.[1];
      const manage = token ? await app.manage(token, language) : undefined;
      setMail(null);
      setScreen((s) => ({ path, visit: s.visit + 1, locale: language, manage }));
      window.scrollTo(0, 0);
    };
    catchLinks(go);

    // the phone gets the emails for the address that was typed into it
    let address = "";
    document.addEventListener("input", (e) => {
      const field = e.target as HTMLInputElement;
      if (field.type === "email") address = field.value.trim().toLowerCase();
    });
    app.onMail((m) => {
      if (m.to.toLowerCase() === address) setMail(m);
    });
  }, []);

  const code = mail && /\b\d{6}\b/.exec(mail.text)?.[0];
  useEffect(() => {
    if (!mail || code) return;
    const timer = setTimeout(() => setMail(null), 6000);
    return () => clearTimeout(timer);
  }, [mail, code]);

  return (
    <>
      <Header locale={locale} dict={getDictionary(locale)} salon={salon} />
      <main lang={locale} className={screen.manage ? "container-site py-10" : "container-site pt-8"}>
        {screen.manage ? (
          <ManageAppointment key={screen.visit} {...screen.manage} />
        ) : (
          <>
            <h1 className="heading-lg">{t.title}</h1>
            <p className="mt-3 text-lg text-fg-muted">{t.lead}</p>
            <div className="mt-8">
              <BookingFlow key={screen.visit} locale={locale} {...flowProps(salon)} />
            </div>
          </>
        )}
      </main>
      {screen.manage && <Footer dict={getDictionary(locale)} salon={salon} />}

      {mail && (
        <button
          type="button"
          className="mail"
          onClick={() => {
            const field = document.querySelector<HTMLInputElement>('[autocomplete="one-time-code"]');
            if (code && field) Hand.fill(field, code);
            setMail(null);
          }}
        >
          <span className="text-sm text-fg-muted">Email from {salon.settings.salonName}</span>
          <span className="font-semibold">{mail.subject}</span>
          {code && <span className="text-sm text-accent-strong">Tap to enter {code}</span>}
        </button>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SalonTime timeZone={salon.settings.timezone}>
      <Phone />
    </SalonTime>
  </StrictMode>,
);

/** Lets the page around it use this phone, one visible tap after the other. */
const hand = new Hand();
export const remote = {
  async fill(plan: Plan) {
    await go("/");
    await hand.pause(500);
    await hand.tap(() => Hand.byText('[role="checkbox"]', plan.service));
    await hand.tap(() => document.querySelector(".float-bar button"));
    await hand.tap(() => Hand.byText("li button", plan.staff));
    await hand.tap(() => Hand.byText('[role="listbox"] button', plan.day));
    await hand.tap(() => Hand.byText("main button", plan.time));
    const [first, last, email, phone] = ["given-name", "family-name", "email", "tel"].map((name) => () => document.querySelector<HTMLInputElement>(`[autocomplete="${name}"]`));
    await hand.type(first, plan.firstName);
    await hand.type(last, plan.lastName);
    await hand.type(email, plan.email);
    await hand.type(phone, plan.phone);
    await hand.tap(() => document.querySelector('.checkbox:not([aria-hidden="true"])'));
    await hand.tap(() => document.querySelector(".float-bar button"));
    await hand.tap(() => document.querySelector(".mail"));
    await hand.find(() => document.querySelector<HTMLButtonElement>(".float-bar button:enabled"));
  },
  /** The last tap, the one that counts. */
  book: () => hand.tap(() => document.querySelector(".float-bar button"), 0),
  /** Resolves when the answer is on the screen. */
  async result() {
    await hand.find(() => document.querySelector('main [role="status"], main .rounded-full.size-20'));
    return document.querySelector("main .rounded-full.size-20") ? ("booked" as const) : ("taken" as const);
  },
};

export type Plan = { service: string; staff: string; day: string; time: string; firstName: string; lastName: string; email: string; phone: string };

Object.assign(window, { remote });
app.phoneReady(window);
