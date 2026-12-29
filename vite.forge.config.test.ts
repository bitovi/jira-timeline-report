/**
 * Custom reports in Forge (spec/045 § 0 row 3): the Forge build must carry the worker report frame beside
 * `index.html`, where the app looks for it. Checked by hand on a deployed app on 18 Dec 2026; these keep it so.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { reportFrameUrl } from './src/react/reports/CustomReport/WorkerReport';

interface ForgeBuildFacts {
  base: string | undefined;
  plugins: string[];
  emitted: { fileName: string; source: string }[];
}

/**
 * Reads the Forge config and what the frame plugin emits, in a child process: anything importing `vite` starts
 * esbuild, which refuses to run under jsdom (its `TextEncoder` invariant; see src/report-sdk/host-bundle.test.ts).
 */
function forgeBuildFacts(): ForgeBuildFacts {
  const script = `
    import config from './vite.forge.config.ts';
    import { reportFramePlugin } from './vite-plugin-report-frame.ts';
    const emitted = [];
    reportFramePlugin()
      .generateBundle.call({ emitFile: (file) => emitted.push(file) })
      .then(() => {
        const plugins = config.plugins.flat(Infinity).filter(Boolean).map((plugin) => plugin.name);
        process.stdout.write(JSON.stringify({ base: config.base, plugins, emitted }));
      });
  `;
  const out = execFileSync(resolve(__dirname, 'node_modules/.bin/tsx'), ['--eval', script], {
    cwd: __dirname,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // A sync call blocks the event loop, so vitest's own timeout can't stop a hung child.
    timeout: 50_000,
  });
  return JSON.parse(out);
}

describe('the Forge build and the custom report frame', () => {
  it('adds the report frame plugin, with relative asset URLs, and emits the frame at the top of the output', () => {
    const { base, plugins, emitted } = forgeBuildFacts();

    expect(base).toBe('./');
    expect(plugins).toContain('report-frame');
    const names = emitted.map((file) => file.fileName);
    expect(names).toContain('report-frame.html');
    const script = names.find((name) => /^report-frame\.[0-9a-f]{12}\.js$/.test(name));
    expect(script).toBeDefined();
    const html = emitted.find((file) => file.fileName === 'report-frame.html')!.source;
    expect(html).toContain(`<script src="./${script}"></script>`);
    expect(html).toContain("connect-src 'none'");
  }, 60_000);

  it("finds the frame beside index.html under Forge's path prefix, not at the CDN root", () => {
    const appPage = 'https://abc.cdn.prod.atlassian-dev.net/app-id/env-id/install-id/main/_ctx_xyz/index.html';

    expect(new URL(reportFrameUrl('./'), appPage).href).toBe(
      'https://abc.cdn.prod.atlassian-dev.net/app-id/env-id/install-id/main/_ctx_xyz/report-frame.html',
    );
    expect(reportFrameUrl('/')).toBe('/report-frame.html');
  });
});
