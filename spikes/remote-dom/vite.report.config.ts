import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// One classic script with everything inlined: the host sends it in the `mount` message and the frame page starts it
// as a blob: worker, whose CSP allows no other loads.
export default defineConfig({
  root: here('.'),
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: here('./dist'),
    emptyOutDir: false,
    lib: {
      entry: here('./report/worker.tsx'),
      formats: ['iife'],
      name: 'SpikeReport',
      fileName: () => 'report-worker.js',
    },
  },
});
