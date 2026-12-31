# openchair

Online booking and a shared calendar for small salons. Clients book in four steps without an account, the team runs its day from the same data, and nobody gets booked twice.

<a href="https://kislovkyi.github.io/openchair/"><picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/cover-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/cover-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cover-dark.webp">
  <img src="docs/images/cover-light.webp" alt="Two phones and the calendar of a salon. Both people book the same time, one is confirmed, the other is asked to pick another one." width="100%">
</picture></a>

**[Let two people book the same chair](https://kislovkyi.github.io/openchair/)**, right in your browser. The demo has no server: the page starts Postgres in the tab and runs the same booking code on it. You can also open the database and try to break it.

## Run it yourself

You need Docker.

```bash
git clone https://github.com/Kislovkyi/openchair.git
cd openchair
docker compose up
```

| | |
| --- | --- |
| Booking page | http://localhost:3000 |
| Staff area | http://localhost:3000/admin with `owner@openchair.test` and the password `openchair-demo` |
| Inbox | http://localhost:8025, where every email the app sends ends up |

It starts with an invented salon, four people and two weeks of history. Book something as a client, take the code from the inbox, and watch it show up in the calendar.

## What it does

![The calendar of a day: four columns, one per team member, with appointments in their colours](docs/images/calendar.png)

**For clients**
- Combine services, pick a person or "anyone", see only times that really work
- Confirm the email address once with a code, no password
- Move or cancel through a link in the email, add the appointment to their own calendar
- English and German

**For the team**
- Day view per person or as a list, on the phone as well as at the front desk
- Arrow keys for the days, the people and the appointments, [no mouse needed](demo/demo.spec.ts)
- The day [on one sheet of paper](docs/images/print.png), with room to write
- New appointments in a few taps, by phone, walk-in or message
- Sick today? See who is affected, hand appointments over or cancel them with one message
- Opening hours, breaks, holidays, services, prices from a future date
- Three roles (owner, front desk, team member) and a log of who changed what

<p>
  <img src="docs/images/phone-booking.png" width="240" alt="Booking on a phone: choosing a service">
  &nbsp;
  <img src="docs/images/phone-staff.png" width="240" alt="The team's list of today's appointments on a phone">
</p>

## How it works

Next.js, PostgreSQL, Drizzle and Better Auth. One web process, one worker, one database.

- **Overlapping appointments are rejected by the database.** The code looks for a free slot first. When several people pass that check together, an [exclusion constraint](drizzle/0002_no_double_booking.sql) lets one of them in, and the others see fresh times. A lock per person makes them wait in line instead of for each other. `npm run race` [measures what happens without either of them](docs/architecture.md#a-race-for-one-slot).
- **Emails follow the calendar.** They are written to an outbox in the same transaction as the booking and sent by the worker. If a worker dies in the middle, the next one sends the email again. If the appointment changes before an email has gone out, the email is corrected or withdrawn. There is [a test for each of these](src/server/email/outbox.test.ts).
- **The past stays true.** Appointments keep the name, price and duration from the day they were booked. Schedules have a start date, so next month's hours do not rewrite last month.
- **Personal data has an end.** Clients without a visit for 36 months are anonymised. Export and erasure are one click each, and [a test](src/server/privacy.test.ts) searches every table afterwards for anything that was missed.
- **Links instead of accounts.** The link to manage an appointment is signed, so it works without a login and cannot be guessed.

More in [docs/architecture.md](docs/architecture.md).

## Development

```bash
cp .env.example .env     # set BETTER_AUTH_SECRET and SEED_DEMO_PASSWORD
npm install
npm run db:up            # database and inbox in Docker
npm run db:migrate
npm run db:seed:demo
npm run dev
npm run worker           # in a second terminal, sends the emails
```

`npm test` runs the unit tests and the integration tests against a separate database.

`npm run demo:dev` starts the demo from [`demo/`](demo). It contains no copy of the app, only [a few modules](demo/vite.config.ts) that stand in for the server.

## Before you use it for a real salon

Set your own `BETTER_AUTH_SECRET`, connect an SMTP server, put it behind HTTPS, and add the legal pages your country requires. The public holidays are the nationwide German ones.

## Licence

[MIT](LICENSE)
