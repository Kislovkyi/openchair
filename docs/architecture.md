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
