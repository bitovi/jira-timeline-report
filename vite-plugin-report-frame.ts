/**
 * Builds the worker report frame (spec/045 § 0 rows 3 and 12) into any Vite build that adds this plugin, and serves
 * it from the dev and preview servers:
 *
 *   report-frame.html            static; its <meta> CSP and a <script src> naming the bundle below
 *   report-frame.<hash>.js       one classic script (IIFE): the frame's code with the worker SDK inlined as text
 *
 * A classic script because module scripts and `import()` are fetched with CORS, and the sandboxed frame's opaque
 * origin makes even our own files cross-origin. The file name carries a content hash, so hosts can cache it forever.
 * The SDK is a second IIFE, inlined as a string so the frame can prepend it to each report: both ends of the
 * frame ⇄ worker channel always come from the same build.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));
const SDK_ENTRY = resolve(root, 'src/report-sdk/worker/index.ts');
const FRAME_ENTRY = resolve(root, 'src/report-sdk/frame/main.ts');
const TEMPLATE = resolve(root, 'src/report-sdk/frame/report-frame.html');
const VIRTUAL_SDK = 'virtual:report-worker-sdk';

export const REPORT_FRAME_HTML = 'report-frame.html';

export interface BuiltReportFrame {
  html: string;
  script: string;
  scriptFileName: string;
  sdkBytes: number;
}

async function bundle(entry: string, plugins: Plugin[] = []): Promise<string> {
  const result = await build({
    configFile: false,
    root,
    logLevel: 'warn',
    publicDir: false,
    plugins,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      write: false,
      minify: true,
      target: 'es2020',
      lib: { entry, formats: ['iife'], name: 'reportFrameBundle', fileName: () => 'bundle.js' },
    },
  });
  const output = [result].flat()[0] as { output: { type: string; code?: string }[] };
  const chunk = output.output.find((item) => item.type === 'chunk');
  if (!chunk?.code) throw new Error(`No bundle for ${entry}`);
  return chunk.code;
}

export async function buildReportFrame(): Promise<BuiltReportFrame> {
  const sdk = await bundle(SDK_ENTRY);
  const script = await bundle(FRAME_ENTRY, [
    {
      name: 'report-worker-sdk',
      resolveId: (id) => (id === VIRTUAL_SDK ? `\0${VIRTUAL_SDK}` : undefined),
      load: (id) => (id === `\0${VIRTUAL_SDK}` ? `export default ${JSON.stringify(sdk)};` : undefined),
    },
  ]);
  const hash = createHash('sha256').update(script).digest('hex').slice(0, 12);
  const scriptFileName = `report-frame.${hash}.js`;
  const html = readFileSync(TEMPLATE, 'utf8').replace('%REPORT_FRAME_SCRIPT%', `./${scriptFileName}`);
  return { html, script, scriptFileName, sdkBytes: Buffer.byteLength(sdk) };
}

export function reportFramePlugin(): Plugin {
  let built: Promise<BuiltReportFrame> | undefined;

  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0] ?? '';
      const isPage = path === `/${REPORT_FRAME_HTML}`;
      const isScript = /^\/report-frame\.[0-9a-f]{12}\.js$/.test(path);
      if (!isPage && !isScript) return next();
      try {
        // Rebuilt on each page load, so edits show up on reload; the script request reuses that build.
        if (isPage || !built) built = buildReportFrame();
        const frame = await built;
        if (isScript && path !== `/${frame.scriptFileName}`) return next();
        res.setHeader('Content-Type', isPage ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(isPage ? frame.html : frame.script);
      } catch (error) {
        next(error);
      }
    });
  };

  return {
    name: 'report-frame',
    configureServer: serve,
    async generateBundle() {
      const frame = await buildReportFrame();
      this.emitFile({ type: 'asset', fileName: REPORT_FRAME_HTML, source: frame.html });
      this.emitFile({ type: 'asset', fileName: frame.scriptFileName, source: frame.script });
    },
  };
}
