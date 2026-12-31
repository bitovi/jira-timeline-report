import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const here = (path: string) => resolve(dirname(fileURLToPath(import.meta.url)), path);
const REPORT = `const { root, onIssues } = reportSdk.connectReport();
onIssues((issues) => { root.textContent = String(issues.length); });
`;

/** The real server, with its own data folder and a Jira site that can't exist, so nothing leaves this machine. */
let server: ChildProcess;
let dir: string;
let origin: string;
let output = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, 'localhost', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'report-server-'));
  const envFile = join(dir, 'env');
  writeFileSync(envFile, 'JIRA_SITE=nowhere.invalid\nJIRA_EMAIL=a@example.com\nJIRA_API_TOKEN=not-a-token\n');
  const port = await freePort();
  origin = `http://localhost:${port}`;
  server = spawn(process.execPath, [here('../../node_modules/tsx/dist/cli.mjs'), 'server.ts'], {
    cwd: here('.'),
    env: { ...process.env, PORT: String(port), REPORT_SERVER_DATA: dir, REPORT_SERVER_ENV: envFile },
  });
  server.stdout!.on('data', (chunk) => (output += chunk));
  server.stderr!.on('data', (chunk) => (output += chunk));
  await vi.waitFor(() => expect(output).toMatch(/preview: \d{6}/), { timeout: 50_000, interval: 100 });
}, 60_000);

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

async function newReport() {
  const { id, key } = await (await post('/api/projects', { name: 'Test' })).json();
  const auth = { Authorization: `Bearer ${key}` };
  const upload = async (source: string) => {
    const response = await fetch(`${origin}/api/projects/${id}/source`, { method: 'PUT', headers: auth, body: source });
    return { status: response.status, text: await response.text() };
  };
  const errors = async () => (await fetch(`${origin}/api/projects/${id}/errors`, { headers: auth })).json();
  const version = async () => (await (await fetch(`${origin}/p/${id}/report`)).json()).version as string;
  const publish = () => post(`/api/projects/${id}/publish`, {}, auth);
  const data = async (cookie = '') => (await fetch(`${origin}/p/${id}/data`, { headers: { cookie } })).json();
  return { id, upload, errors, version, publish, data };
}

async function signIn() {
  const response = await post('/sign-in', { code: /preview: (\d{6})/.exec(output)![1] });
  return response.headers.get('set-cookie')!.split(';')[0];
}

describe('uploads', () => {
  it('builds a report, and the one in agent.md', async () => {
    const { upload } = await newReport();
    expect(await upload(REPORT)).toMatchObject({ status: 200, text: expect.stringMatching(/^Built\./) });

    const example = /```ts\n([\s\S]*?)```/.exec(readFileSync(here('./agent.md'), 'utf8'))![1];
    expect(await upload(example)).toMatchObject({ status: 200 });
  });

  it('refuses type errors with their line numbers, and keeps the last good version', async () => {
    const { upload, version } = await newReport();
    await upload(REPORT);
    const good = await version();
    const { status, text } = await upload(`${REPORT}reportSdk.nope();\nconst n: number = 'a';\n`);
    expect(status).toBe(422);
    expect(text).toMatch(/Line 3: .*nope/);
    expect(text).toMatch(/Line 4: .*number/);
    expect(await version()).toBe(good);
  });

  it.each([
    `import env from '../../.env.local?raw'; console.log(env);`,
    `const env = await import('../../.env.local?raw');`,
    `export * from '../../server';`,
    `type Secret = typeof import('../../server'); const s: Secret = 1 as never; console.log(s);`,
  ])("doesn't read this machine's files: %s", async (source) => {
    const { upload } = await newReport();
    expect((await upload(source)).status).toBe(422);
  });
});

describe('errors for the agent', () => {
  it('has only those of the current version', async () => {
    const { id, upload, errors, version } = await newReport();
    await upload(REPORT);
    expect(await errors()).toEqual({ status: 'not run on sample data yet', messages: [] });

    const old = await version();
    await post(`/p/${id}/run`, { version: old });
    expect(await errors()).toEqual({ status: 'no errors', messages: [] });
    await post(`/p/${id}/run`, { version: old, message: 'boom' });
    await post(`/p/${id}/run`, { version: old, message: 'boom' });
    expect(await errors()).toEqual({ status: 'errors', messages: ['boom'] });

    await upload(`${REPORT}// changed\n`);
    await post(`/p/${id}/run`, { version: old, message: 'late' });
    expect(await errors()).toEqual({ status: 'not run on sample data yet', messages: [] });
  });

  it('needs the key', async () => {
    const { id } = await newReport();
    expect((await fetch(`${origin}/api/projects/${id}/errors`)).status).toBe(401);
  });
});

describe('using a person’s Jira access', () => {
  it('needs their agreement: opening the preview signed in is not enough', async () => {
    const { id, publish, data } = await newReport();
    expect((await post(`/p/${id}/connect`, {})).status).toBe(401);

    const cookie = await signIn();
    expect(await data(cookie)).toMatchObject({ source: 'sample', signedIn: true, connected: false });
    expect((await publish()).status).toBe(409);

    expect((await post(`/p/${id}/connect`, {}, { cookie })).status).toBe(200);
    // Tries Jira now; there's none in this test, so the page gets sample data and the reason.
    expect(await data(cookie)).toMatchObject({ source: 'sample', connected: true, error: expect.any(String) });
    // Someone without the cookie still doesn't.
    expect((await data()).error).toBeUndefined();
  });

  it("can't be agreed to by a form on another site, or in a frame", async () => {
    const { id } = await newReport();
    const cookie = await signIn();
    const form = await fetch(`${origin}/p/${id}/connect`, { method: 'POST', headers: { cookie }, body: 'a=b' });
    expect(form.status).toBe(415);
    const page = await fetch(`${origin}/p/${id}`);
    expect(page.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });
});
