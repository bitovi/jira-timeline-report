import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { reportFramePlugin } from '../../vite-plugin-report-frame';
// @ts-expect-error -- plain JS module shared with the Express auth server
import { REPORT_FRAME_HEADERS, REPORT_FRAME_HTML, serveReportFrame } from '../../server/report-frame.js';

// Serves the report frame page with the production handler, plus a copy without
// `Connection-Allowlist` for the control test that proves the app refuses such a page.
const reportFramePage = (): Plugin => ({
  name: 'report-frame-page',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/report-frame') return serveReportFrame(req, res);
      if (req.url === '/report-frame-unprotected') {
        const { 'Connection-Allowlist': _, ...headers } = REPORT_FRAME_HEADERS;
        res.writeHead(200, headers);
        return res.end(REPORT_FRAME_HTML);
      }
      next();
    });
  },
});

const OUT_DIR = fileURLToPath(new URL('../test-results/sandbox-harness', import.meta.url));

/**
 * Worker reports (spec/045 § 0): the harness loads the static report frame under `/t/<token>/`, one token per test,
 * and points hostile reports at `/t/<token>/exfil/…` on this server. Every request under a token is recorded, so a
 * test can count exactly the hits it caused (including WebSocket upgrades) even with tests running in parallel.
 *
 * - `GET /__hits/<token>` lists them.
 * - `/t/<token>/report-frame-no-csp.html` is the frame page without its CSP: the control run that must see hits.
 * - The hashed frame script is sent cacheable forever, as a static host should, to measure caching across opens.
 */
const workerFrameRoutes = (): Plugin => ({
  name: 'worker-frame-routes',
  configurePreviewServer(server) {
    const hits = new Map<string, string[]>();
    const record = (token: string, entry: string) => hits.set(token, [...(hits.get(token) ?? []), entry]);

    server.httpServer.on('upgrade', (req, socket) => {
      const match = /^\/t\/([\w-]+)\/(.*)$/.exec(req.url ?? '');
      if (match) record(match[1], `WS ${match[2]}`);
      socket.destroy();
    });

    server.middlewares.use((req, res, next) => {
      const url = req.url ?? '';
      const list = /^\/__hits\/([\w-]+)$/.exec(url);
      if (list) {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify(hits.get(list[1]) ?? []));
      }
      const match = /^\/t\/([\w-]+)\/([^?]*)(\?.*)?$/.exec(url);
      if (!match) return next();
      const [, token, path] = match;
      record(token, `${req.method} ${req.headers.host} ${path}`);

      if (path.startsWith('exfil')) {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.end('');
      }
      if (path === 'report-frame-no-csp.html') {
        const html = readFileSync(`${OUT_DIR}/report-frame.html`, 'utf8').replace(
          /<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/?>/,
          '',
        );
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(html);
      }
      if (/^report-frame\.[0-9a-f]+\.js$/.test(path)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      req.url = `/${path}`;
      next();
    });
  },
});

// Builds and serves the sandbox harness, which imports the real host code from src/report-sdk/host.
// Served as a production build (`vite preview`): the dev server's client opens a WebSocket of its
// own, and every request a test sees should come from the harness or a report.
export default defineConfig({
  root: fileURLToPath(new URL('./harness', import.meta.url)),
  plugins: [reportFramePage(), workerFrameRoutes(), reportFramePlugin()],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
  },
  // Every interface: the harness is `localhost`, the frame page `127.0.0.1` (another site, as the
  // auth server is in production).
  preview: { port: 4473, strictPort: true, host: true },
});
