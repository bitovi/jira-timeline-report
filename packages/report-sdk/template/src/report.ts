/**
 * A starter worker report: a table of the JQL's issues, with a status filter. Plain DOM, no framework.
 *
 * Rules (docs/custom-reports-worker.md in Status Reports): no network (issues come from `onIssues`), plain HTML and
 * CSS, links only to the Jira site, events through `addEventListener`. `npm run dev` shows it with live or sample data.
 */
const { root, onIssues } = reportSdk.connectReport();

root.innerHTML = `
  <style>
    .report { font: 14px/1.4 system-ui, sans-serif; color: #172b4d; }
    .controls { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #dfe1e6; }
    .done { color: #216e4e; }
  </style>
  <div class="report">
    <div class="controls">
      <label>Status <select id="category"><option value="">All</option></select></label>
      <span id="count"></span>
    </div>
    <table>
      <thead><tr><th>Key</th><th>Summary</th><th>Status</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
  </div>`;

const category = root.querySelector<HTMLSelectElement>('#category')!;
const rows = root.querySelector('#rows')!;
const count = root.querySelector('#count')!;
let latest: { issues: RawIssue[]; context: ReportContext } | undefined;

const statusOf = (issue: RawIssue) => issue.fields.Status?.name ?? 'Unknown';

function draw() {
  if (!latest) return;
  const { issues, context } = latest;
  const shown = issues.filter((issue) => !category.value || statusOf(issue) === category.value);
  rows.replaceChildren(
    ...shown.map((issue) => {
      const row = document.createElement('tr');
      const key = document.createElement('td');
      const link = document.createElement('a');
      link.setAttribute('href', `${context.baseUrl}/browse/${issue.key}`);
      link.textContent = issue.key;
      key.append(link);
      const summary = document.createElement('td');
      summary.textContent = issue.fields.Summary ?? '';
      const status = document.createElement('td');
      status.textContent = statusOf(issue);
      if (issue.fields.Status?.statusCategory?.key === 'done') status.className = 'done';
      row.append(key, summary, status);
      return row;
    }),
  );
  count.textContent = `${shown.length} of ${issues.length} issues`;
}

category.addEventListener('change', draw);

onIssues((issues, context) => {
  latest = { issues, context };
  const statuses = [...new Set(issues.map(statusOf))].sort();
  const current = category.value;
  const option = (label: string, value: string) => {
    const element = document.createElement('option');
    element.value = value;
    element.textContent = label;
    return element;
  };
  category.replaceChildren(option('All', ''), ...statuses.map((name) => option(name, name)));
  category.value = statuses.includes(current) ? current : '';
  draw();
});
