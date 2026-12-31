/**
 * The reports on this server: one folder each under `.data/projects/<id>/`, in the shape report-sdk expects.
 * An upload is built in a scratch folder first, so the preview keeps showing the last version that worked.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fullAncestor } from 'acorn-walk';
import { parse } from 'acorn';
import { transformWithEsbuild } from 'vite';

import { buildReport } from '../report-sdk/src/build';
import { formatResult, type CheckResult } from '../report-sdk/src/check';
import { loadProject, type JiraEnv, type Project, type ReportConfig } from '../report-sdk/src/project';
import { publish } from '../report-sdk/src/publish';
import { typeErrors } from './typecheck';

const DATA = resolve(process.env.REPORT_SERVER_DATA ?? fileURLToPath(new URL('./.data', import.meta.url)), 'projects');
const TEMPLATE = fileURLToPath(new URL('../report-sdk/template', import.meta.url));
const ENTRY = 'src/report.ts';

/** A mistake in the request, with a message the agent can act on. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What an agent may set. report-sdk's other keys (`entry`, `space`, `reportId`) stay the server's. */
export interface AgentConfig {
  name: string;
  jql: string;
  loadChildren: boolean;
  fields: string[];
}

const DEFAULTS: AgentConfig = { name: 'My custom report', jql: 'created >= -30d', loadChildren: false, fields: [] };
const KEYS = Object.keys(DEFAULTS);

function readConfig(input: unknown, base: AgentConfig): AgentConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'Send a JSON object.');
  const unknown = Object.keys(input).filter((key) => !KEYS.includes(key));
  if (unknown.length) throw new RequestError(400, `Unknown setting: ${unknown.join(', ')}. Use ${KEYS.join(', ')}.`);
  const config = { ...base, ...input } as AgentConfig;
  const text = (value: unknown, max: number) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
  if (!text(config.name, 200)) throw new RequestError(400, '"name" must be text, up to 200 characters.');
  if (!text(config.jql, 5000)) throw new RequestError(400, '"jql" must be text, up to 5000 characters.');
  if (typeof config.loadChildren !== 'boolean') throw new RequestError(400, '"loadChildren" must be true or false.');
  if (!Array.isArray(config.fields) || config.fields.length > 50 || !config.fields.every((field) => text(field, 200))) {
    throw new RequestError(400, '"fields" must be a list of up to 50 Jira field names.');
  }
  return config;
}

const folder = (id: string) => resolve(DATA, id);
const hash = (key: string) => createHash('sha256').update(key).digest();

/** Keeps the keys an agent can't set, such as the `reportId` that ties this report to its published copy. */
function writeConfig(dir: string, config: AgentConfig) {
  const path = resolve(dir, 'report.config.json');
  const current = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  writeFileSync(path, JSON.stringify({ ...current, ...config, entry: ENTRY }, null, 2) + '\n');
}

export function createProject(input: unknown) {
  const config = readConfig(input, DEFAULTS);
  const id = randomBytes(9).toString('base64url');
  const key = randomBytes(24).toString('base64url');
  const dir = folder(id);
  mkdirSync(resolve(dir, 'src'), { recursive: true });
  writeConfig(dir, config);
  cpSync(resolve(TEMPLATE, ENTRY), resolve(dir, ENTRY));
  writeFileSync(resolve(dir, 'key.sha256'), hash(key).toString('hex'));
  return { id, key };
}

/** The project, or a 404. `id` becomes a path, so only the shape `createProject` makes is looked up. */
export function getProject(id: string): Project {
  if (!/^[\w-]{12}$/.test(id) || !existsSync(folder(id))) throw new RequestError(404, 'No such report.');
  const project = loadProject(folder(id));
  // Never on the project: Jira access is the server's, and only `jira-data.ts` uses it.
  return { ...project, env: {} };
}

export function assertKey(id: string, header: string | undefined) {
  getProject(id);
  const sent = hash(/^Bearer (.+)$/i.exec(header ?? '')?.[1] ?? '');
  const saved = Buffer.from(readFileSync(resolve(folder(id), 'key.sha256'), 'utf8'), 'hex');
  if (!timingSafeEqual(sent, saved)) throw new RequestError(401, 'Wrong or missing key for this report.');
}

export function updateConfig(id: string, input: unknown): AgentConfig {
  const { config } = getProject(id);
  const next = readConfig(input, {
    name: config.name,
    jql: config.jql,
    loadChildren: config.loadChildren ?? false,
    fields: config.fields ?? [],
  });
  writeConfig(folder(id), next);
  return next;
}

export const readSource = (id: string) => readFileSync(getProject(id).entry, 'utf8');

/**
 * A report is one file. Imports are refused because the bundler would resolve them on this machine: `import env from
 * '../../.env.local?raw'` would put the server's own files into the report.
 */
async function assertNoImports(source: string) {
  let code: string;
  try {
    code = (await transformWithEsbuild(source, 'report.ts', { target: 'esnext', sourcemap: false })).code;
  } catch (error) {
    throw new RequestError(422, `The report doesn't build: ${(error as Error).message}`);
  }
  fullAncestor(parse(code, { ecmaVersion: 'latest', sourceType: 'module' }), (node: any) => {
    const loads =
      node.type === 'ImportDeclaration' ||
      node.type === 'ImportExpression' ||
      (node.type === 'MetaProperty' && node.meta.name === 'import') ||
      (/^Export(Named|All)Declaration$/.test(node.type) && node.source) ||
      (node.type === 'CallExpression' && node.callee.name === 'require');
    if (loads) {
      throw new RequestError(
        422,
        'Imports are not supported: keep everything in the one file. `reportSdk` is already a global.',
      );
    }
  });
}

/** Builds run one at a time. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

export interface UploadResult {
  ok: boolean;
  text: string;
  check?: CheckResult;
}

export const saveSource = (id: string, source: string): Promise<UploadResult> =>
  inTurn(async () => {
    const project = getProject(id);
    if (!source.trim()) throw new RequestError(400, 'The upload is empty. Use --data-binary @report.ts');
    await assertNoImports(source);
    const errors = typeErrors(source);
    if (errors.length) return { ok: false, text: errors.join('\n') };

    const scratch = resolve(project.dir, 'scratch');
    try {
      mkdirSync(scratch, { recursive: true });
      const entry = resolve(scratch, 'report.ts');
      writeFileSync(entry, source);
      const { check } = await buildReport({ ...project, dir: scratch, entry });
      const text = formatResult(check);
      if (check.ok) writeFileSync(project.entry, source);
      return { ok: check.ok, text, check };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

/** A person agreed that this report may use their Jira access. Until then it gets no live data and can't publish. */
export const markConnected = (id: string) => writeFileSync(resolve(getProject(id).dir, '.connected'), '');
export const isConnected = (id: string) => existsSync(resolve(getProject(id).dir, '.connected'));

/** Publishes the saved version, the one the preview shows, with the server's Jira access. */
export const publishSaved = (id: string, env: JiraEnv, space: ReportConfig['space']) =>
  inTurn(async () => {
    const project = getProject(id);
    if (!isConnected(id)) {
      throw new RequestError(
        409,
        'Not published: Jira is not connected for this report. Ask the user to open the preview and select "Use my Jira access", then try again.',
      );
    }
    return publish({ ...project, env, config: { ...project.config, space } });
  });

/** Names one version of the code, so an error is never blamed on a newer one. */
export const versionOf = (id: string) => hash(readSource(id)).toString('hex').slice(0, 12);

/** The saved version, for the preview. */
export const buildSaved = (id: string) =>
  inTurn(async () => ({ version: versionOf(id), ...(await buildReport(getProject(id))) }));
