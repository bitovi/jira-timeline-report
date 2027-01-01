/**
 * Serves the report kit from the dev server: everything an agent needs to make a custom report without a build
 * (packages/report-kit). **Dev only for now**: nothing is added to a production build.
 *
 *   /report-kit/agent.md      the instructions
 *   /report-kit/report.html   the starter file
 *   /report-kit/shell.js      what every report.html loads
 *   /report-kit/preview.js    the preview, with the sample data and the report frame inside
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

import { buildReportFrame, type BuiltReportFrame } from './vite-plugin-report-frame';

const root = dirname(fileURLToPath(import.meta.url));
const kit = (file: string) => resolve(root, 'packages/report-kit', file);
const TYPES = resolve(root, 'packages/report-sdk/template/src/report-sdk.d.ts');

/**
 * The report frame as one document, for a page that has no server to load it from. The same page and policy, except that
 * the policy names the script by hash: a `blob:` document has no 'self'.
 */
export function inlineReportFrame({ html, script, scriptFileName }: BuiltReportFrame): string {
  const safe = script.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const hash = createHash('sha256').update(safe).digest('base64');
  const tag = `<script src="./${scriptFileName}"></script>`;
  if (!html.includes(tag) || !html.includes("script-src 'self'")) throw new Error('report-frame.html has changed.');
  return html
    .replace("script-src 'self'", () => `script-src 'sha256-${hash}'`)
    .replace(tag, () => `<script>${safe}</script>`);
}

async function bundle(entry: string, define: Record<string, string> = {}): Promise<string> {
  const result = await build({
    configFile: false,
    root,
    logLevel: 'warn',
    publicDir: false,
    resolve: { alias: { '@app': resolve(root, 'src') } },
    define: { 'process.env.NODE_ENV': JSON.stringify('production'), ...define },
    build: {
      write: false,
      lib: { entry: kit(entry), formats: ['iife'], name: 'reportKit', fileName: () => 'kit.js' },
    },
  });
  const { output } = [result].flat()[0] as { output: { type: string; code?: string }[] };
  return output.find((item) => item.type === 'chunk')!.code!;
}

export function reportKitPlugin(): Plugin {
  let shell: Promise<string> | undefined;

  const text = (file: string, origin: string) =>
    readFileSync(kit(file), 'utf8')
      .replaceAll('{{ORIGIN}}', origin)
      .replace('{{TYPES}}', () => '```ts\n' + readFileSync(TYPES, 'utf8').trim() + '\n```');

  return {
    name: 'report-kit',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const file = /^\/report-kit\/([\w.]*)$/.exec(req.url?.split('?')[0] ?? '')?.[1];
        if (file === undefined) return next();
        const send = (type: string, body: string) => {
          res.setHeader('Content-Type', `${type}; charset=utf-8`);
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
        };
        // The address the reader used, so the starter points back to this server.
        const origin = `http://${/^[\w.:[\]-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost:5173'}`;
        try {
          if (file === '' || file === 'agent.md') return send('text/markdown', text('agent.md', origin));
          if (file === 'report.html') return send('text/html', text('report.html', origin));
          // Once: every open report asks for it once a second.
          if (file === 'shell.js') return send('text/javascript', await (shell ??= bundle('shell.ts')));
          if (file === 'preview.js') {
            const frame = JSON.stringify(inlineReportFrame(await buildReportFrame()));
            return send('text/javascript', await bundle('preview.ts', { __REPORT_FRAME__: frame }));
          }
          next();
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
