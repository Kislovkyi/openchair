/**
 * Many people book the same time at the same moment. How many of them get it?
 *
 * Everybody has a connection of their own and starts at the same time. The table is a small copy
 * of `appointments`, once without and once with the constraint from the migration.
 *
 *   npm run race                  10 people, 200 rounds
 *   npm run race -- 2 300         2 people, 300 rounds
 */
import { readFileSync } from "node:fs";
import postgres, { type ReservedSql, type TransactionSql } from "postgres";

const [people = 10, rounds = 200] = process.argv.slice(2).map(Number);
const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://openchair:openchair@localhost:5432/openchair";
const sql = postgres(url, { max: people + 1, onnotice: () => {}, connection: { search_path: "race,public" } });

const constraint = readFileSync(new URL("../drizzle/0002_no_double_booking.sql", import.meta.url), "utf8");
const slot = { staff: 1, from: "2027-03-05T09:00:00Z", to: "2027-03-05T09:45:00Z" };

const taken = async (tx: TransactionSql) =>
  (
    await tx`select 1 from appointments
      where staff_id = ${slot.staff} and status not in ('cancelled', 'no_show')
        and tstzrange(starts_at, busy_until, '[)') && tstzrange(${slot.from}, ${slot.to}, '[)')`
  ).length > 0;

const insert = (tx: TransactionSql) =>
  tx`insert into appointments (staff_id, starts_at, busy_until) values (${slot.staff}, ${slot.from}, ${slot.to})`;

class Taken extends Error {}

async function checkThenInsert(tx: TransactionSql) {
  if (await taken(tx)) throw new Taken();
  await insert(tx);
}

async function lock(tx: TransactionSql) {
  await tx`select pg_advisory_xact_lock(${slot.staff})`;
}

type Way = { name: string; constraint?: boolean; isolation?: string; book: (tx: TransactionSql) => Promise<unknown> };
const ways: Way[] = [
  { name: "check, then insert", book: checkThenInsert },
  { name: "the same, serializable", isolation: "isolation level serializable", book: checkThenInsert },
  { name: "exclusion constraint", constraint: true, book: insert },
  { name: "lock and constraint", constraint: true, book: (tx) => lock(tx).then(() => insert(tx)) }, // what openchair does
];

/** Taken, not serializable, deadlock: the ways in which Postgres says no. */
const NO = new Set(["23P01", "40001", "40P01"]);
const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1];
const colour = (code: number, text: string) => (process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text);
const row = (name: string, ...cells: string[]) => name.padEnd(24) + cells.join("");
const cell = (text: string, width: number, bad = false) => (bad ? colour(31, text.padStart(width)) : text.padStart(width));

console.log(`${people} people book the same time at the same moment. ${rounds} rounds.\n`);
console.log(colour(2, row("", cell("get it", 11), cell("median", 9), cell("slowest", 10))));

let failed = false;
for (const way of ways) {
  await sql.unsafe(`
    drop schema if exists race cascade;
    create schema race;
    create extension if not exists btree_gist;
    create table race.appointments (
      id int generated always as identity primary key,
      staff_id int not null,
      status text not null default 'confirmed',
      starts_at timestamptz not null,
      busy_until timestamptz not null
    );
    create index on race.appointments (staff_id, starts_at);`);
  if (way.constraint) await sql.unsafe(constraint);

  const connections: ReservedSql[] = await Promise.all(Array.from({ length: people }, () => sql.reserve()));
  const booked: number[] = [];
  const times: number[] = [];
  for (let round = 0; round < rounds; round++) {
    await sql`truncate race.appointments`;
    const start = performance.now();
    const results = await Promise.allSettled(connections.map((c) => transaction(c, way.isolation, way.book)));
    times.push(performance.now() - start);
    for (const r of results) {
      if (r.status === "rejected" && !(r.reason instanceof Taken) && !NO.has(r.reason.code)) throw r.reason;
    }
    booked.push(results.filter((r) => r.status === "fulfilled").length);
  }
  for (const c of connections) c.release();

  const [least, most] = [Math.min(...booked), Math.max(...booked)];
  if (way.constraint && most !== 1) failed = true;
  const [typical, slowest] = [median(times), Math.max(...times)];
  const line = row(
    way.name,
    cell(least === most ? `${most}` : `${least} to ${most}`, 11, most > 1),
    cell(`${typical.toFixed(0)} ms`, 9),
    cell(`${slowest.toFixed(0)} ms`, 10, slowest > 500),
  );
  console.log(way === ways.at(-1) ? colour(1, line) : line);
}
await sql.unsafe("drop schema race cascade");
await sql.end();
process.exit(failed ? 1 : 0);

/** A connection that has been reserved has no `begin` of its own. */
async function transaction(c: ReservedSql, isolation = "", work: (tx: TransactionSql) => Promise<unknown>) {
  await c.unsafe(`begin ${isolation}`);
  try {
    await work(c as unknown as TransactionSql);
    await c.unsafe("commit");
  } catch (error) {
    await c.unsafe("rollback");
    throw error;
  }
}
