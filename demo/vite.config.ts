import path from "node:path";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

/**
 * The live demo: openchair without a server. The page starts Postgres in the browser
 * (PGlite), runs the real migrations and the real booking code against it, and shows two
 * phones and the calendar of the salon in frames.
 *
 * Nothing in ../src is changed or copied. The frames import it like Next.js does, and
 * the few modules that only exist on a server are replaced below.
 */
const root = import.meta.dirname;
const repo = path.dirname(root);
const demo = (file: string) => path.join(root, file);

/**
 * Server actions, the way a framework does them: in a frame, a file that starts with
 * "use server" becomes a list of stubs that call the page around it. The page itself
 * imports the same file with "?server" and gets the real functions.
 */
function serverActions(): Plugin {
  return {
    name: "server-actions",
    enforce: "pre",
    transform(code, id) {
      if (!/^\s*"use server"/.test(code) || id.endsWith("?server")) return;
      const file = path.relative(repo, id);
      const names = [...code.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]);
      return names.map((n) => `export const ${n} = (...args) => window.parent.openchair.action(${JSON.stringify(`${file}#${n}`)}, args);`).join("\n");
    },
  };
}

/**
 * Postgres is 15 MB of WebAssembly and catalogue files. Not every host compresses them, so they
 * are packed here. They are not called .gz because some servers would unpack those on the way.
 */
function packedPostgres(): Plugin {
  const dist = path.join(repo, "node_modules/@electric-sql/pglite/dist");
  const files = ["pglite.wasm", "pglite.data", "initdb.wasm"];
  return {
    name: "packed-postgres",
    resolveId: (id) => (id === "virtual:postgres" ? "\0postgres" : undefined),
    load(id) {
      if (id !== "\0postgres") return;
      if (this.meta.watchMode) return `export default ${JSON.stringify(files.map((f) => ({ url: `/@fs${dist}/${f}`, bytes: readFileSync(`${dist}/${f}`).length, packed: false })))}`;
      const entries = files.map((name) => {
        const source = gzipSync(readFileSync(`${dist}/${name}`), { level: 9 });
        const ref = this.emitFile({ type: "asset", name: `${name}.packed.bin`, source });
        return `{ url: import.meta.ROLLUP_FILE_URL_${ref}, bytes: ${source.length}, packed: true }`;
      });
      return `export default [${entries.join(", ")}]`;
    },
    /** PGlite brings its own copies for the case that it has to download them itself. */
    generateBundle(_options, bundle) {
      for (const name of Object.keys(bundle)) if (/(pglite|initdb)-[^/]+\.(wasm|data)$/.test(name)) delete bundle[name];
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [serverActions(), packedPostgres(), tailwindcss()],
  resolve: {
    alias: [
      { find: "server-only", replacement: demo("shims/empty.ts") },
      { find: "next/link", replacement: demo("shims/link.tsx") },
      { find: "next/image", replacement: demo("shims/image.tsx") },
      { find: /^next\/(headers|server|cache|navigation)$/, replacement: demo("shims/next.ts") },
      { find: "node:crypto", replacement: demo("shims/crypto.ts") },
      { find: "@/server/db/client", replacement: demo("src/database.ts") },
      { find: "@/server/auth/session", replacement: demo("src/session.ts") },
      { find: "./transport", replacement: demo("src/mail.ts") },
      { find: /^@\//, replacement: `${repo}/src/` },
    ],
  },
  define: {
    "process.env.BETTER_AUTH_SECRET": JSON.stringify("this salon only exists in your browser"),
    "process.env.APP_URL": JSON.stringify("https://salon-nordlicht.example"),
    "process.env.MANAGE_TOKEN_SECRET": "undefined",
    "process.env.SALON_NOTIFY_EMAIL": "undefined",
    "process.env.MAIL_FROM": "undefined",
  },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  build: {
    target: "es2023",
    outDir: path.join(repo, "dist-demo"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: { checks: { eval: false }, input: ["index.html", "phone.html", "calendar.html"].map(demo) },
  },
});
