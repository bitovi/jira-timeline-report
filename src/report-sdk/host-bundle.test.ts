/**
 * Builds the real host-injected runtime bundle and runs it in a bare V8 context: no `localStorage`,
 * `document`, `window`, cookies or app state — only `parent.postMessage` and message events, which
 * is all a report's opaque-origin sandbox frame (spec/045) can rely on. Anything in the pipeline that
 * reaches for browser storage or app routing at import or run time fails here.
 *
 * The test file itself runs under the repo's jsdom setup; the `vm` context below sees none of jsdom's
 * globals.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');

/**
 * Runs the real `vite build` in a child process: esbuild refuses to start under jsdom (its
 * `TextEncoder` invariant), and this exercises exactly what `npm run build:report-sdk` does.
 */
function buildRuntime(): string {
  const outDir = mkdtempSync(join(tmpdir(), 'report-sdk-'));
  try {
    execFileSync(
      resolve(root, 'node_modules/.bin/vite'),
      ['build', '--config', 'vite.report-sdk.config.ts', '--outDir', outDir, '--logLevel', 'error'],
      { cwd: root, stdio: 'pipe' },
    );
    return readFileSync(join(outDir, 'report-sdk-runtime.v1.js'), 'utf8');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

/** A context with only what a sandboxed frame has, plus a fake host on the other end. */
function bareFrame(answer: (request: { id: string; type: string }) => unknown) {
  const listeners = new Set<(event: { source: unknown; data: unknown }) => void>();
  const parent = {
    postMessage(request: { id: string; type: string }) {
      queueMicrotask(() => {
        const data = { id: request.id, ok: true, data: answer(request) };
        for (const listener of listeners) listener({ source: parent, data });
      });
    },
  };
  const sandbox: Record<string, unknown> = {
    parent,
    addEventListener: (type: string, fn: (event: { source: unknown; data: unknown }) => void) =>
      type === 'message' && listeners.add(fn),
    removeEventListener: (_type: string, fn: (event: { source: unknown; data: unknown }) => void) =>
      listeners.delete(fn),
    // Timers exist in a real frame; feature-flag.js schedules a console log at import.
    setTimeout: () => 0,
    queueMicrotask,
    console: { log() {}, warn() {}, error() {}, info() {} },
  };
  return { context: vm.createContext(sandbox), sandbox };
}

describe('report SDK host bundle', () => {
  it('loads and rolls up sample data with no browser storage, DOM or app state', async () => {
    const code = buildRuntime();
    const issues = JSON.parse(readFileSync(resolve(root, 'src/examples/bitovi-training.json'), 'utf8'));
    const reportContext = {
      rollupLevels: [
        { type: 'Initiative', hierarchyLevel: 2, calculation: 'childrenOnly' },
        { type: 'Epic', hierarchyLevel: 1, calculation: 'widestRange' },
        { type: 'Story', hierarchyLevel: 0, calculation: 'parentOnly' },
      ],
      baseUrl: 'https://example.atlassian.net',
      compareTo: '2024-09-01T00:00:00.000Z',
      roundTo: 'week',
    };
    const { context, sandbox } = bareFrame((req) =>
      req.type === 'getContext' ? reportContext : req.type === 'getData' ? { issues } : null,
    );

    vm.runInContext(code, context);

    const sdk = sandbox.ReportSDK as {
      version: string;
      loadRolledUp(name: string): Promise<Array<{ key: string; url: string; rollupStatuses: unknown }>>;
    };
    expect(sdk.version).toBe('1');
    const rolledUp = await sdk.loadRolledUp('work');
    expect(rolledUp).toHaveLength(issues.length);
    expect(rolledUp.every((issue) => issue.rollupStatuses)).toBe(true);
    expect(rolledUp[0].url).toBe(`https://example.atlassian.net/browse/${rolledUp[0].key}`);
  }, 30000);
});
