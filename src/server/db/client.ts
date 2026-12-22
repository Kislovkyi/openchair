import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export function createDb(url: string, options: postgres.Options<Record<string, never>> = {}) {
  const client = postgres(url, { max: 10, ...options });
  const db = drizzle(client, { schema, casing: "snake_case" });
  return { db, client };
}

export type Database = ReturnType<typeof createDb>["db"];

// Reuse one pool across hot reloads in development.
const globalForDb = globalThis as unknown as { __openchairDb?: ReturnType<typeof createDb> };

function getDefault() {
  if (!globalForDb.__openchairDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForDb.__openchairDb = createDb(url);
  }
  return globalForDb.__openchairDb;
}

/** Lazily initialised application database (so importing this module never connects). */
export const db = new Proxy({} as Database, {
  get(_target, prop, receiver) {
    return Reflect.get(getDefault().db, prop, receiver);
  },
});
