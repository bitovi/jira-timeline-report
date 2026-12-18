/**
 * `dev`: a local page that runs the report the way the app does (author-harness.md).
 *
 * - The real `report-frame.html` and its script, from `vite-plugin-report-frame.ts`: same sandbox, CSP, renderer, SDK.
 * - The page mounts it with the app's own `mountWorkerFrame` and builds the context with the app's `buildReportContext`.
 * - `/__report` builds the report and runs the check on every request; a save under the report's folder reloads the
 *   page. `/__issues` loads issues in Node, with the token, so the token never reaches the browser.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer, type Plugin } from 'vite';

import { reportFramePlugin } from '../../../vite-plugin-report-frame';
import { buildReport } from './build';
import { connectJira, loadIssues, type JiraConnection } from './jira';
import { CONFIG_FILE, hasToken, loadProject, type Project } from './project';
import { SAMPLE_BASE_URL, sampleIssues } from './sample-data';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const PAGE = fileURLToPath(new URL('../dev-page', import.meta.url));

export interface IssuesPayload {
  source: 'live' | 'sample';
  issues: unknown[];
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

function harness(project: Project): Plugin {
  let connection: Promise<JiraConnection> | undefined;
  let issues: Promise<IssuesPayload> | undefined;

  const loadData = async (): Promise<IssuesPayload> => {
    const { config, env } = project;
    const loadedAt = new Date().toISOString();
    if (!hasToken(env)) {
      return { source: 'sample', issues: sampleIssues(), baseUrl: SAMPLE_BASE_URL, jql: config.jql, loadedAt };
    }
    try {
      connection ??= connectJira(env);
      const conn = await connection;
      const loaded = await loadIssues(conn, config);
      return { source: 'live', ...loaded, jql: config.jql, site: conn.siteUrl, loadedAt };
    } catch (error) {
      connection = undefined;
      return {
        source: 'sample',
        issues: sampleIssues(),
        baseUrl: SAMPLE_BASE_URL,
        jql: config.jql,
        loadedAt,
        error: `Live data failed, showing sample data: ${(error as Error).message}`,
      };
    }
  };

  return {
    name: 'report-sdk-dev',
    configureServer(server) {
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
    server: { port, open, fs: { allow: [REPO, project.dir] } },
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
  return server;
}

export const readPage = (name: string) => readFileSync(`${PAGE}/${name}`, 'utf8');
