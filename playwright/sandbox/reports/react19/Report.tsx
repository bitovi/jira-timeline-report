/**
 * A React 19 worker report for the sandbox tests (spec/045 § 0 rows 11 and 13). React is bundled into the report;
 * the app never injects it. React listens on the root for every event, so this checks that forwarded events
 * bubble to React's root listener, and that controlled inputs, a checkbox and a <select> round-trip.
 *
 * Built by playwright/sandbox/global-setup.ts with scripts/custom-reports/build-worker-report.mjs.
 */
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

type Issue = { key: string; fields: { Summary?: string } };
declare const reportSdk: {
  connectReport(): { root: Element; onIssues(listener: (issues: Issue[]) => void): () => void };
};

const { root, onIssues } = reportSdk.connectReport();

function Report() {
  const [issues, setIssues] = useState<Issue[]>();
  const [clicks, setClicks] = useState(0);
  const [text, setText] = useState('');
  const [choice, setChoice] = useState('b');
  const [checked, setChecked] = useState(false);
  const [keys, setKeys] = useState('');
  const [hover, setHover] = useState('none');

  useEffect(
    () =>
      onIssues((next) => {
        setIssues(next);
      }),
    [],
  );

  return (
    <div>
      <p>React {React.version}</p>
      <div
        onPointerEnter={() => setHover('pointer in')}
        onPointerLeave={() => setHover('pointer out')}
        style={{ padding: 8, background: '#eef' }}
      >
        Hover target <span onMouseEnter={() => setHover('mouse in child')}>child</span>
      </div>
      <p>Hover: {hover}</p>
      <button type="button" onClick={() => setClicks((count) => count + 1)}>
        Clicked {clicks} times
      </button>
      <label>
        Name <input value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(e) => setKeys(e.key)} />
      </label>
      <p>Typed: {text}</p>
      <p>Last key: {keys}</p>
      <button type="button" onClick={() => setText('')}>
        Clear
      </button>
      <label>
        Pick
        <select value={choice} onChange={(event) => setChoice(event.target.value)}>
          <option value="a">A</option>
          <option value="b">B</option>
          <option value="c">C</option>
        </select>
      </label>
      <p>Picked: {choice}</p>
      <label>
        <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} /> Done only
      </label>
      <p>Checked: {String(checked)}</p>
      {issues ? (
        <ul>
          {issues.map((issue) => (
            <li key={issue.key}>
              {issue.key}: {issue.fields.Summary}
            </li>
          ))}
        </ul>
      ) : (
        <p>Loading…</p>
      )}
    </div>
  );
}

createRoot(root).render(<Report />);
