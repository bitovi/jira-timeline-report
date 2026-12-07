import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'url';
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

// Builds and serves the sandbox harness, which imports the real host code from src/report-sdk/host.
// Served as a production build (`vite preview`): the dev server's client opens a WebSocket of its
// own, and every request a test sees should come from the harness or a report.
export default defineConfig({
  root: fileURLToPath(new URL('./harness', import.meta.url)),
  plugins: [reportFramePage()],
  build: {
    outDir: fileURLToPath(new URL('../test-results/sandbox-harness', import.meta.url)),
    emptyOutDir: true,
  },
  // Every interface: the harness is `localhost`, the frame page `127.0.0.1` (another site, as the
  // auth server is in production).
  preview: { port: 4473, strictPort: true, host: true },
});
