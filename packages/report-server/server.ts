/**
 * report-server: builds and previews custom reports for an agent that has no git, Node or Vite. Local prototype.
 *
 *   GET  /                             instructions: text for an agent, a short page for a person
 *   POST /api/projects                 start a report → its id, key and preview URL
 *   POST /api/projects/:id/config      name, jql, loadChildren, fields        (key)
 *   GET  /api/projects/:id/source      the current code                       (key)
 *   PUT  /api/projects/:id/source      check and build new code               (key)
 *   GET  /api/projects/:id/fields      Jira field names, never values         (key)
 *   GET  /api/projects/:id/errors      what went wrong when the preview ran it (key)
 *   POST /api/projects/:id/publish     create or update the report in Jira  (key, once connected)
 *   GET  /p/:id                        the preview; reloads itself after each good build
 *   POST /p/:id/connect                a signed-in person lets this report use their Jira access
 *   POST /p/:id/run                    the preview says it ran, and what went wrong
 *
 * Two kinds of access, on purpose: an agent's key changes one report's code but never returns issues, and live issues
 * need the cookie a person gets by typing the code printed in this terminal (the stand-in for signing in to Jira).
 */
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

import { hasToken, parseEnv, type JiraEnv } from '../report-sdk/src/project';
import { siteUrlOf } from '../report-sdk/src/jira';
import { buildReportFrame, REPORT_FRAME_HTML } from '../../vite-plugin-report-frame';
import { fieldNames, liveData, sampleData } from './jira-data';
import {
  RequestError,
  assertKey,
  buildSaved,
  createProject,
  getProject,
  isConnected,
  markConnected,
  publishSaved,
  readSource,
  saveSource,
  updateConfig,
  versionOf,
} from './projects';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string) => readFileSync(here(path), 'utf8');

const PORT = Number(process.env.PORT ?? 5180);
const ORIGIN = `http://localhost:${PORT}`;
const MAX_UPLOAD = 1024 * 1024;

/** This server's own settings; agents can't choose where reports are published. */
interface ServerEnv extends JiraEnv {
  REPORTS_PROJECT?: string;
  REPORTS_ISSUE_TYPE?: string;
}

const readEnv = (): ServerEnv => {
  try {
    return parseEnv(readFileSync(process.env.REPORT_SERVER_ENV ?? here('./.env.local'), 'utf8'));
  } catch {
    return {};
  }
};
const env = readEnv();
const canGoLive = hasToken(env);
const space =
  env.REPORTS_PROJECT && env.REPORTS_ISSUE_TYPE
    ? { project: env.REPORTS_PROJECT, issueType: env.REPORTS_ISSUE_TYPE }
    : undefined;

const signInCode = String(randomInt(0, 1_000_000)).padStart(6, '0');
const session = randomBytes(24).toString('base64url');
const COOKIE = 'report_server_session';
let wrongCodes = 0;
const signedIn = (req: IncomingMessage) => (req.headers.cookie ?? '').split(/;\s*/).includes(`${COOKIE}=${session}`);

/** Field names from the live data a person last loaded for a report. */
const liveFields = new Map<string, string[]>();

/**
 * What went wrong when a preview ran a version on **sample data**. The page never sends errors from live data: the
 * report writes their text, so they could carry issues to its agent.
 */
const runs = new Map<string, { version: string; messages: Set<string> }>();
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 500;

/** Open preview pages, to reload after a build. */
const viewers = new Map<string, Set<ServerResponse>>();
const reloadViewers = (id: string) => viewers.get(id)?.forEach((res) => res.write('data: reload\n\n'));

async function bundlePage(): Promise<string> {
  const result = await build({
    configFile: false,
    root: here('.'),
    logLevel: 'warn',
    publicDir: false,
    resolve: { alias: { '@app': here('../../src') } },
    build: {
      write: false,
      lib: { entry: here('./page/main.ts'), formats: ['iife'], name: 'preview', fileName: () => 'page.js' },
    },
  });
  const { output } = [result].flat()[0] as { output: { type: string; code?: string }[] };
  return output.find((item) => item.type === 'chunk')!.code!;
}

const send = (res: ServerResponse, status: number, type: string, body: string) => {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
};
const json = (res: ServerResponse, status: number, body: unknown) =>
  send(res, status, 'application/json', JSON.stringify(body, null, 2) + '\n');

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_UPLOAD) throw new RequestError(413, 'The upload is over 1 MB.');
    chunks.push(chunk);
  }
  // PowerShell writes a byte order mark at the start of the files it creates.
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
}

/** JSON only with its content type: a form on another website can't send that here without permission it won't get. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new RequestError(415, 'Send JSON with the header "Content-Type: application/json".');
  }
  try {
    return JSON.parse(await readBody(req));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, `That isn't valid JSON: ${(error as Error).message}`);
  }
}

const preview = (id: string) => `${ORIGIN}/p/${id}`;

async function handle(req: IncomingMessage, res: ServerResponse, assets: Map<string, [string, string]>) {
  // Only this machine: the Host header gives away a website using DNS rebinding.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
    throw new RequestError(403, 'This server only answers on localhost.');
  }
  const url = new URL(req.url ?? '/', ORIGIN);
  const route = `${req.method} ${url.pathname}`;

  const asset = req.method === 'GET' ? assets.get(url.pathname) : undefined;
  if (asset) return send(res, 200, ...asset);

  if (route === 'GET /' || route === 'GET /agent.md') {
    const forPerson = route === 'GET /' && req.headers.accept?.includes('text/html');
    const text = read(forPerson ? './page/home.html' : './agent.md')
      .replaceAll('{{ORIGIN}}', ORIGIN)
      .replace('{{TYPES}}', () => '```ts\n' + read('../report-sdk/template/src/report-sdk.d.ts').trim() + '\n```');
    return send(res, 200, forPerson ? 'text/html' : 'text/markdown', text);
  }

  if (route === 'POST /api/projects') {
    const { id, key } = createProject(await readJson(req));
    console.log(`+ ${preview(id)}`);
    return json(res, 201, { id, key, previewUrl: preview(id) });
  }

  const api = /^\/api\/projects\/([^/]+)\/(config|source|fields|errors|publish)$/.exec(url.pathname);
  if (api) {
    const [, id, what] = api;
    assertKey(id, req.headers.authorization);
    if (what === 'config' && req.method === 'POST') {
      const config = updateConfig(id, await readJson(req));
      liveFields.delete(id);
      reloadViewers(id);
      return json(res, 200, config);
    }
    if (what === 'source' && req.method === 'GET') return send(res, 200, 'text/plain', readSource(id));
    if (what === 'source' && req.method === 'PUT') {
      const started = Date.now();
      const result = await saveSource(id, await readBody(req));
      console.log(`  ${result.ok ? 'built' : 'errors'} ${id} in ${Date.now() - started} ms`);
      if (result.ok) reloadViewers(id);
      const next = result.ok
        ? `Built. Preview: ${preview(id)}`
        : 'Not built: the preview still shows the last version.';
      return send(res, result.ok ? 200 : 422, 'text/plain', `${next}\n\n${result.text}\n`);
    }
    if (what === 'fields' && req.method === 'GET') {
      const live = liveFields.get(id);
      return json(res, 200, { source: live ? 'live' : 'sample', fields: live ?? fieldNames(sampleData().issues) });
    }
    if (what === 'errors' && req.method === 'GET') {
      const run = runs.get(id);
      if (run?.version !== versionOf(id)) return json(res, 200, { status: 'not run on sample data yet', messages: [] });
      return json(res, 200, { status: run.messages.size ? 'errors' : 'no errors', messages: [...run.messages] });
    }
    if (what === 'publish' && req.method === 'POST') {
      if (!canGoLive) throw new RequestError(409, 'Not published: this server has no Jira access (.env.local).');
      try {
        const { issueKey, created } = await publishSaved(id, env, space);
        const link = `${siteUrlOf(env.JIRA_SITE!)}/browse/${issueKey}`;
        console.log(`  published ${id}: ${link}`);
        return send(res, 200, 'text/plain', `Published: ${created ? 'created' : 'updated'} ${link}\n`);
      } catch (error) {
        if (error instanceof RequestError) throw error;
        console.error(error);
        // report-sdk's advice here is to edit report.config.json, which on this server isn't the agent's to change.
        const noSpace = !space && (error as Error).message.includes('Reports space');
        throw new RequestError(
          502,
          noSpace
            ? 'Not published: no Reports space found on this Jira site. Whoever runs this server can choose one in Status Reports → Settings → Storage, or set REPORTS_PROJECT and REPORTS_ISSUE_TYPE in its .env.local and restart.'
            : `Not published: ${(error as Error).message}`,
        );
      }
    }
    throw new RequestError(405, 'Method not allowed.');
  }

  if (route === 'POST /sign-in') {
    const { code } = (await readJson(req)) as { code?: unknown };
    if (wrongCodes >= 10) throw new RequestError(429, 'Too many wrong codes. Restart the server for a new one.');
    if (code !== signInCode) {
      wrongCodes += 1;
      throw new RequestError(401, 'Wrong code.');
    }
    res.setHeader('Set-Cookie', `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`);
    return json(res, 200, { ok: true });
  }

  const action = /^\/p\/([^/]+)\/(connect|run)$/.exec(url.pathname);
  if (action && req.method === 'POST') {
    const [, id, what] = action;
    getProject(id);
    const body = (await readJson(req)) as { version?: unknown; message?: unknown } | null;
    if (what === 'connect') {
      if (!canGoLive || !signedIn(req)) throw new RequestError(401, 'Enter the code from the server’s terminal first.');
      markConnected(id);
      return json(res, 200, { ok: true });
    }
    const version = versionOf(id);
    // A page still showing an older version: its errors aren't about the current code.
    if (body?.version !== version) return json(res, 200, { ok: false });
    let run = runs.get(id);
    if (run?.version !== version) runs.set(id, (run = { version, messages: new Set() }));
    if (typeof body.message === 'string' && run.messages.size < MAX_MESSAGES) {
      run.messages.add(body.message.slice(0, MAX_MESSAGE_LENGTH));
    }
    return json(res, 200, { ok: true });
  }

  const page = /^\/p\/([^/]+)(?:\/(report|data|events))?$/.exec(url.pathname);
  if (page && req.method === 'GET') {
    const [, id, what] = page;
    const project = getProject(id);
    if (!what) {
      // Another site can't frame the page and trick someone into the "Use my Jira access" button.
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      return send(res, 200, 'text/html', read('./page/preview.html'));
    }

    if (what === 'report') {
      const { version, code, check } = await buildSaved(id);
      return json(res, 200, { name: project.config.name, version, code, findings: check.findings });
    }
    if (what === 'data') {
      const access = { canGoLive, signedIn: signedIn(req), connected: isConnected(id), jql: project.config.jql };
      if (!canGoLive || !access.signedIn || !access.connected) return json(res, 200, { ...sampleData(), ...access });
      try {
        const data = await liveData(env, project.config);
        liveFields.set(id, fieldNames(data.issues));
        return json(res, 200, { ...data, ...access });
      } catch (error) {
        return json(res, 200, { ...sampleData(), ...access, error: (error as Error).message });
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(': connected\n\n');
    const open = viewers.get(id) ?? new Set();
    viewers.set(id, open.add(res));
    req.on('close', () => open.delete(res));
    return;
  }

  throw new RequestError(404, `Nothing here. Start at ${ORIGIN}/`);
}

console.log('report-server: preparing the preview…');
const [frame, pageScript] = await Promise.all([buildReportFrame(), bundlePage()]);
const assets = new Map<string, [string, string]>([
  [`/${REPORT_FRAME_HTML}`, ['text/html', frame.html]],
  [`/${frame.scriptFileName}`, ['text/javascript', frame.script]],
  ['/page.js', ['text/javascript', pageScript]],
]);

const server = createServer((req, res) => {
  handle(req, res, assets).catch((error) => {
    const known = error instanceof RequestError;
    if (!known) console.error(error);
    if (res.headersSent) return res.end();
    json(res, known ? error.status : 500, { error: known ? error.message : `Server error: ${error?.message}` });
  });
});
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Try PORT=5190 npm start` : error);
  process.exit(1);
});
server.listen(PORT, 'localhost', () => {
  console.log(`\nReady: ${ORIGIN}\n`);
  console.log(`Tell your agent:  Go to ${ORIGIN} and get me started with a report that shows epics behind schedule.\n`);
  console.log(
    canGoLive
      ? `Live data from ${env.JIRA_SITE}. Code to type in the preview: ${signInCode}`
      : 'Sample data only. For live data, copy .env.example to .env.local, fill it in and restart.',
  );
});
