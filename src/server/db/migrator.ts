import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

export async function runMigrations(url: string) {
  const { db, client } = createDb(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await client.end();
  }
}

/** Drops everything. Refuses to touch anything but a local database. */
export async function resetDatabase(url: string) {
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "db"].includes(host) || process.env.NODE_ENV === "production") {
    throw new Error(`Refusing to reset non-local database (${host})`);
  }
  const { client } = createDb(url, { max: 1, onnotice: () => {} });
  try {
    await client.unsafe(`
      DROP SCHEMA IF EXISTS public CASCADE;
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      CREATE SCHEMA public;
    `);
  } finally {
    await client.end();
  }
}
