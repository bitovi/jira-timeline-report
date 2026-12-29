import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';

// The root Vitest setup needs jsdom's `window`; Remote DOM's polyfill wants a bare Node global scope instead.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', include: ['**/*.spike-test.{ts,tsx}'] },
});
