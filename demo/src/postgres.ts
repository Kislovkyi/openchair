/** Downloads Postgres, starts it in this tab and runs the migrations of the app. */
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import files from "virtual:postgres";

const migrations = import.meta.glob<string>("../../drizzle/*.sql", { query: "?raw", import: "default", eager: true });

let report: (share: number) => void = () => {};
export function onProgress(callback: typeof report) {
  report = callback;
}

async function download() {
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  let loaded = 0;
  const [wasm, data, initdb] = await Promise.all(
    files.map(async ({ url, packed }) => {
      const response = await fetch(url);
      if (!response.ok || !response.body) throw new Error(`Could not load ${url}`);
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform(chunk, controller) {
            loaded += chunk.length;
            report(loaded / total);
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(packed ? counted.pipeThrough(new DecompressionStream("gzip")) : counted).arrayBuffer();
    }),
  );
  const [pgliteWasmModule, initdbWasmModule] = await Promise.all([WebAssembly.compile(wasm), WebAssembly.compile(initdb)]);
  return { pgliteWasmModule, initdbWasmModule, fsBundle: new Blob([data]) };
}

async function start() {
  const pg = await PGlite.create({ ...(await download()), extensions: { btree_gist } });
  for (const [, sql] of Object.entries(migrations).sort(([a], [b]) => a.localeCompare(b))) await pg.exec(sql);

  // A server waits for its database and serves other requests meanwhile. This one answers at
  // once, so without a break the first request would be over before the second one starts.
  const query = pg.query.bind(pg);
  pg.query = async (...args) => {
    await nextTurn();
    return query(...args);
  };
  return pg;
}

function nextTurn() {
  return new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

export const postgres = start();
