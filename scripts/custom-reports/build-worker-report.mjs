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
 *
 * The author harness (packages/report-sdk) builds through `bundleWorkerReport` and `toReportHtml` below, so both
 * write the same file.
 */
import { build } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Bundles `entry` as one minified classic script. Also returns each bundled module's own code before minifying,
 * keyed by its file path, so a checker can tell the author's code from libraries.
 *
 * @param {string} entry
 * @returns {Promise<{ code: string, modules: { id: string, code: string }[] }>}
 */
export async function bundleWorkerReport(entry) {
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
      lib: { entry: resolve(entry), formats: ['iife'], name: 'WorkerReport', fileName: () => 'report.js' },
    },
  });
  const chunk = [result].flat()[0].output.find((item) => item.type === 'chunk');
  const modules = Object.entries(chunk.modules ?? {}).map(([id, rendered]) => ({ id, code: rendered.code ?? '' }));
  return { code: chunk.code, modules };
}

/**
 * The single-file report: the bridge-2 declaration, then the code as inert text.
 *
 * @param {string} code
 */
export function toReportHtml(code) {
  // Inside <script>, `</script` ends the element and `<!--` changes how the parser reads it. Both can only
  // appear in strings, templates, regexes or comments, where the escaped forms mean the same thing.
  const safe = code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  return (
    '<!doctype html>\n<meta charset="utf-8">\n' +
    '<script type="application/json" id="report-manifest">{"bridge":"2","render":"worker"}</script>\n' +
    `<script type="text/plain" id="report-worker">${safe}</script>\n`
  );
}

const runDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly) {
  if (process.argv.length < 4) {
    console.error('Usage: node scripts/custom-reports/build-worker-report.mjs <entry> <out.html>');
    process.exit(1);
  }
  const out = resolve(process.argv[3]);
  const html = toReportHtml((await bundleWorkerReport(process.argv[2])).code);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
}
