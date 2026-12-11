#!/usr/bin/env node
/**
 * Builds a worker report (spec/045 remote-dom-worker) into one report.html:
 *
 *   node scripts/custom-reports/build-worker-report.mjs [entry.tsx] [out.html]
 *
 * Defaults to the example in spec/045-vibe-coded-reports/examples/worker-report/. The entry must call
 * `startWorkerReport` from src/report-sdk/worker. The code is bundled as one classic script (the worker's
 * CSP allows no other loads) and stored as inert text in `#report-worker`, with the file declaration.
 */
import { build } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const example = resolve(root, 'spec/045-vibe-coded-reports/examples/worker-report');
const entry = resolve(process.argv[2] ?? resolve(example, 'Report.tsx'));
const out = resolve(process.argv[3] ?? resolve(example, 'dist/report.html'));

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
  '<script type="application/json" id="report-manifest">{"bridge":"1","render":"remote-dom-worker"}</script>\n' +
  `<script type="text/plain" id="report-worker">${safe}</script>\n`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
