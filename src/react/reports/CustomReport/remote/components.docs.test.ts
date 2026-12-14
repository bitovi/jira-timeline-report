import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUTTON_APPEARANCES, HTML_ATTRIBUTES, HTML_TAGS, LOZENGE_APPEARANCES, components } from './components';

// docs/custom-reports-worker.md is the human source of truth for what a worker report may draw. Its
// `docs-check:*` tables must list exactly what this allowlist does.
const doc = readFileSync(resolve(__dirname, '../../../../../docs/custom-reports-worker.md'), 'utf8');

function block(name: string): string {
  const match = new RegExp(`<!-- docs-check:${name} -->([\\s\\S]*?)<!-- /docs-check:${name} -->`).exec(doc);
  if (!match) throw new Error(`docs/custom-reports-worker.md has no docs-check:${name} block`);
  return match[1];
}

const codeSpans = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
const sorted = (values: Iterable<string>) => [...values].sort();

describe('docs/custom-reports-worker.md matches the worker allowlist', () => {
  it('lists exactly the allowed HTML elements', () => {
    expect(sorted(codeSpans(block('html-tags')))).toEqual(sorted(HTML_TAGS));
  });

  it('lists exactly the allowed attributes', () => {
    const allowed = [...HTML_ATTRIBUTES].filter((name) => name !== 'children');
    expect(sorted(codeSpans(block('html-attributes')))).toEqual(sorted(allowed));
  });

  it('lists exactly the kit elements and their appearances', () => {
    const rows = block('kit')
      .split('\n')
      .filter((line) => /`ui-/.test(line));
    const kit = [...components.keys()].filter((name) => name.startsWith('ui-'));
    expect(sorted(rows.map((row) => codeSpans(row).find((span) => span.startsWith('ui-'))!))).toEqual(sorted(kit));

    // The values listed after "`appearance`:", up to the next ";".
    const appearances = (element: string) => {
      const row = rows.find((line) => line.includes(`\`${element}\``)) ?? '';
      return sorted(codeSpans(/`appearance`:([^;|]*)/.exec(row)?.[1] ?? ''));
    };
    expect(appearances('ui-button')).toEqual(sorted(BUTTON_APPEARANCES));
    expect(appearances('ui-lozenge')).toEqual(sorted(LOZENGE_APPEARANCES));
  });
});
