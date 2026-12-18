/**
 * The Checkpoint 1 & 2 report as HTML, following REQUIREMENTS.md §12 where a web page can: the palette, the overview
 * with "Workstreams passing", the per-Workstream checks table, the Increment and Milestone tables and the epic gap
 * grid. Not here: PDF paging (page numbers, two passes); print the page instead.
 */
import type { CheckpointConfig } from './config';
import type { CheckResult, Child, Criterion, Scored, Workstream } from './score';

const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const STYLE = `
<style>
  .cr { font: 13px/1.4 Helvetica, Arial, sans-serif; color: #1F2937; }
  .cr h1 { font-size: 22px; margin: 0 0 4px; }
  .cr h2 { font-size: 16px; margin: 0; }
  .cr h3 { font-size: 13px; margin: 14px 0 4px; }
  .cr .muted { color: #6B7280; }
  .cr .bar { background: #1F3A5F; color: #fff; padding: 6px 10px; display: flex; justify-content: space-between; font-size: 12px; }
  .cr .disclaimer { background: #FFF8E1; border: 1px solid #F9A825; padding: 8px 10px; margin: 10px 0; }
  .cr .scroll { overflow-x: auto; margin: 4px 0 10px; }
  .cr table { border-collapse: collapse; width: 100%; }
  .cr th { background: #1F3A5F; color: #fff; font-weight: bold; text-align: left; padding: 4px 6px; border: 1px solid #D1D5DB; }
  .cr td { padding: 4px 6px; border: 1px solid #D1D5DB; vertical-align: top; }
  .cr .group th { background: #E3E8EF; color: #1F2937; text-align: center; }
  .cr .area td { background: #E3E8EF; font-weight: bold; }
  .cr .totals td { background: #F3F4F6; font-weight: bold; }
  .cr .pass { background: #C8E6C9; color: #2E7D32; font-weight: bold; text-align: center; }
  .cr .fail { background: #FFCDD2; color: #C62828; font-weight: bold; text-align: center; }
  .cr .info { background: #ECEFF1; color: #6B7280; text-align: center; }
  .cr .fail.strong { font-weight: 800; }
  .cr .banner { background: #1F3A5F; color: #fff; padding: 8px 10px; margin: 24px 0 8px; display: flex; justify-content: space-between; font-weight: bold; }
  .cr .ws { border-top: 2px solid #1F3A5F; padding-top: 8px; margin: 18px 0 8px; }
  .cr .ws-name { font-size: 15px; font-weight: bold; text-decoration: underline; }
  .cr .sub { color: #6B7280; font-size: 11px; }
  .cr .legend { color: #6B7280; font-size: 11px; margin: 2px 0 4px; }
  .cr .note { font-size: 10px; color: #6B7280; display: block; }
  .cr .controls { display: flex; gap: 12px; align-items: center; margin: 8px 0; }
  .cr .keys { font-size: 11px; color: #6B7280; margin-top: 16px; }
</style>`;

export interface View {
  checkpoint2: boolean;
  config: CheckpointConfig;
  baseUrl: string;
}

const link = (view: View, key: string, text = key) =>
  `<a href="${esc(`${view.baseUrl}/browse/${key}`)}">${esc(text)}</a>`;
/** Keys in detail text become links (§12.1). */
const linkKeys = (view: View, text: string) => esc(text).replace(/\b[A-Z][A-Z0-9]+-\d+\b/g, (key) => link(view, key));

const yn = (result: CheckResult, informational = false) => {
  const label = result.ok ? (result.starred ? 'Y*' : 'Y') : 'N';
  const cls = result.ok ? 'pass' : informational ? 'info' : 'fail';
  return `<td class="${cls}">${label}</td>`;
};

const criterionCell = (criterion: Criterion | undefined, optional = false) => {
  if (!criterion || criterion.unavailable || (optional && !criterion.ok)) return '<td class="info">–</td>';
  if (!criterion.ok) return `<td class="fail" title="${esc(criterion.why)}">N</td>`;
  return `<td class="pass" title="${esc(criterion.why)}">${criterion.brief ? 'Y*' : 'Y'}</td>`;
};

const CHECKS_CP1 = [
  ['check1', 'Approved'],
  ['check2', 'All Workstream fields filled in'],
  ['check3', 'Increments/Milestones Scheduled'],
  ['check4', 'Increments/Milestones Defined'],
] as const;
const CHECKS_CP2 = [
  ['check5', 'Epics Assigned', false],
  ['check6', 'Epics Scheduled', false],
  ['check7', 'Epics Estimated', true],
  ['dep', 'Dependency Mapping Detected', true],
] as const;

function overview(scored: Scored, view: View) {
  const cols = view.checkpoint2 ? 8 : 4;
  const head =
    (view.checkpoint2
      ? `<tr class="group"><th></th><th colspan="4">Checkpoint 1</th><th colspan="4">Checkpoint 2</th></tr>`
      : '') +
    `<tr><th>Workstream</th>${CHECKS_CP1.map(([, name]) => `<th>${name}</th>`).join('')}` +
    (view.checkpoint2 ? CHECKS_CP2.map(([, name]) => `<th>${name}</th>`).join('') : '') +
    '</tr>';
  const rows = scored.areas
    .map(
      (area) =>
        `<tr class="area"><td colspan="${cols + 1}">${esc(area.area)}${area.executive ? ` · Executive: ${esc(area.executive)}` : ''}</td></tr>` +
        area.workstreams
          .map(
            (ws) =>
              `<tr><td><strong><u>${link(view, ws.key, ws.summary || ws.key)}</u></strong></td>` +
              CHECKS_CP1.map(([id]) => yn(ws[id])).join('') +
              (view.checkpoint2 ? CHECKS_CP2.map(([id, , info]) => yn(ws[id], info)).join('') : '') +
              '</tr>',
          )
          .join(''),
    )
    .join('');
  const total = scored.workstreams.length;
  const passing = (id: keyof Workstream) => scored.workstreams.filter((ws) => (ws[id] as CheckResult).ok).length;
  const totals =
    `<tr class="totals"><td>Workstreams passing</td>` +
    [...CHECKS_CP1.map(([id]) => id), ...(view.checkpoint2 ? CHECKS_CP2.map(([id]) => id) : [])]
      .map((id) => `<td style="text-align:center">${passing(id)} of ${total}</td>`)
      .join('') +
    '</tr>';
  return `<div class="scroll"><table>${head}${rows}${totals}</table></div>
    <p class="legend">Y = passes · N = fails. ${view.checkpoint2 ? 'Epics Estimated and Dependency Mapping Detected are informational: grey means not yet.' : ''}</p>`;
}

function checksTable(ws: Workstream, view: View) {
  const row = (n: string, name: string, sub: string, result: CheckResult, info = false) =>
    `<tr><td>${n}</td><td><strong>${name}</strong>${sub ? `<span class="note">${esc(sub)}</span>` : ''}</td>${yn(result, info)}<td>${linkKeys(view, result.why)}</td></tr>`;
  const end = view.config.windowEnd;
  return `<div class="scroll"><table><tr><th>#</th><th>Check</th><th>Result</th><th>Detail</th></tr>
    ${view.checkpoint2 ? '<tr class="group"><th colspan="4">Checkpoint 1</th></tr>' : ''}
    ${row('1', 'Approved', 'Workstream status Approved or later', ws.check1)}
    ${row('2', 'All Workstream fields filled in', '', ws.check2)}
    ${row('3', 'Increments/Milestones Scheduled', `Increments & Milestones in the window reach ${end}`, ws.check3)}
    ${row('4', 'Increments/Milestones Defined', 'In-window Increments & Milestones defined; at least 1 defined Increment', ws.check4)}
    ${
      view.checkpoint2
        ? `<tr class="group"><th colspan="4">Checkpoint 2</th></tr>
    ${row('5', 'Epics Assigned', 'Every reviewed in-window epic (Not Ready excluded) has an Assignee and a Team', ws.check5)}
    ${row('6', 'Epics Scheduled', 'Start and Due dates set (Due after Start)', ws.check6)}
    ${row('7', 'Epics Estimated', 'Informational, not scored: Story Points, Story Points Median and Story Points Confidence set (each greater than 0)', ws.check7, true)}
    ${row('', 'Dependency Mapping Detected', 'Informational, not scored: any Blocks link on an in-window epic', ws.dep, true)}`
        : ''
    }</table></div>`;
}

const epicsCell = (child: Child) => {
  const epics = child.epics;
  if (!epics) return '<td class="info">–</td>';
  const notReady = epics.notReady.length ? `<span class="note">+${epics.notReady.length} Not Ready</span>` : '';
  if (epics.noEpics) return `<td class="fail">None${notReady}</td>`;
  const ok = epics.complete === epics.reviewed.length;
  return `<td class="${ok ? 'pass' : 'fail'}">${epics.complete}/${epics.reviewed.length}${notReady}</td>`;
};

function childTables(ws: Workstream, view: View) {
  const { statuses } = view.config;
  const graded = ws.children.filter((child) => child.graded);
  const increments = graded.filter((child) => child.kind === 'increment');
  const milestones = graded.filter((child) => child.kind === 'milestone');
  const statusCell = (child: Child) => {
    const validated = statuses.childValidatedOrLater.some((s) => s.toLowerCase() === child.status.toLowerCase());
    return `<td class="${validated ? 'pass' : 'fail'}">${esc(child.status)}</td>`;
  };
  const epicsHead = view.checkpoint2 ? '<th>Epics</th>' : '';
  const incrementRows = increments
    .map(
      (child) =>
        `<tr><td>${link(view, child.key)}</td><td>${esc(child.summary)}</td>` +
        ['I2', 'I10', 'I5', 'I11'].map((id) => criterionCell(child.checks[id])).join('') +
        statusCell(child) +
        ['I9', 'I4', 'I6'].map((id) => criterionCell(child.checks[id])).join('') +
        criterionCell(child.checks.I7, true) +
        criterionCell(child.checks.I8, true) +
        (view.checkpoint2 ? epicsCell(child) : '') +
        '</tr>',
    )
    .join('');
  const incrementTable = increments.length
    ? `<div class="scroll"><table><tr><th>Increment</th><th>Summary</th><th>Leads</th><th>Dates</th><th>Solution</th><th>KPI Target</th><th>Status</th><th>Teams &amp; People</th><th>Problem</th><th>Out of Scope</th><th>Non-Functional Requirements (opt.)</th><th>Considerations (opt.)</th>${epicsHead}</tr>${incrementRows}</table></div>`
    : '<p class="muted">No active Increments overlap the next 3 months.</p>';
  const milestoneTable = milestones.length
    ? `<h3>Milestones</h3>
      <p class="legend">Milestones are scored on Dates and Solution only (Check 4). Dates = Target Start and Target End set, End after Start. Solution = Details → Solution filled in. Status = Jira status, context only (not scored).</p>
      <div class="scroll"><table><tr><th>Milestone</th><th>Summary</th><th>Dates</th><th>Solution</th><th>Status</th>${epicsHead}</tr>${milestones
        .map(
          (child) =>
            `<tr><td>${link(view, child.key)}</td><td>${esc(child.summary)}</td>${criterionCell(child.checks.I10)}${criterionCell(child.checks.I5)}<td class="info">${esc(child.status)}</td>${view.checkpoint2 ? epicsCell(child) : ''}</tr>`,
        )
        .join('')}</table></div>`
    : '';
  return `<h3>Increments &amp; Milestones under review</h3>
    <h3>Increments</h3>
    <p class="legend">Y = present · N = missing · – = optional, not provided · Y* = present but brief. Leads = Assignee and Tech Lead set (Business Lead and Engineering Lead optional). Dates = Target Start and Target End set, End after Start. KPI Target = at least one KPI with a target and due date in the KPIs app. Status = Jira status; green = Validated or later, red = earlier.${view.checkpoint2 ? ' Epics = complete/reviewed epics (Not Ready epics counted beneath, not reviewed).' : ''}</p>
    ${incrementTable}${milestoneTable}`;
}

function gapGrid(ws: Workstream, view: View) {
  const scope = ws.children.filter((child) => child.graded);
  if (!scope.length)
    return '<h3>Epic gaps by Increment &amp; Milestone (only items with gaps)</h3><p class="muted">No work in the next 3 months, so there are no epics to review.</p>';
  const rows = scope.filter(
    (child) => child.epics && (child.epics.noEpics || child.epics.complete < child.epics.reviewed.length),
  );
  const head = `<tr class="group"><th colspan="4"></th><th colspan="2">Epics Assigned</th><th colspan="2">Epics Scheduled</th><th colspan="3">Epics Estimated</th></tr>
    <tr><th>Item</th><th>Summary</th><th>Type</th><th>Epics</th><th>Assignee</th><th>Team</th><th>Start</th><th>Due</th><th>SP</th><th>SP Median</th><th>SP Conf.</th></tr>`;
  const fieldCell = (
    child: Child,
    test: (gaps: string[]) => boolean,
    group: 'ASSIGNED' | 'SCHEDULED' | 'ESTIMATED',
  ) => {
    const reviewed = child.epics!.reviewed;
    const passing = reviewed.filter((epic) => !test(epic.gaps[group])).length;
    const ok = passing === reviewed.length;
    const cls = ok ? 'pass' : group === 'ESTIMATED' ? 'info' : 'fail strong';
    return `<td class="${cls}">${passing}/${reviewed.length}</td>`;
  };
  const body = rows
    .map((child) => {
      const epics = child.epics!;
      const notReady = epics.notReady.length ? `<span class="note">+${epics.notReady.length} Not Ready</span>` : '';
      const lead = `<tr><td>${link(view, child.key)}</td><td>${esc(child.summary)}</td><td>${child.kind === 'increment' ? 'Increment' : 'Milestone'}</td><td>${epics.reviewed.length}${notReady}</td>`;
      if (epics.noEpics) {
        const text = epics.notReady.length ? `No epics reviewed (${epics.notReady.length} Not Ready)` : 'No epics';
        return `${lead}<td class="fail" colspan="7">${text}</td></tr>`;
      }
      return (
        lead +
        fieldCell(child, (g) => g.includes('Assignee'), 'ASSIGNED') +
        fieldCell(child, (g) => g.includes('Team'), 'ASSIGNED') +
        fieldCell(child, (g) => g.includes('Start date'), 'SCHEDULED') +
        fieldCell(child, (g) => g.includes('Due date') || g.includes('Due date not after Start date'), 'SCHEDULED') +
        fieldCell(child, (g) => g.includes('Story Points'), 'ESTIMATED') +
        fieldCell(child, (g) => g.includes('Story Points Median'), 'ESTIMATED') +
        fieldCell(child, (g) => g.includes('Story Points Confidence'), 'ESTIMATED') +
        '</tr>'
      );
    })
    .join('');
  return `<h3>Epic gaps by Increment &amp; Milestone (only items with gaps)</h3>
    ${rows.length ? `<div class="scroll"><table>${head}${body}</table></div>` : '<p class="muted">All in-window epics are complete.</p>'}
    <p class="legend">The epics in this table correspond to epics captured by increments &amp; milestones within the next 3-months of work. Each number is how many of that increment or milestone's currently reported epics capture this information. Green means all of them do; red means at least one epic is NOT reporting the requisite field. Epics Estimated (SP, SP Median, SP Conf.) is informational and not required: grey means at least one epic doesn't report it. Epics in Not Ready are backlog epics: they are counted under Epics (+N Not Ready) but not reviewed.</p>`;
}

function workstreamBlock(ws: Workstream, view: View) {
  const dash = (value: string | null) => esc(value || '—');
  return `<section class="ws">
    <div class="ws-name">${link(view, ws.key, ws.summary || ws.key)}</div>
    <p class="muted">${esc(ws.status)} · Assignee: ${dash(ws.leads.Assignee)} · Business Lead: ${dash(ws.leads['Business Lead'])} · Tech Lead: ${dash(ws.leads['Tech Lead'])} · Exec Sponsor: ${dash(ws.leads['Exec Sponsor'])} · Target ${dash(ws.start)} → ${dash(ws.end)}</p>
    ${checksTable(ws, view)}
    ${childTables(ws, view)}
    ${view.checkpoint2 ? gapGrid(ws, view) : ''}
  </section>`;
}

export function render(scored: Scored, view: View): string {
  const title = view.checkpoint2 ? 'Checkpoint 1 &amp; 2 Progress' : 'Checkpoint 1 Progress';
  const sections = scored.areas
    .map(
      (area) =>
        `<div class="banner"><span>${esc(area.area)}</span><span>${area.executive ? `Executive: ${esc(area.executive)}` : ''}</span></div>` +
        area.workstreams.map((ws) => workstreamBlock(ws, view)).join(''),
    )
    .join('');
  const { keys } = scored;
  const keyNotes = [
    keys.done.length && `Done (not shown): ${keys.done.join(', ')}`,
    keys.canceled.length && `Canceled (not shown): ${keys.canceled.join(', ')}`,
    keys.missing.length && `Tracked but not returned by the JQL: ${keys.missing.join(', ')}`,
    keys.wrongType.length && `Not a Workstream: ${keys.wrongType.join(', ')}`,
  ].filter(Boolean);
  return `${STYLE}<div class="cr">
    <div class="bar"><span>Overview — all Areas</span><span>${title} | data as of ${esc(scored.runDate)}</span></div>
    <div class="controls">
      <label>View <select id="view"><option value="2"${view.checkpoint2 ? ' selected' : ''}>Checkpoint 1 &amp; 2</option><option value="1"${view.checkpoint2 ? '' : ' selected'}>Checkpoint 1</option></select></label>
      <span class="muted">Settings: ${esc(view.config.presetName)}</span>
    </div>
    <h1>${title}</h1>
    <p class="muted">Run date ${esc(scored.runDate)} · "3 months of work" target date ${esc(scored.windowEnd)} · ${scored.workstreams.length} Workstreams in ${scored.areas.length} Areas.${view.checkpoint2 ? ' Checkpoint 1 results are scored from the same data as Checkpoint 2.' : ''}</p>
    <div class="disclaimer">The ${esc(view.config.initiativeName)} Workstream scope is being actively refined. It is possible the scope or name of a Workstream might change week over week or that an entire Workstream might disappear from the report as it falls out of scope.</div>
    ${scored.workstreams.length ? overview(scored, view) : "<p>No Workstreams in this report's issues. Check the JQL and the Workstream type in the settings.</p>"}
    ${sections}
    ${keyNotes.length ? `<div class="keys">${keyNotes.map((note) => `<div>${esc(note)}</div>`).join('')}</div>` : ''}
    ${scored.kpiAvailable ? '' : "<p class=\"keys\">KPI Target shows – : the app doesn't load the KPIs plugin's data yet, so it isn't scored.</p>"}
    <p class="keys">INTERNAL USE ONLY</p>
  </div>`;
}
