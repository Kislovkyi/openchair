/** Stands in for src/server/db/client.ts: the same schema and the same migrations, but Postgres runs in this tab. */
import { drizzle } from "drizzle-orm/pglite";
import type { Database } from "../../src/server/db/client";
import * as schema from "@/server/db/schema";
import { postgres } from "./postgres";

export type { Database };

export type Statement = { sql: string; params: unknown[]; error?: { code: string; message: string; detail?: string } };
export type Transaction = { statements: Statement[]; state: "open" | "committed" | "rolled back"; ms: number };

const watchers = new Set<(t: Transaction) => void>();
/** Calls back when a transaction begins, runs a statement and ends. */
export function watchTransactions(watcher: (t: Transaction) => void) {
  watchers.add(watcher);
}

let open: Transaction | null = null;
const tell = (t: Transaction) => watchers.forEach((w) => w(t));

async function start() {
  const pg = await postgres;
  const inner = drizzle(pg, {
    schema,
    casing: "snake_case",
    logger: {
      logQuery(sql, params) {
        if (!open) return;
        open.statements.push({ sql, params });
        tell(open);
      },
    },
  });

  // Postgres runs one transaction after the other here, so there is never more than one open.
  const transaction = inner.transaction.bind(inner);
  inner.transaction = async (work, config) => {
    let mine: Transaction | undefined;
    const began = performance.now();
    const end = (state: Transaction["state"]) => {
      if (!mine) return;
      Object.assign(mine, { state, ms: performance.now() - began });
      if (open === mine) open = null;
      tell(mine);
    };
    try {
      const result = await transaction((tx) => {
        open = mine = { statements: [], state: "open", ms: 0 };
        tell(mine);
        return work(tx);
      }, config);
      end("committed");
      return result;
    } catch (error) {
      const e = ((error as Error).cause ?? error) as Statement["error"];
      const last = mine?.statements.at(-1);
      if (last && e?.code) last.error = { code: e.code, message: e.message, detail: e.detail };
      end("rolled back");
      throw error;
    }
  };

  // postgres.js returns rows, PGlite wraps them
  const execute = inner.execute.bind(inner);
  Object.assign(inner, { execute: async (query: Parameters<typeof execute>[0]) => (await execute(query)).rows });

  return { pg, db: inner as unknown as Database };
}

export const { pg, db } = await start();
