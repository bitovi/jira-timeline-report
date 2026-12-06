import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';

// Builds and serves the sandbox harness, which imports the real host code from src/report-sdk/host.
// Served as a production build (`vite preview`): the dev server's client opens a WebSocket of its
// own, and every request a test sees should come from the harness or a report.
export default defineConfig({
  root: fileURLToPath(new URL('./harness', import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL('../test-results/sandbox-harness', import.meta.url)),
    emptyOutDir: true,
  },
  preview: { port: 4473, strictPort: true },
});
