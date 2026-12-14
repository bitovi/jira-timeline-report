#!/usr/bin/env node
/**
 * Builds a worker report (spec/045 § 0) into one report.html:
 *
 *   node scripts/custom-reports/build-worker-report.mjs <entry.(js|ts|tsx)> <out.html>
 *
 * The entry calls the global `reportSdk.connectReport()`, which the app injects; it doesn't import an SDK. It may
 * bundle a UI framework (React 19, Preact, …), resolved from the entry's own node_modules first (see
 * playwright/sandbox/reports/react19/). The code is bundled as one classic script (the worker's CSP allows no other
 * loads) and stored as inert text in `#report-worker`, after the file declaration. A plain-JS report needs no build:
 * write the two scripts by hand (spec/045-vibe-coded-reports/examples/worker-report/report.html).
 */
import { build } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
if (process.argv.length < 4) {
  console.error('Usage: node scripts/custom-reports/build-worker-report.mjs <entry> <out.html>');
  process.exit(1);
}
const entry = resolve(process.argv[2]);
const out = resolve(process.argv[3]);

const result = await build({
  configFile: false,
  root,
  logLevel: 'warn',
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    write: false,
    minify: true,
    lib: { entry, formats: ['iife'], name: 'WorkerReport', fileName: () => 'report.js' },
  },
});

const code = [result].flat()[0].output.find((chunk) => chunk.type === 'chunk').code;
// Inside <script>, `</script` ends the element and `<!--` changes how the parser reads it. Both can only
// appear in strings, templates, regexes or comments, where the escaped forms mean the same thing.
const safe = code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const html =
  '<!doctype html>\n<meta charset="utf-8">\n' +
  '<script type="application/json" id="report-manifest">{"bridge":"2","render":"worker"}</script>\n' +
  `<script type="text/plain" id="report-worker">${safe}</script>\n`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
