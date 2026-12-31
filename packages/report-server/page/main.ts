/** The preview: mounts the report with the app's own `mountWorkerFrame`, and reloads when the server has a new build. */
import { mountWorkerFrame } from '@app/report-sdk/host/worker-frame';
import type { WorkerReportContext, WorkerReportData } from '@app/report-sdk/types';

interface Report {
  name: string;
  version: string;
  code: string;
  findings: { severity: string; message: string; line?: number }[];
}
interface Data {
  source: 'live' | 'sample';
  issues: unknown[];
  context: WorkerReportContext;
  data: WorkerReportData;
  jql: string;
  site?: string;
  note?: string;
  error?: string;
  canGoLive: boolean;
  signedIn: boolean;
  connected: boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const base = location.pathname.replace(/\/$/, '');

function show(text: string, kind = '') {
  const box = document.createElement('div');
  box.className = `message ${kind}`;
  box.textContent = text;
  $('messages').append(box);
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

const postJson = (url: string, body: unknown) =>
  getJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

$('connect').addEventListener('click', async () => {
  $('messages').replaceChildren();
  try {
    await postJson(`${base}/connect`, {});
    location.reload();
  } catch (error) {
    show((error as Error).message, 'error');
  }
});

$('sign-in').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('messages').replaceChildren();
  try {
    await postJson('/sign-in', { code: $<HTMLInputElement>('code').value.trim() });
    location.reload();
  } catch (error) {
    show((error as Error).message, 'error');
  }
});

async function start() {
  // Before loading, so a build that finishes meanwhile isn't missed.
  new EventSource(`${base}/events`).onmessage = () => location.reload();

  const [report, data] = await Promise.all([getJson<Report>(`${base}/report`), getJson<Data>(`${base}/data`)]);
  $('name').textContent = document.title = report.name;
  $('data').textContent =
    data.source === 'live'
      ? `${data.issues.length} issues from ${data.site} · ${data.jql}`
      : `Sample data (${data.issues.length} issues)`;
  $('sign-in').hidden = !data.canGoLive || data.signedIn;
  $('ask').hidden = !data.canGoLive || !data.signedIn || data.connected;
  if (data.error) show(`Couldn't load your Jira data, so this is sample data: ${data.error}`, 'error');
  if (data.note) show(data.note);
  for (const { message, line } of report.findings) show(`${line ? `Line ${line}: ` : ''}${message}`);

  // Only on sample data: the report writes the text of its errors, so on live data it could send issues to its agent.
  const tellAgent = (message?: string) => {
    if (data.source === 'sample') postJson(`${base}/run`, { version: report.version, message }).catch(() => {});
  };

  const frame = mountWorkerFrame($('report'), {
    code: report.code,
    frameUrl: '/report-frame.html',
    onError: (error) => {
      show(`The report stopped with an error. Tell your agent: ${error.message}`, 'error');
      tellAgent(error.message);
    },
    onWarn: (text) => {
      show(`Not shown: ${text}`);
      tellAgent(`Not shown: ${text}`);
    },
    onOpen: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
  });
  frame.sendIssues(data.issues, data.context, data.data);
  tellAgent();
}

start().catch((error) => show(error.message, 'error'));
