import { defineConfig } from "vite";

// Everything is static. The engine service workers live under /engines/<id>/
// in `public/` and are copied there by scripts/sync-engines.mjs before
// `dev` and `build`, so Vite serves and bundles nothing for them.
export default defineConfig({
  server: { host: "127.0.0.1" },
  build: { target: "es2022" },
});
