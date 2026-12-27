import "./style.css";
import type { Transaction } from "./database";
import type { Mail } from "./mail";
import type { remote } from "./phone";
import { onProgress } from "./postgres";
import type { Server } from "./server";

export type Demo = Server & {
  /** The day the demo is about: the next one on which the salon is open and busy. */
  day: string;
  onMail: (inbox: (mail: Mail) => void) => void;
  phoneReady: (frame: Window) => void;
  calendarReady: (frame: Window) => void;
};

type PhoneWindow = Window & { remote: typeof remote };
type CalendarWindow = Window & { show: (date: string) => Promise<void> };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $("status");
const raceButton = $<HTMLButtonElement>("race");

// ── Start: Postgres, then the server on top of it, then the three screens ──────────

onProgress((share) => {
  status.textContent = share < 1 ? `Loading Postgres, ${Math.round(share * 100)} %` : "Starting Postgres";
  document.body.style.setProperty("--loaded", String(share));
});

const { server, openSalon } = await import("./server").catch((error) => {
  status.textContent = "Postgres does not start in this browser. The README on GitHub shows how to run openchair yourself.";
  throw error;
});
const { pg, watchTransactions } = await import("./database");
const { onMail } = await import("./mail");
status.textContent = "Filling the calendar";
const { day, person, times } = await openSalon();

let phonesReady: (phones: PhoneWindow[]) => void;
let calendarReady: (calendar: CalendarWindow) => void;
const phones = new Promise<PhoneWindow[]>((resolve) => (phonesReady = resolve));
const calendar = new Promise<CalendarWindow>((resolve) => (calendarReady = resolve));
const waiting: PhoneWindow[] = [];

window.openchair = {
  ...server,
  day,
  onMail,
  phoneReady: (frame) => {
    waiting.push(frame as PhoneWindow);
    if (waiting.length === 2) phonesReady(waiting);
  },
  calendarReady: (frame) => calendarReady(frame as CalendarWindow),
};

/** A screen has a fixed size inside and is scaled to the space that is there. */
function mount(id: string, page: string, width: number) {
  const figure = $(id);
  const screen = figure.querySelector<HTMLElement>(".screen")!;
  const frame = document.createElement("iframe");
  frame.src = page;
  frame.title = figure.querySelector("figcaption")!.textContent!;
  screen.append(frame);
  const fit = () => {
    const { clientWidth, clientHeight } = screen;
    const inner = figure.classList.contains("open") ? clientWidth : Math.max(width, clientWidth);
    const scale = clientWidth / inner;
    Object.assign(frame.style, { width: `${inner}px`, height: `${clientHeight / scale}px`, transform: `scale(${scale})` });
  };
  new ResizeObserver(fit).observe(screen);
  return { figure, frame, fit };
}

const screens = [mount("nora", "phone.html", 390), mount("salon", "calendar.html", 900), mount("jonas", "phone.html", 390)];

// On a small display a tap makes one screen large.
const close = $("close");
for (const { figure, fit } of screens) {
  figure.querySelector(".enlarge")!.addEventListener("click", () => {
    figure.classList.add("open");
    document.body.classList.add("covered");
    close.hidden = false;
    fit();
  });
}
close.addEventListener("click", () => {
  document.querySelector(".open")?.classList.remove("open");
  document.body.classList.remove("covered");
  close.hidden = true;
  screens.forEach((s) => s.fit());
});

await Promise.all([phones, calendar]);
const [nora, jonas] = [screens[0], screens[2]].map((s) => s.frame.contentWindow as PhoneWindow);
const salon = await calendar;
document.body.classList.add("ready");
status.textContent = "Or book something yourself, all three screens work.";
raceButton.disabled = false;
document.querySelector<HTMLButtonElement>("#console button")!.disabled = false;

// ── The calendar follows whatever is written ───────────────────────────────────────

const refresh = () => salon.dispatchEvent(new Event("focus"));

let recording: Transaction[] | null = null;
watchTransactions((t) => {
  if (recording && !recording.includes(t)) recording.push(t);
  if (t.state === "committed") refresh();
});

async function showInCalendar(name: string) {
  for (let i = 0; i < 40; i++) {
    const block = [...salon.document.querySelectorAll<HTMLElement>("[data-appt]")].find((e) => e.offsetParent && e.innerText.includes(name));
    if (block) {
      const scroller = block.closest<HTMLElement>(".overflow-auto");
      scroller?.scrollTo({ top: block.offsetTop - scroller.clientHeight / 2 + 60, behavior: "smooth" });
      block.classList.add("fresh");
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

// ── The race ───────────────────────────────────────────────────────────────────────

const people = [
  { firstName: "Nora", lastName: "Winter", phone: "+49 30 23125 081" },
  { firstName: "Jonas", lastName: "Adler", phone: "+49 30 23125 082" },
];
const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const dayLabel = [part({ weekday: "short" }), part({ day: "numeric" }), part({ month: "short" })].join(" ");
let round = 0;

raceButton.addEventListener("click", async () => {
  raceButton.disabled = true;
  const time = times[round % times.length];
  round++;
  status.textContent = `Both want ${person} on ${part({ weekday: "long" })} at ${time}.`;
  await salon.show(day);

  try {
    await Promise.all(
      [nora, jonas].map((phone, i) =>
        phone.remote.fill({ ...people[i], email: `${people[i].firstName.toLowerCase()}.${round}@example.com`, service: "Short cut", staff: person, day: dayLabel, time }),
      ),
    );
    status.textContent = "And now both at once.";
    await new Promise((r) => setTimeout(r, 900));

    recording = [];
    const order = Math.random() < 0.5 ? [nora, jonas] : [jonas, nora];
    order.forEach((phone) => void phone.remote.book());
    const results = await Promise.all([nora, jonas].map((phone) => phone.remote.result()));
    if (!results.includes("taken")) {
      status.textContent = "Both are booked. That is what happens without the rule.";
      $("inside").hidden = true;
      void showInCalendar("Nora ");
      return;
    }
    const winner = people[results.indexOf("booked")].firstName;
    const loser = people[results.indexOf("taken")].firstName;
    status.textContent = `${winner} got it. ${loser} sees the times that are still free.`;
    void showInCalendar(`${winner} `);
    explain(recording, winner, loser);
    void suggest(winner);
  } catch (error) {
    console.error(error);
    status.textContent = "Something was in the way. Try it once more.";
  } finally {
    recording = null;
    raceButton.disabled = false;
    raceButton.textContent = "Once more";
  }
});

// ── What the database did ──────────────────────────────────────────────────────────

function element(tag: string, className = "", text = "") {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.textContent = text;
  return e;
}

/** insert into "clients" (…) values (…) → insert into clients */
function short(sql: string) {
  const words = /^(insert into|update|delete from|select .*? from)\s+"?(\w+)"?/is.exec(sql);
  if (!words) return sql.slice(0, 60);
  return `${words[1].toLowerCase().startsWith("select") ? "select from" : words[1].toLowerCase()} ${words[2]}`;
}

function explain(transactions: Transaction[], winner: string, loser: string) {
  const [won, lost] = ["committed", "rolled back"].map((state) => transactions.find((t) => t.state === state && t.statements.some((s) => s.sql.includes('"appointments"'))));
  if (!won || !lost) return;
  $("inside").hidden = false;
  $("verdict").textContent = `Why ${loser} could not book`;
  const column = (name: string, t: Transaction) => {
    const list = element("ol");
    list.append(element("li", "", "begin"));
    for (const s of t.statements) {
      const line = element("li", s.error ? "failed" : "", short(s.sql));
      if (s.error) line.append(element("strong", "", `ERROR ${s.error.code}: ${s.error.message}`));
      list.append(line);
    }
    list.append(element("li", "end", t.state === "committed" ? "commit" : "rollback"));
    const box = element("div", t.state === "committed" ? "won" : "lost");
    box.append(element("h3", "", name), list);
    return box;
  };
  $("transactions").replaceChildren(column(winner, won), column(loser, lost));
}

// ── The console ────────────────────────────────────────────────────────────────────

const statement = $<HTMLTextAreaElement>("statement");
const answer = $("answer");

type Idea = { label: string; sql: string };

async function suggest(winner: string) {
  const other = await pg.query<{ name: string }>(
    "select first_name as name from clients where first_name not in ('Nora', 'Jonas') and not exists (select from appointments where client_id = clients.id and starts_at::date = $1) order by random() limit 1",
    [day],
  );
  const name = other.rows[0]?.name ?? "Ida";
  const copy = `insert into appointments (reference, client_id, staff_id, starts_at, ends_at, busy_until, source, created_by_type)
select 'CHEAT' || floor(random() * 1000), (select id from clients where first_name = '${name}'),
       staff_id, starts_at, ends_at, busy_until, 'phone', 'system'
from appointments join clients on clients.id = client_id
where first_name = '${winner}' order by appointments.created_at desc limit 1;`;
  ideas([
    { label: `Put ${name} into the same chair`, sql: copy },
    { label: "Remove the rule, then try again", sql: `alter table appointments drop constraint appointments_no_overlap;\n\n${copy}` },
    { label: "Who comes when?", sql: agenda },
  ]);
}

const agenda = `select to_char(starts_at at time zone 'Europe/Berlin', 'Dy HH24:MI') as time, display_name as with, first_name || ' ' || last_name as client, source
from appointments join clients on clients.id = client_id join staff on staff.id = staff_id
where starts_at > now() and status = 'confirmed' order by starts_at limit 12;`;

function ideas(list: Idea[]) {
  $("ideas").replaceChildren(
    ...list.map(({ label: text, sql }) => {
      const button = element("button", "", text) as HTMLButtonElement;
      button.type = "button";
      button.addEventListener("click", () => {
        write(sql);
        void run();
      });
      return button;
    }),
  );
  write(list[0].sql);
}

function write(sql: string) {
  statement.value = sql;
  statement.style.height = "auto";
  statement.style.height = `${statement.scrollHeight + 4}px`;
}

async function run() {
  try {
    const results = await pg.exec(statement.value);
    const { rows, fields, affectedRows } = results.at(-1) ?? { rows: [], fields: [], affectedRows: 0 };
    if (fields.length && rows.length) {
      const table = element("table");
      const head = table.appendChild(element("thead")).appendChild(element("tr"));
      fields.forEach((f) => head.append(element("th", "", f.name)));
      const body = table.appendChild(element("tbody"));
      for (const row of rows.slice(0, 50)) {
        const line = body.appendChild(element("tr"));
        fields.forEach((f) => {
          const value = row[f.name];
          line.append(element("td", "", value === null ? "" : value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value)));
        });
      }
      const scroll = element("div", "scroll");
      scroll.append(table);
      answer.replaceChildren(scroll);
    } else {
      answer.replaceChildren(element("p", "done", affectedRows ? `Done. ${affectedRows} ${affectedRows === 1 ? "row" : "rows"} changed, look at the calendar.` : "Done."));
    }
    refresh();
  } catch (error) {
    const { code, message, detail } = error as { code?: string; message: string; detail?: string };
    const box = element("p", "failed");
    box.append(element("strong", "", `ERROR${code ? ` ${code}` : ""}: ${message}`), element("small", "", detail ?? ""));
    answer.replaceChildren(box);
  }
}

$("console").addEventListener("submit", (event) => {
  event.preventDefault();
  void run();
});
statement.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void run();
});

ideas([
  { label: "Who comes when?", sql: agenda },
  {
    label: "Move everybody to the first person",
    sql: "update appointments set staff_id = (select id from staff order by sort_order limit 1) where starts_at > now();",
  },
]);
