import { describe, expect, it } from 'vitest';
import { buildChildMismatchNote, describeChildMismatch } from './childMismatch';
import type { ChildMismatch } from '../types';

const story = (key: string, state: 'done' | 'inprogress' | 'todo') => ({ key, summary: key, type: 'Story', state });

describe('describeChildMismatch', () => {
  it('explains a To Do parent with started children', () => {
    const mismatch: ChildMismatch = {
      own: 'todo',
      children: 'inprogress',
      issues: [story('S-1', 'inprogress'), story('S-2', 'inprogress')],
    };
    expect(describeChildMismatch('Epic', mismatch)).toEqual({
      message: 'This epic is To Do, but 2 of its stories are In Progress:',
      showList: true,
    });
  });

  it('says "started" when some of the listed children are Done (scenario 10)', () => {
    const mismatch: ChildMismatch = { own: 'todo', children: 'inprogress', issues: [story('S-1', 'done')] };
    expect(describeChildMismatch('Epic', mismatch).message).toBe(
      'This epic is To Do, but 1 of its stories has started:',
    );
  });

  it('explains a Done parent with open children', () => {
    const mismatch: ChildMismatch = { own: 'done', children: 'inprogress', issues: [story('S-1', 'inprogress')] };
    expect(describeChildMismatch('Epic', mismatch)).toEqual({
      message: 'This epic is Done, but 1 story is still open:',
      showList: true,
    });
  });

  it('explains a parent whose children are all Done, without a list', () => {
    const mismatch: ChildMismatch = { own: 'inprogress', children: 'done', issues: [story('S-1', 'done')] };
    expect(describeChildMismatch('Epic', mismatch)).toEqual({
      message: 'This epic is In Progress, but all its stories are Done.',
      showList: false,
    });
  });

  it('falls back to "child issues" for mixed child types', () => {
    const mismatch: ChildMismatch = {
      own: 'done',
      children: 'todo',
      issues: [story('S-1', 'todo'), { ...story('B-1', 'todo'), type: 'Bug' }],
    };
    expect(describeChildMismatch('Epic', mismatch).message).toBe(
      'This epic is Done, but 2 child issues are still open:',
    );
  });

  it('builds a hover note listing up to five children', () => {
    const issues = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'S-7'].map((key) => story(key, 'inprogress'));
    const note = buildChildMismatchNote('Epic', { own: 'done', children: 'inprogress', issues });
    expect(note.message).toBe('This epic is Done, but 7 stories are still open:');
    expect(note.items).toEqual(['S-1 S-1', 'S-2 S-2', 'S-3 S-3', 'S-4 S-4', 'S-5 S-5']);
    expect(note.more).toBe(2);
  });
});
