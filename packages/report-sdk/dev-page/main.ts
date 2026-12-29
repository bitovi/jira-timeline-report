/**
 * The dev page: mounts the report like `WorkerReport.tsx` does in the app, with the app's own `mountWorkerFrame`. The
 * dev server builds what it sends, with the app's own code. Everything else here is only what an author needs to see.
 */
import { mountWorkerFrame } from '@app/report-sdk/host/worker-frame';
import type { WorkerReportContext, WorkerReportData } from '@app/report-sdk/types';

interface Finding {
  severity: 'error' | 'warning';
  rule: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
}
interface ReportPayload {
  name: string;
  code?: string;
  buildError?: string;
  check?: { ok: boolean; findings: Finding[]; packages: { name: string; checked: boolean }[] };
}
interface IssuesPayload {
  source: 'live' | 'sample';
  issues: unknown[];
  context: WorkerReportContext;
  data: WorkerReportData;
  note?: string;
  baseUrl: string;
  jql: string;
  site?: string;
  loadedAt: string;
  error?: string;
}

const $ = (id: string) => document.getElementById(id)!;
const panel = $('panel');

const message = (kind: 'error' | 'warning' | 'info', title: string, lines: string[] = []) => {
  const box = document.createElement('div');
  box.className = `message ${kind}`;
  box.dataset.kind = kind;
  const strong = document.createElement('strong');
  strong.textContent = title;
  box.append(strong);
  if (lines.length) {
    const list = document.createElement('ul');
    for (const line of lines) {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
    box.append(list);
  }
  panel.append(box);
};

const where = (finding: Finding) =>
  finding.file ? `${finding.file}${finding.line ? `:${finding.line}:${(finding.column ?? 0) + 1}` : ''}: ` : '';

async function start() {
  const [report, data] = await Promise.all([
    fetch('/__report').then((response) => response.json() as Promise<ReportPayload>),
    fetch(`/__issues${location.search.includes('refresh') ? '?refresh=1' : ''}`).then(
      (response) => response.json() as Promise<IssuesPayload>,
    ),
  ]);

  $('name').textContent = report.name;
  document.title = `${report.name} · report-sdk dev`;
  $('data').innerHTML = '';
  const dataText = document.createElement('span');
  dataText.textContent = `${data.issues.length} issues, ${data.source === 'live' ? `live from ${data.site}` : 'sample data'} · JQL `;
  const jql = document.createElement('code');
  jql.textContent = data.jql;
  $('data').append(dataText, jql);
  if (data.error) message('warning', data.error);
  if (data.note) message('warning', data.note);
  if (data.source === 'sample' && !data.error) {
    message('info', 'Sample data. For live data, put JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN in .env.local.');
  }

  if (report.buildError) {
    message('error', 'The report did not build', [report.buildError]);
    return;
  }
  const findings = report.check?.findings ?? [];
  const errors = findings.filter((finding) => finding.severity === 'error');
  const warnings = findings.filter((finding) => finding.severity === 'warning');
  if (errors.length) {
    message(
      'error',
      `Check: ${errors.length} error(s). build and publish refuse until they're fixed. The sandbox blocks these anyway.`,
      errors.map((finding) => `${where(finding)}${finding.message}`),
    );
  }
  if (warnings.length) {
    message(
      'warning',
      `Check: ${warnings.length} warning(s)`,
      warnings.map((finding) => `${where(finding)}${finding.message}`),
    );
  }

  const frame = mountWorkerFrame($('report'), {
    code: report.code!,
    frameUrl: '/report-frame.html',
    onError: (error) => message('error', 'The report failed', [error.message]),
    onWarn: (text) => message('warning', 'Dropped by the frame', [text]),
    onOpen: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
  });
  frame.sendIssues(data.issues, data.context, data.data);
  (window as unknown as { __reportFrame: unknown }).__reportFrame = frame;
}

$('refresh').addEventListener('click', () => {
  location.search = '?refresh=1';
});

start().catch((error) => message('error', 'The dev page failed', [String(error?.message ?? error)]));
