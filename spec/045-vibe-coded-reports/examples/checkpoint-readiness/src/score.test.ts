/**
 * REQUIREMENTS.md §13 acceptance tests (the ones that apply to a live report: 26–28 are about the file pipeline),
 * plus the §7 content rules. Numbers in test names are the §13 rows.
 */
import { describe, expect, it } from 'vitest';

import { checkSection, splitSections, type AdfNode } from './adf';
import { REQUIREMENTS_DEFAULTS as BASE, fieldsUsed, type CheckpointConfig } from './config';
import { score, type Issue } from './score';
import reportConfig from '../report.config.json';

const RUN = '2026-12-18';
const config: CheckpointConfig = { ...BASE, windowEnd: '2027-03-31' };

const para = (text: string, marks?: AdfNode['marks']): AdfNode => ({
  type: 'paragraph',
  content: text ? [{ type: 'text', text, ...(marks ? { marks } : {}) }] : [],
});
const heading = (text: string): AdfNode => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text }],
});
const doc = (sections: Record<string, (AdfNode | string)[]>): AdfNode => ({
  type: 'doc',
  content: Object.entries(sections).flatMap(([name, nodes]) => [
    heading(name),
    ...nodes.map((node) => (typeof node === 'string' ? para(node) : node)),
  ]),
});
const LONG = 'This section has plenty of real words written by a person about the planned work and its scope today.';

const person = (displayName: string) => ({ displayName });
const type = (name: string) => ({ name });

const workstreamDetails = (overrides: Record<string, (AdfNode | string)[]> = {}) =>
  doc({ Problem: [LONG], Opportunity: [LONG], Solution: [LONG], 'Out of Scope': [LONG], ...overrides });
const incrementDetails = (overrides: Record<string, (AdfNode | string)[]> = {}) =>
  doc({
    Problem: [LONG],
    Solution: [LONG],
    'Out of Scope': [LONG],
    'Teams and People': [LONG],
    'Non-Functional Requirements': ['None identified'],
    Considerations: [LONG],
    ...overrides,
  });

function workstream(key: string, fields: Record<string, any> = {}): Issue {
  return {
    key,
    fields: {
      Summary: `Workstream ${key}`,
      Status: { name: 'Approved' },
      'Issue Type': type('Workstream'),
      Parent: { key: 'OUT-1', fields: { issuetype: type('Outcome') } },
      Assignee: person('Ann'),
      'Tech Lead': person('Tom'),
      'Executive Sponsor': person('Eve'),
      Description: doc({ Overview: [LONG] }),
      Labels: [],
      'Target start': '2026-10-01',
      'Target end': '2027-06-30',
      'Workstream Details': workstreamDetails(),
      ...fields,
    },
  };
}

function increment(
  key: string,
  parent: string,
  fields: Record<string, any> = {},
  properties?: Record<string, any>,
): Issue {
  return {
    key,
    fields: {
      Summary: `Increment ${key}`,
      Status: { name: 'Validated' },
      'Issue Type': type('Increment'),
      Parent: { key: parent, fields: { issuetype: type('Workstream') } },
      Assignee: person('Ann'),
      'Tech Lead': person('Tom'),
      Labels: [],
      'Target start': '2026-12-01',
      'Target end': '2027-04-15',
      'Increment Details': incrementDetails(),
      ...fields,
    },
    properties,
  };
}

const milestone = (key: string, parent: string, fields: Record<string, any> = {}) =>
  increment(key, parent, { 'Issue Type': type('Milestone'), ...fields });

function epic(key: string, parent: string, fields: Record<string, any> = {}): Issue {
  return {
    key,
    fields: {
      Summary: `Epic ${key}`,
      Status: { name: 'To Do' },
      'Issue Type': type('Epic'),
      Parent: { key: parent },
      Assignee: person('Ann'),
      Team: { name: 'Blue' },
      'Start date': '2027-01-01',
      'Due date': '2027-02-01',
      'Story points': 5,
      'Story points median': 5,
      'Story points confidence': 50,
      'Linked Issues': [],
      ...fields,
    },
  };
}

const KPI = {
  kpis: { assignments: [{ kpiId: 'k1', target: 5, timing: { due: { mode: 'absolute', absolute: '2027-06-01' } } }] },
};
const run = (issues: Issue[], overrides: Partial<CheckpointConfig> = {}, kpi = true) =>
  score(issues, { ...config, ...overrides }, RUN, kpi);
const only = (issues: Issue[], overrides?: Partial<CheckpointConfig>, kpi?: boolean) =>
  run(issues, overrides, kpi).workstreams[0];

const sectionOf = (nodes: (AdfNode | string)[], optional = false) =>
  checkSection(splitSections(doc({ Problem: nodes })).get('problem'), {
    optional,
    helpText: config.helpText,
    exampleRows: config.exampleRows,
  });

describe('content rules (§7)', () => {
  it('1: a section with only help text, in any formatting, is empty', () => {
    const help = para('What problem are you trying to solve, and for whom?', [{ type: 'em' }]);
    expect(sectionOf([help])).toMatchObject({ ok: false, why: 'Empty / template only' });
  });

  it('2: real text next to help text passes, with help_left', () => {
    expect(sectionOf(['What problem are you trying to solve, and for whom?', LONG])).toMatchObject({
      ok: true,
      helpLeft: true,
    });
  });

  it.each(['TBD', 'N/A', 'None'])('3: "%s" in a required section is a placeholder', (text) => {
    expect(sectionOf([text])).toMatchObject({ ok: false });
  });

  it('4: "None identified" passes in an optional section', () => {
    expect(sectionOf(['None identified'], true)).toMatchObject({ ok: true, why: 'Explicitly none' });
  });

  it('5: two words of real text pass, as brief', () => {
    expect(sectionOf(['Ship it'])).toMatchObject({ ok: true, brief: true });
  });

  it('6: a link alone passes, not brief', () => {
    const linkOnly = para('spec', [{ type: 'link' }]);
    expect(sectionOf([linkOnly])).toMatchObject({ ok: true, brief: false });
    expect(sectionOf([{ type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'x' } }] }])).toMatchObject({
      ok: true,
      brief: false,
    });
  });

  it('6: a filled table cell passes; header and (example) rows do not count', () => {
    const cell = (cellType: string, text: string): AdfNode => ({ type: cellType, content: [para(text)] });
    const table: AdfNode = {
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'KPI'), cell('tableHeader', 'Target')] },
        { type: 'tableRow', content: [cell('tableCell', 'NPS (example)'), cell('tableCell', '8')] },
      ],
    };
    expect(sectionOf([table])).toMatchObject({ ok: false });
    table.content!.push({ type: 'tableRow', content: [cell('tableCell', 'Conversion'), cell('tableCell', '')] });
    expect(sectionOf([table])).toMatchObject({ ok: true, brief: false });
  });

  it('7: a deleted heading fails as "Heading removed"', () => {
    const ws = only([
      workstream('W-1', { 'Workstream Details': doc({ Problem: [LONG], Opportunity: [LONG], Solution: [LONG] }) }),
    ]);
    expect(ws.checks.W10).toMatchObject({ ok: false, why: 'Heading removed' });
    expect(ws.check2.why).toBe('Missing: Out of Scope');
  });

  it('skips the template panel and dividers, and merges repeated headings', () => {
    const sections = splitSections({
      type: 'doc',
      content: [
        para('before any heading'),
        heading('Problem'),
        para('one'),
        { type: 'rule' },
        { type: 'panel', content: [para('About fields and workflow')] },
        heading(' problem '),
        para('two'),
      ],
    });
    expect([...sections.keys()]).toEqual(['problem']);
    expect(sections.get('problem')!.map((node) => node.content?.[0]?.text)).toEqual(['one', 'two']);
  });
});

describe('Checkpoint 1 (§6, §8, §9)', () => {
  it('passes a complete, approved Workstream with a defined in-window Increment that reaches the window end', () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', {}, KPI)]);
    expect([ws.check1.ok, ws.check2.ok, ws.check3.ok, ws.check4.ok]).toEqual([true, true, true, true]);
    expect(ws.check4.why).toBe('All 1 in-window Increments defined.');
  });

  it('8: Target End = Target Start fails Dates', () => {
    const ws = only([
      workstream('W-1'),
      increment('I-1', 'W-1', { 'Target start': '2027-01-01', 'Target end': '2027-01-01' }, KPI),
    ]);
    expect(ws.children[0].checks.I10).toMatchObject({ ok: false, why: 'End not after start' });
  });

  it('9: only Target End on or after the run date is in the window, but never defined', () => {
    const ws = only([
      workstream('W-1'),
      increment('I-1', 'W-1', { 'Target start': null, 'Target end': '2027-01-10' }, KPI),
    ]);
    expect(ws.children[0]).toMatchObject({ inWindow: true, defined: false });
    expect(ws.children[0].checks.I10.why).toBe('Missing target start');
  });

  it('10: no Target dates is not in the window', () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', { 'Target start': null, 'Target end': null }, KPI)]);
    expect(ws.children[0]).toMatchObject({ inWindow: false, graded: false });
  });

  it('11: a KPI without both a target and a due date fails', () => {
    const incomplete = { kpis: { assignments: [{ kpiId: 'k1', target: 5, timing: { due: null } }] } };
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', {}, incomplete)]);
    expect(ws.children[0].checks.I11).toMatchObject({ ok: false, why: 'KPI incomplete (missing target/timing)' });
    expect(only([workstream('W-1'), increment('I-1', 'W-1')]).children[0].checks.I11.why).toBe('No KPI assigned');
  });

  it("doesn't score KPIs the app can't load", () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1')], {}, false);
    expect(ws.children[0].checks.I11).toMatchObject({ unavailable: true });
    expect(ws.children[0].defined).toBe(true);
  });

  it('12: an in-window Increment in Refined is pre-validated: not shown or graded', () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', { Status: { name: 'Refined' } }, KPI)]);
    expect(ws.children[0]).toMatchObject({ preValidated: true, graded: false });
  });

  it('13: the out-of-scope label drops an Increment and its epics', () => {
    const ws = only([
      workstream('W-1'),
      increment('I-1', 'W-1', { Labels: [config.outOfScopeLabel] }, KPI),
      epic('E-1', 'I-1'),
    ]);
    expect(ws.children[0]).toMatchObject({ outOfScope: true, skipped: true, graded: false });
    expect(ws.children[0].epics).toBeUndefined();
  });

  it('14: all in-window work pre-validated fails Checks 3 and 4 with the "No work" texts', () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', { Status: { name: 'Proposed' } }, KPI)]);
    expect(ws.check3).toMatchObject({ ok: false });
    expect(ws.check3.why).toMatch(/^No work scheduled in the next 3 months/);
    expect(ws.check4.why).toBe('No work in the next 3 months.');
  });

  it('15: only defined Milestones in the window, a defined Increment after it: Check 4 passes and names it', () => {
    const ws = only([
      workstream('W-1'),
      milestone('M-1', 'W-1', { 'Target start': '2027-01-01', 'Target end': '2027-03-31' }),
      increment('I-9', 'W-1', { 'Target start': '2027-05-01', 'Target end': '2027-08-01' }, KPI),
    ]);
    expect(ws.check4).toMatchObject({ ok: true, definedIncrement: 'I-9' });
    expect(ws.check4.why).toBe('Milestones only in the window (1, all defined); defined Increment: I-9.');
  });

  it('16: only defined Milestones and no defined Increment anywhere fails', () => {
    const ws = only([workstream('W-1'), milestone('M-1', 'W-1')]);
    expect(ws.check4.ok).toBe(false);
    expect(ws.check4.why).toBe('Milestones only in the window and no fully defined Increment.');
  });

  it('groups undefined Milestones by what they miss', () => {
    const ws = only([
      workstream('W-1'),
      increment('I-1', 'W-1', {}, KPI),
      milestone('M-1', 'W-1', { 'Increment Details': incrementDetails({ Solution: ['TBD'] }) }),
      milestone('M-2', 'W-1', { 'Increment Details': incrementDetails({ Solution: ['TBD'] }), 'Target end': null }),
    ]);
    expect(ws.check4.why).toBe(
      '2 of 2 in-window Milestones not defined (missing Solution: M-1; missing Solution & Target dates: M-2); defined Increment: I-1.',
    );
  });

  it('17: an exempt Workstream short of the window end, all defined: Y* for Checks 3 and 4', () => {
    const ws = only([
      workstream('W-1', { Labels: [config.exemptLabel] }),
      increment('I-1', 'W-1', { 'Target end': '2027-01-31' }, KPI),
    ]);
    expect(ws.check3).toMatchObject({ ok: true, starred: true });
    expect(ws.check4).toMatchObject({ ok: true, starred: true });
  });

  it('18: an exempt Workstream with no in-window work: Check 3 Y*, Check 4 fails', () => {
    const ws = only([workstream('W-1', { Labels: [config.exemptLabel] })]);
    expect(ws.check3).toMatchObject({ ok: true, starred: true });
    expect(ws.check4.ok).toBe(false);
    expect(ws.check4.why).toBe('No work in the next 3 months (exempt from full 3-month coverage).');
  });

  it('19: a Workstream in Review with every field complete is "ready for review"', () => {
    expect(only([workstream('W-1', { Status: { name: 'Review' } })]).check1.why).toBe(
      'Not approved; ready for review, awaiting approval',
    );
    expect(only([workstream('W-1', { Status: { name: 'review' }, Assignee: null })]).check1.why).toBe(
      'Not approved; ensure Workstream fields are completed',
    );
  });

  it('20: Done and Canceled Workstreams are dropped and listed', () => {
    const scored = run([
      workstream('W-1', { Status: { name: 'Done' } }),
      workstream('W-2', { Status: { name: 'Cancelled' } }),
    ]);
    expect(scored.workstreams).toEqual([]);
    expect(scored.keys).toMatchObject({ done: ['W-1'], canceled: ['W-2'] });
  });

  it('measures Check 3 from the furthest in-window end', () => {
    const ws = only([workstream('W-1'), increment('I-1', 'W-1', { 'Target end': '2027-02-28' }, KPI)]);
    expect(ws.check3).toMatchObject({ ok: false, horizon: '2027-02-28', missingDays: 31, totalDays: 103 });
    expect(ws.check3.why).toBe('Scheduled through 2027-02-28 — 31 of 103 days (~1.0 mo) short of 2027-03-31.');
  });

  it('lists every missing Workstream field in Check 2', () => {
    const ws = only([
      workstream('W-1', {
        Assignee: null,
        'Executive Sponsor': null,
        Parent: { key: 'X-1', fields: { issuetype: type('Initiative') } },
        'Target end': null,
        Description: doc({}),
      }),
    ]);
    expect(ws.check2.why).toBe(
      'Missing: Assignee, Exec Sponsor, Description, Parent Outcome (parent is Initiative), Target End',
    );
  });

  it('puts Workstreams in their Areas, in the configured order, with the rest under "Unassigned Area"', () => {
    const scored = run([workstream('W-1'), workstream('W-2'), workstream('W-3')], {
      areas: [{ area: 'North', executive: 'Ned', workstreams: ['W-2', 'W-1'] }],
    });
    expect(scored.areas.map((area) => [area.area, area.workstreams.map((ws) => ws.key)])).toEqual([
      ['North', ['W-2', 'W-1']],
      ['Unassigned Area', ['W-3']],
    ]);
    expect(scored.keys.unmappedArea).toEqual(['W-3']);
  });
});

describe('Checkpoint 2 (§11)', () => {
  const base = (epics: Issue[]) => only([workstream('W-1'), increment('I-1', 'W-1', {}, KPI), ...epics]);

  it('passes complete epics', () => {
    const ws = base([epic('E-1', 'I-1')]);
    expect([ws.check5.ok, ws.check6.ok, ws.check7.ok]).toEqual([true, true, true]);
    expect(ws.check5.why).toBe('All 1 in-window epics assigned.');
  });

  it('21: an item whose epics are all Done has no epics', () => {
    const ws = base([epic('E-1', 'I-1', { Status: { name: 'Done' } })]);
    expect(ws.children[0].epics).toMatchObject({ noEpics: true, done: 1 });
    expect(ws.check5.ok).toBe(false);
    expect(ws.check6.why).toBe('1 of 1 in-window Increments/Milestones have no epics.');
  });

  it('22: only Not Ready epics is no epics', () => {
    const ws = base([epic('E-1', 'I-1', { Status: { name: 'Not Ready' } })]);
    expect(ws.children[0].epics).toMatchObject({ noEpics: true });
    expect(ws.children[0].epics!.notReady).toHaveLength(1);
  });

  it('23: a Blocks link on a Not Ready epic counts as dependency mapping', () => {
    const link = { id: '77', type: { name: 'Blocks' }, outwardIssue: { key: 'Z-1' } };
    const ws = base([
      epic('E-1', 'I-1'),
      epic('E-2', 'I-1', { Status: { name: 'Not Ready' }, 'Linked Issues': [link] }),
    ]);
    expect(ws.dep).toMatchObject({ ok: true, links: 1, epicsLinked: 1, epicsTotal: 2 });
    expect(ws.dep.why).toBe('Epic dependency mapping exists (1 Blocks link across 1 of 2 in-window epics).');
  });

  it('24: epics complete except Story Points pass 5 and 6, and fail only the informational 7', () => {
    const ws = base([epic('E-1', 'I-1', { 'Story points': null })]);
    expect([ws.check5.ok, ws.check6.ok, ws.check7.ok]).toEqual([true, true, false]);
    expect(ws.children[0].epics!.complete).toBe(1);
  });

  it('25: Due = Start fails Check 6', () => {
    const ws = base([epic('E-1', 'I-1', { 'Start date': '2027-01-01', 'Due date': '2027-01-01' })]);
    expect(ws.check6.ok).toBe(false);
    expect(ws.children[0].epics!.reviewed[0].gaps.SCHEDULED).toEqual(['Due date not after Start date']);
  });

  it('counts a link between two in-scope epics once', () => {
    const link = { id: '9', type: { name: 'blocks' } };
    const ws = base([epic('E-1', 'I-1', { 'Linked Issues': [link] }), epic('E-2', 'I-1', { 'Linked Issues': [link] })]);
    expect(ws.dep).toMatchObject({ links: 1, epicsLinked: 2 });
  });

  it('reads a Team given as a plain value', () => {
    expect(base([epic('E-1', 'I-1', { Team: 'Blue' })]).check5.ok).toBe(true);
    expect(base([epic('E-1', 'I-1', { Team: null })]).check5.ok).toBe(false);
  });
});

describe('report.config.json', () => {
  it('asks the app for every field the scoring reads', () => {
    for (const field of fieldsUsed(BASE)) expect(reportConfig.fields).toContain(field);
  });
});
