/**
 * Background worker (separate process, same codebase):
 *   every 10 s  – send due emails from the outbox
 *   every 5 min – queue reminders, auto-complete past appointments
 *   hourly      – review requests (with consent), price changes, holidays,
 *                 anonymise clients without a visit for 36 months
 * Run: npm run worker
 */
import { createDb } from "@/server/db/client";
import { autoCompletePast, enqueueReminders } from "@/server/booking/service";
import { processOutbox } from "@/server/email/outbox";
import { anonymizeInactiveClients, applyPriceChanges, enqueueReviewRequests, ensureHolidays, revalidateSite } from "@/server/jobs";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const { db, client } = createDb(url, { max: 3, onnotice: () => {} });

const log = (msg: string) => console.log(`[worker ${new Date().toISOString()}] ${msg}`);

const stopping = new AbortController();

function every(ms: number, name: string, job: () => Promise<string | null>) {
  let running: Promise<void> | null = null;
  const run = async () => {
    try {
      const result = await job();
      if (result) log(`${name}: ${result}`);
    } catch (error) {
      log(`${name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const tick = () => {
    running ??= run().finally(() => (running = null));
  };
  tick();
  const timer = setInterval(tick, ms);
  /** Ends when the job that is running has ended. */
  return async () => {
    clearInterval(timer);
    await running;
  };
}

const jobs = [
  every(10_000, "outbox", async () => {
    const { sent, failed } = await processOutbox(db, 20, stopping.signal);
    return sent || failed ? `sent ${sent}, failed ${failed}` : null;
  }),
  every(5 * 60_000, "reminders", async () => {
    const reminders = await enqueueReminders(db);
    const completed = await autoCompletePast(db);
    return reminders || completed ? `reminders ${reminders}, auto-completed ${completed}` : null;
  }),
  every(60 * 60_000, "daily", async () => {
    const prices = await applyPriceChanges(db);
    const holidays = await ensureHolidays(db);
    const reviews = await enqueueReviewRequests(db);
    const anonymized = await anonymizeInactiveClients(db);
    if (prices) await revalidateSite();
    return prices || holidays || reviews || anonymized
      ? `prices applied ${prices}, holidays added ${holidays}, review requests ${reviews}, clients anonymised ${anonymized}`
      : null;
  }),
];

log("started");
const stop = async () => {
  if (stopping.signal.aborted) return;
  stopping.abort(); // the email that is on its way still gets sent and marked, the others stay in the outbox
  await Promise.all(jobs.map((end) => end()));
  await client.end();
  log("stopped");
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
