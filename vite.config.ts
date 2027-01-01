/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { reportFramePlugin } from './vite-plugin-report-frame';
import { reportKitPlugin } from './vite-plugin-report-kit';

const __dirname = dirname(fileURLToPath(import.meta.url));

// `dist/production.css` is written by a separate `tailwindcss --watch` process (see `npm
// run dev:css`), not by Vite's own build — but Vite's dev server intercepts *every* `.css`
// request (including the plain `<link>` in index.html) through its CSS-transform/HMR
// pipeline and caches the result in its module graph. Because `dist/` is also Vite's
// `build.outDir`, that cache never gets invalidated when the Tailwind watcher rewrites the
// file, so the dev server can end up serving an arbitrarily stale copy until restarted.
// This plugin serves the file straight from disk on every request, ahead of Vite's own
// middlewares, so it's always current.
//
// IMPORTANT: Storybook's Vite builder (`@storybook/builder-vite`) auto-merges this root
// `vite.config.ts` into its own dev server config, so this plugin runs there too. Storybook's
// `.storybook/preview.tsx` imports this same file as a JS module (`import
// '../dist/production.css'`), which the browser fetches with `Sec-Fetch-Dest: script` and
// expects a JS module response — force-serving raw `text/css` for that request breaks it with
// a MIME-type error (blank Storybook). Only intercept the `<link rel="stylesheet">` fetch (
// `Sec-Fetch-Dest: style`) that this plugin actually exists for; let Vite's own CSS-to-JS
// transform handle module-script imports normally.
const serveFreshProductionCss = (): Plugin => ({
  name: 'serve-fresh-production-css',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      // Match the exact path (ignoring any query string) so this doesn't also intercept
      // requests like `/dist/production.css.map`.
      const pathname = req.url?.split('?')[0];
      if (pathname !== '/dist/production.css' || req.headers['sec-fetch-dest'] === 'script') {
        next();
        return;
      }

      let css: Buffer;
      try {
        css = readFileSync(resolve(__dirname, 'dist/production.css'));
      } catch {
        // Tailwind's watcher may not have written the file yet (e.g. on first startup).
        next();
        return;
      }

      res.setHeader('Content-Type', 'text/css');
      res.setHeader('Cache-Control', 'no-store');
      res.end(css);
    });
  },
});

export default defineConfig({
  // `reportFramePlugin` adds the worker custom report frame (`report-frame.html`, spec/045) to the build and serves it.
  // `reportKitPlugin` serves what agents use to write one without a build (packages/report-kit), in dev only.
  plugins: [react(), serveFreshProductionCss(), reportFramePlugin(), reportKitPlugin()],
  // Some transitive editor deps reference `process.env.CI` at module scope — notably
  // `@atlaskit/media-state` (pulled in via `@atlaskit/jql-editor` → `@atlaskit/emoji`). Vite
  // only substitutes `process.env.NODE_ENV`, so the bare `process` throws "process is not
  // defined" in the browser. `define` covers the production build; the dev server pre-bundles
  // deps with esbuild (where `define` doesn't reach), so the dep optimizer needs its own define.
  // esbuild replaces the optimizer `define` wholesale, so `NODE_ENV` must be repeated here or
  // every dep that reads it would break.
  define: {
    'process.env.CI': 'false',
  },
  optimizeDeps: {
    esbuildOptions: {
      define: {
        'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'development'),
        'process.env.CI': 'false',
      },
    },
  },
  server: {
    // Bind to all interfaces so the dev server is reachable from outside a
    // Docker container (not just localhost inside the container).
    host: '0.0.0.0',
    port: 5173,
    watch: {
      // Poll for file changes so HMR works with volume-mounted source on
      // macOS/Windows Docker, where native filesystem events aren't delivered.
      usePolling: true,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, '/index.html'),
        oauth: resolve(__dirname, '/oauth-callback.html'),
        connect: resolve(__dirname, '/connect.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globalSetup: './vitest-global.ts',
    setupFiles: './vitest.setup.ts',
    globals: true,
    // Tests pinned to a time zone (`*.tz.test.ts`) set `process.env.TZ` themselves, which only takes
    // effect in a child process, not a worker thread.
    poolMatchGlobs: [['**/*.tz.test.ts', 'forks']],
  },
});
