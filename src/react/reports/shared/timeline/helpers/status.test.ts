import { describe, test, expect } from 'vitest';
import { getDrawnStatus, getStatusColorClass, getStatusLabel, getStripeStyle } from './status';

describe('getStatusColorClass', () => {
  test('known statuses map to their color class', () => {
    expect(getStatusColorClass('complete')).toBe('color-text-and-bg-complete');
    expect(getStatusColorClass('ontrack')).toBe('color-text-and-bg-ontrack');
    expect(getStatusColorClass('behind')).toBe('color-text-and-bg-behind');
    expect(getStatusColorClass('blocked')).toBe('color-text-and-bg-blocked');
  });

  test('unknown status falls back to unknown', () => {
    expect(getStatusColorClass('not-a-real-status')).toBe('color-text-and-bg-unknown');
  });

  test('historical last-period variants map through', () => {
    expect(getStatusColorClass('behind-last-period')).toBe('color-text-and-bg-behind-last-period');
    expect(getStatusColorClass('ahead-last-period')).toBe('color-text-and-bg-ahead-last-period');
  });
});

describe('getDrawnStatus', () => {
  const work = { status: 'complete', jiraColor: 'ontrack' };

  test('draws status in Dates mode and jiraColor in Jira mode', () => {
    expect(getDrawnStatus(work, 'dates')).toBe('complete');
    expect(getDrawnStatus(work, 'jira')).toBe('ontrack');
  });

  test('falls back to status, then unknown', () => {
    expect(getDrawnStatus({ status: 'behind' }, 'jira')).toBe('behind');
    expect(getDrawnStatus(undefined, 'jira')).toBe('unknown');
  });
});

describe('getStatusLabel', () => {
  test('names the three base colors per mode', () => {
    expect(['complete', 'ontrack', 'notstarted'].map((s) => getStatusLabel(s))).toEqual([
      'Complete',
      'On Track',
      'Not Started',
    ]);
    expect(['complete', 'ontrack', 'notstarted'].map((s) => getStatusLabel(s, 'jira'))).toEqual([
      'Done',
      'In Progress',
      'To Do',
    ]);
  });

  test('keeps the other labels in Jira mode', () => {
    expect(getStatusLabel('blocked', 'jira')).toBe('Blocked');
    expect(getStatusLabel('behind', 'jira')).toBe('Behind');
  });
});

describe('getStripeStyle', () => {
  const striped = { jiraColor: 'notstarted', childMismatch: { children: 'inprogress' as const } };

  test('alternates the bar color with the children color in Jira mode', () => {
    expect(getStripeStyle(striped, 'jira')).toEqual({
      className: 'status-mismatch',
      style: {
        '--mismatch-own-color': 'var(--notstarted-color)',
        '--mismatch-children-color': 'var(--ontrack-color)',
      },
    });
    expect(getStripeStyle(striped, 'jira', { thin: true })?.className).toBe('status-mismatch-thin');
  });

  test('stays solid in Dates mode, without a mismatch, and for any override color', () => {
    expect(getStripeStyle(striped, 'dates')).toBeNull();
    expect(getStripeStyle({ jiraColor: 'ontrack' }, 'jira')).toBeNull();
    expect(getStripeStyle({ ...striped, jiraColor: 'blocked' }, 'jira')).toBeNull();
    expect(getStripeStyle({ ...striped, jiraColor: 'warning' }, 'jira')).toBeNull();
    expect(getStripeStyle({ ...striped, jiraColor: 'behind' }, 'jira')).toBeNull();
    expect(getStripeStyle({ ...striped, jiraColor: 'ahead' }, 'jira')).toBeNull();
    expect(getStripeStyle({ ...striped, jiraColor: 'new' }, 'jira')).toBeNull();
  });
});
