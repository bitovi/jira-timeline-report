import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLOCKED_ATTRIBUTES, BLOCKED_ELEMENTS } from './blocklist';
import { FORWARDED_EVENTS } from './protocol';

// docs/custom-reports-worker.md is the human source of truth for what a worker report may draw. Its
// `docs-check:*` blocks must list exactly what the frame does.
const doc = readFileSync(resolve(__dirname, '../../../docs/custom-reports-worker.md'), 'utf8');

function block(name: string): string {
  const match = new RegExp(`<!-- docs-check:${name} -->([\\s\\S]*?)<!-- /docs-check:${name} -->`).exec(doc);
  if (!match) throw new Error(`docs/custom-reports-worker.md has no docs-check:${name} block`);
  return match[1];
}

const codeSpans = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
const sorted = (values: Iterable<string>) => [...values].sort();

describe('docs/custom-reports-worker.md matches the report frame', () => {
  it('lists exactly the dropped elements', () => {
    expect(sorted(codeSpans(block('blocked-elements')))).toEqual(sorted(BLOCKED_ELEMENTS));
  });

  it('lists exactly the dropped attributes', () => {
    const listed = block('blocked-attributes')
      .split('\n')
      .flatMap((line) => codeSpans(line.split('|')[1] ?? ''));
    expect(sorted(listed)).toEqual(sorted(BLOCKED_ATTRIBUTES));
  });

  it('lists exactly the forwarded event types', () => {
    expect(sorted(codeSpans(block('forwarded-events')))).toEqual(sorted(FORWARDED_EVENTS));
  });
});
