import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The custom-report SDK runtime (spec/045): one self-contained IIFE the host injects into a report's
 * sandbox frame when its manifest says `sdk.provide: "host"`. Sets `globalThis.ReportSDK`.
 *
 * Its own output directory so it never mixes with the web or Forge builds. The file name carries the
 * SDK major version (`SDK_VERSION` in src/report-sdk/types.ts); a breaking change ships a new file
 * alongside the old one so already-published reports keep working.
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: resolve(__dirname, 'dist-report-sdk'),
    emptyOutDir: true,
    target: 'es2022',
    lib: {
      entry: resolve(__dirname, 'src/report-sdk/host-entry.ts'),
      formats: ['iife'],
      name: 'ReportSDKRuntime',
      fileName: () => 'report-sdk-runtime.v1.js',
    },
  },
});
