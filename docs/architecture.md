# Architecture

```mermaid
flowchart LR
  client([Client]) --> web
  team([Team]) --> web
  web[Web app<br/>Next.js] --> db[(PostgreSQL)]
  worker[Worker] --> db
  worker --> smtp[SMTP server]
```

The web app and the worker are the same code base in two processes. They only talk through the database.

## Finding a free time

[`availability.ts`](../src/server/booking/availability.ts) is a pure function: opening hours, schedules, absences, existing appointments and the booking rules go in, free slots come out. It knows nothing about the database, which is why most of its rules are covered by fast unit tests, including the night the clocks change.

[`load.ts`](../src/server/booking/load.ts) collects the input from the database. [`service.ts`](../src/server/booking/service.ts) holds the use cases: book, move, cancel, change status. The booking page, the staff area and the demo data all go through it, so there is one set of rules.

## Decisions worth knowing

**A person in the calendar is not a login.** `staff` is who gets booked, `users` is who signs in. An owner can be both, a front desk account does not cut hair, and a temp may not need a login.

**`ends_at` is not `busy_until`.** The client is free at `ends_at`. The chair is free at `busy_until`, after cleaning up.

**Times.** Everything is stored in UTC and calculated in the salon's time zone. Dates without a time are plain `YYYY-MM-DD` strings, never timestamps at midnight.

**Translations are data.** Names are stored as `{ "en": "...", "de": "..." }`. A new language needs no migration, and missing texts fall back to English.

**Photos are files.** Uploaded portraits live in `UPLOAD_DIR` under content-hashed names. Put that directory on a volume and into your backup.

## A race for one slot

Many people book the same time at the same moment. `npm run race` plays that against a real Postgres, every person with a connection of their own. With 10 people and 200 rounds on a small machine:

| | get the slot | median | slowest round |
| --- | ---: | ---: | ---: |
| check, then insert | **3 to 10** | 4 ms | 19 ms |
| the same, serializable | 1 | 4 ms | 15 ms |
| exclusion constraint | 1 | 4 ms | **9010 ms** |
| lock and constraint | 1 | 7 ms | 20 ms |

The first row is what an ordinary `if (free) insert` does: it looks correct and is not.

The third row was a surprise. The constraint is always right, but two inserts can each find the row of the other one and wait for it. Postgres calls that a deadlock, looks for it after one second (`deadlock_timeout`) and ends one of them with `40P01`. With ten people that happens up to nine times in a row. In most rounds nothing of it can be seen, so the median says that everything is fine.

openchair does what the last row does. Everybody who books with the same person takes a [transaction lock](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS) first, `lockCalendar()` in [`service.ts`](../src/server/booking/service.ts). It costs a few milliseconds. The constraint stays, because it also covers code that forgets the lock.

Serializable transactions would work too. They would also reject bookings that have nothing to do with each other, so the whole service would have to be able to try again.

## The demo without a server

[The demo](https://kislovkyi.github.io/openchair/) is a static page. It starts [PGlite](https://pglite.dev), which is Postgres compiled to WebAssembly, applies the migrations from `drizzle/` and fills the salon with the normal seed.

The two phones and the calendar are frames, and the page around them is their server:

- **Server actions.** In a frame, every file that starts with `"use server"` is replaced by stubs that call the page around it. That is what Next.js does too, only with a network in between. See `serverActions()` in [`vite.config.ts`](../demo/vite.config.ts).
- **Routes.** `fetch("/api/…")` in a frame ends up in the same `GET` functions as on a real server.
- **Everything that needs a machine.** The database connection, the login, the mail server and `node:crypto` have a stand-in in `demo/`. The booking rules do not.

PGlite has one connection, so two transactions never overlap there. The two requests still do: both read the calendar before either of them writes, and the second insert fails on the constraint. How it goes with real parallel connections is covered by [`service.test.ts`](../src/server/booking/service.test.ts).
