import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';
import { FRAME_PATHS, HOST_PORT } from './config.mjs';
import { serveSpikeFrame } from './frame.mjs';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const framePages = (): Plugin => ({
  name: 'spike-frame-pages',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const variant = Object.entries(FRAME_PATHS).find(([, path]) => req.url === path)?.[0];
      if (variant) return serveSpikeFrame(variant, res);
      next();
    });
  },
});

// Served built (`vite preview`) so React runs in production mode and no dev-server socket muddies the network checks.
export default defineConfig({
  root: here('./host'),
  publicDir: false,
  plugins: [react(), framePages()],
  build: { outDir: here('./dist/host'), emptyOutDir: true },
  // Every interface: the page is `localhost`, the frame page `127.0.0.1`.
  preview: { port: HOST_PORT, strictPort: true, host: true },
});
