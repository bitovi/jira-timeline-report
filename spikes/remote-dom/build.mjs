import { build } from 'vite';
import { fileURLToPath } from 'url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// The host inlines the report bundle (`?raw`), so the report is built first.
await build({ configFile: here('./vite.report.config.ts') });
await build({ configFile: here('./vite.host.config.ts') });
