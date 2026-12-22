import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: { formats: ["image/avif", "image/webp"], qualities: [80] },
  /**
   * Locale routing. English has no URL prefix, German lives under /de. Pages are
   * implemented in app/[lang]/…, so paths without a prefix are rewritten to /en/….
   * Config rewrites are always internal, so they keep working behind a proxy that
   * terminates TLS, whatever Host or X-Forwarded-Proto say.
   */
  async rewrites() {
    return [
      { source: "/", destination: "/en" },
      { source: "/:path((?!en(?:/|$)|de(?:/|$)|admin(?:/|$)|api(?:/|$)|_next/).+)", destination: "/en/:path" },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
