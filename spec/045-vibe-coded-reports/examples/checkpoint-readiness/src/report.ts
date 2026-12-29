/**
 * Checkpoint Readiness (REQUIREMENTS.md, spec/045 Phase 3): scores Workstreams against planning Checkpoints 1 and 2
 * and draws the report, from the issues the saved report's JQL loads (with "Load all children" on, so Increments,
 * Milestones and Epics arrive with their Workstreams). Read-only by construction: a worker report has no network.
 */
import { presetFor } from './config';
import { render } from './render';
import { score, type Issue } from './score';

const { root, onIssues } = reportSdk.connectReport();
root.innerHTML = '<p style="font: 13px Helvetica, Arial, sans-serif">Scoring…</p>';

let checkpoint2 = true;
let latest: { issues: RawIssue[]; context: ReportContext } | undefined;

const localDate = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function draw() {
  if (!latest) return;
  const config = presetFor(latest.context.baseUrl);
  const scored = score(latest.issues as Issue[], config, localDate());
  root.innerHTML = render(scored, { checkpoint2, config, baseUrl: latest.context.baseUrl });
}

// One listener on the root: the view switch is redrawn with everything else.
root.addEventListener('change', (event) => {
  const target = event.target as HTMLSelectElement;
  if (target?.id !== 'view') return;
  checkpoint2 = target.value === '2';
  draw();
});

onIssues((issues, context) => {
  latest = { issues, context };
  draw();
});
