/**
 * `dev`: a local page that runs the report the way the app does (author-harness.md).
 *
 * - The real `report-frame.html` and its script, from `vite-plugin-report-frame.ts`: same sandbox, CSP, renderer, SDK.
 * - The page mounts it with the app's own `mountWorkerFrame`. The context and rolled-up data come from the app's own code
 *   too, with the site's saved team settings and theme (`settings.ts`).
 * - `/__report` builds the report and runs the check on every request; a save under the report's folder reloads the
 *   page. `/__issues` loads issues in Node, with the token, so the token never reaches the browser.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer, type Plugin } from 'vite';

import type { WorkerReportContext, WorkerReportData } from '../../../src/report-sdk/types';
import { reportFramePlugin } from '../../../vite-plugin-report-frame';
import { buildReport } from './build';
import { connectJira, loadIssues, type JiraConnection } from './jira';
import { CONFIG_FILE, hasToken, loadProject, type Project } from './project';
import { SAMPLE_BASE_URL, sampleIssues } from './sample-data';
import { buildReportInput, loadSettings, sampleSettings } from './settings';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const PAGE = fileURLToPath(new URL('../dev-page', import.meta.url));
/** The only folders the dev page loads from. */
const ALLOWED = [PAGE, `${REPO}src`, `${REPO}node_modules`];

export interface IssuesPayload {
  source: 'live' | 'sample';
  issues: unknown[];
  context: WorkerReportContext;
  data: WorkerReportData;
  /** Why the settings may differ from the app's. */
  note?: string;
  baseUrl: string;
  jql: string;
  site?: string;
  fields?: string[];
  loadedAt: string;
  error?: string;
}

const json = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

const samplePayload = () => {
  const issues = sampleIssues();
  return { issues, baseUrl: SAMPLE_BASE_URL, ...buildReportInput(issues, SAMPLE_BASE_URL, sampleSettings()) };
};

function harness(project: Project): Plugin {
  let connection: Promise<JiraConnection> | undefined;
  let issues: Promise<IssuesPayload> | undefined;

  const loadData = async (): Promise<IssuesPayload> => {
    const { config, env } = project;
    const loadedAt = new Date().toISOString();
    if (!hasToken(env)) {
      return { source: 'sample', ...samplePayload(), jql: config.jql, loadedAt };
    }
    try {
      connection ??= connectJira(env);
      const conn = await connection;
      const settings = await loadSettings(conn.jira);
      const loaded = await loadIssues(conn, config, settings.teamData);
      const input = buildReportInput(loaded.issues, loaded.baseUrl, settings);
      return {
        source: 'live',
        ...loaded,
        ...input,
        note: settings.note,
        jql: config.jql,
        site: conn.siteUrl,
        loadedAt,
      };
    } catch (error) {
      connection = undefined;
      return {
        source: 'sample',
        ...samplePayload(),
        jql: config.jql,
        loadedAt,
        error: `Live data failed, showing sample data: ${(error as Error).message}`,
      };
    }
  };

  return {
    name: 'report-sdk-dev',
    configureServer(server) {
      // Only this machine may talk to the dev server. Vite 5.4.2 has no `allowedHosts`, so a page using DNS rebinding
      // could otherwise read `/__issues` and the served files; the Host header gives it away.
      server.middlewares.use((req, res, next) => {
        const host = (req.headers.host ?? '').replace(/:\d+$/, '');
        if (host !== 'localhost' && host !== '127.0.0.1') {
          res.statusCode = 403;
          return res.end('report-sdk dev only answers on localhost');
        }
        // Vite 5.4.2 serves files outside `fs.allow` for `?raw`/`?import` tricks (CVE-2025-24010, CVE-2025-30208).
        // The page needs neither, and no file outside the allowed folders.
        const [rawPath, query = ''] = (req.url ?? '').split('?');
        const path = decodeURIComponent(rawPath);
        const outside =
          path.startsWith('/@fs/') &&
          !ALLOWED.some((dir) => path.slice('/@fs'.length).startsWith(dir.replace(/\/?$/, '/')));
        if (outside || path.includes('..') || /(^|&)(raw|url|inline)(=|&|$)/.test(query) || query.includes('??')) {
          res.statusCode = 403;
          return res.end('Not served by report-sdk dev');
        }
        next();
      });
      server.watcher.add(project.dir);
      server.watcher.on('change', (file) => {
        if (!file.startsWith(project.dir) || file.includes('/node_modules/') || file.includes('/dist/')) return;
        if (file.endsWith(CONFIG_FILE)) {
          Object.assign(project, loadProject(project.dir));
          issues = undefined;
        }
        server.ws.send({ type: 'full-reload' });
      });

      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0];
        if (path === '/__report') {
          try {
            const built = await buildReport(project);
            json(res, 200, {
              name: project.config.name,
              code: built.code,
              check: built.check,
              bytes: built.check.bytes,
            });
          } catch (error) {
            json(res, 200, { name: project.config.name, buildError: (error as Error).message });
          }
          return;
        }
        if (path === '/__issues') {
          if (req.url?.includes('refresh=1')) issues = undefined;
          issues ??= loadData();
          json(res, 200, await issues);
          return;
        }
        next();
      });
    },
  };
}

export async function dev(project: Project, { port = 5180, open = false } = {}) {
  const server = await createServer({
    configFile: false,
    root: PAGE,
    publicDir: false,
    logLevel: 'info',
    plugins: [harness(project), reportFramePlugin()],
    resolve: { alias: { '@app': `${REPO}src` } },
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      open,
      // No CORS: other sites' pages must not read anything this server returns (issues, served source).
      cors: false,
      // Only what the page loads: its own folder, the app's source and dependencies. Never the repo root (`.env`) or
      // the report's folder (`.env.local`): the report is built in Node, not served.
      fs: { strict: true, allow: ALLOWED },
    },
    // The page only imports small, dependency-free app modules.
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  console.log(`\nreport-sdk dev: "${project.config.name}" from ${project.dir}`);
  console.log(
    hasToken(project.env)
      ? `Live data from ${project.env.JIRA_SITE} (the token stays in this process; the page never sees it).`
      : 'Sample data (no JIRA_SITE / JIRA_EMAIL / JIRA_API_TOKEN in .env.local).',
  );
  server.printUrls();
  console.log(`Answers on this machine only: http://127.0.0.1:${port}/`);
  return server;
}

export const readPage = (name: string) => readFileSync(`${PAGE}/${name}`, 'utf8');
