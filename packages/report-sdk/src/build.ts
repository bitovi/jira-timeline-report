/**
 * `build`: the report's entry → one `report.html`, the same file `scripts/custom-reports/build-worker-report.mjs`
 * writes (they share `bundleWorkerReport` and `toReportHtml`). Then the static check.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
// @ts-expect-error -- jsdom ships no types and @types/jsdom isn't installed
import { JSDOM } from 'jsdom';
import { transformWithEsbuild } from 'vite';

// Plain ESM with JSDoc types, shared with the sandbox tests' build.
import { bundleWorkerReport, toReportHtml } from '../../../scripts/custom-reports/build-worker-report.mjs';
import { checkReport, type CheckResult } from './check';
import type { Project } from './project';

/** The app's declaration parser needs a DOMParser; Node has none. */
const ensureDomParser = () => {
  if (!(globalThis as { DOMParser?: unknown }).DOMParser) {
    (globalThis as { DOMParser?: unknown }).DOMParser = new JSDOM('').window.DOMParser;
  }
};

export interface BuiltReport {
  html: string;
  code: string;
  /** The path of each file in the bundle, for `collectSource`. */
  modules: string[];
  check: CheckResult;
}

export async function buildReport(project: Project): Promise<BuiltReport> {
  ensureDomParser();
  const { code, modules } = (await bundleWorkerReport(project.entry)) as {
    code: string;
    modules: { id: string; code: string }[];
  };
  const html = toReportHtml(code) as string;
  const check = await checkReport({ html, modules: await withAuthorSources(modules), projectDir: project.dir });
  return { html, code, modules: modules.map(({ id }) => id), check };
}

/**
 * The author's own files (not libraries or bundler helpers), checked as their whole source rather than what the bundle
 * kept of them, with a source map so findings carry the author's own line numbers.
 */
async function withAuthorSources(modules: { id: string; code: string }[]) {
  return Promise.all(
    modules.map(async (module) => {
      if (module.id.startsWith('\0') || module.id.includes('/node_modules/') || !existsSync(module.id)) return module;
      const source = readFileSync(module.id, 'utf8');
      const result = await transformWithEsbuild(source, module.id, {
        jsx: 'automatic',
        sourcemap: true,
        target: 'esnext',
      });
      return { id: module.id, code: result.code, map: result.map as never };
    }),
  );
}

export const outputPath = (project: Project) => resolve(project.dir, 'dist/report.html');

export function writeReport(project: Project, html: string) {
  const out = outputPath(project);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  return out;
}
