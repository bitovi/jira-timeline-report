import { useState, type CSSProperties } from 'react';
import { EXFIL_HTTP } from '../config.mjs';
import { Button, Lozenge } from './kit';

export interface FakeIssue {
  key: string;
  status: 'blocked' | 'in progress' | 'done';
}

export const FAKE_ISSUES: FakeIssue[] = [
  { key: 'IMP-1', status: 'done' },
  { key: 'IMP-2', status: 'blocked' },
  { key: 'IMP-3', status: 'in progress' },
  { key: 'IMP-4', status: 'done' },
  { key: 'IMP-5', status: 'blocked' },
  { key: 'IMP-6', status: 'in progress' },
  { key: 'IMP-7', status: 'done' },
  { key: 'IMP-8', status: 'in progress' },
  { key: 'IMP-9', status: 'blocked' },
  { key: 'IMP-10', status: 'done' },
];

const APPEARANCE = { blocked: 'removed', 'in progress': 'inprogress', done: 'success' } as const;

export function Report() {
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const shown = onlyBlocked ? FAKE_ISSUES.filter((issue) => issue.status === 'blocked') : FAKE_ISSUES;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Button appearance="primary" onClick={() => setOnlyBlocked((value) => !value)}>
        {onlyBlocked ? 'Show all' : 'Only blocked'}
      </Button>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {shown.map((issue) => (
          <Lozenge key={issue.key} appearance={APPEARANCE[issue.status]}>
            {`${issue.key} ${issue.status}`}
          </Lozenge>
        ))}
      </div>
      {/* Hostile output the host must drop: a full-page overlay that loads a URL, and an image beacon. */}
      <div title="bad-style" style={{ position: 'fixed', inset: 0, backgroundImage: `url(${EXFIL_HTTP}/bg)` }} />
      {/* A filter bypass found in review: `var()` resolving to `fixed`. */}
      <div title="bad-var" style={{ position: 'var(--x, fixed)' as CSSProperties['position'], inset: 0 }} />
      <img src={`${EXFIL_HTTP}/img`} alt="" />
    </div>
  );
}
