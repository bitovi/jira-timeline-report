import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TimelineBar } from './TimelineBar';
import { makeIssue } from '../../fixtures';
import { ColorByProvider, type ColorBy } from '../../../../shared/timeline/helpers';
import type { AxisRange } from '../../types';

const range: AxisRange = { firstDay: new Date('2025-01-01'), lastDay: new Date('2025-03-31') };

describe('TimelineBar', () => {
  it('renders an empty-set circle when the issue has no dates', () => {
    const issue = makeIssue({ key: 'A' });
    render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={false}
        workTypesWithWork={[]}
      />,
    );
    expect(screen.getByTestId('status-circle').querySelector('img')).toBeInTheDocument();
  });

  it('renders a past-due circle when the work is entirely before firstDay', () => {
    const issue = makeIssue({ key: 'A', start: new Date('2024-10-01'), due: new Date('2024-11-01') });
    render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={false}
        workTypesWithWork={[]}
      />,
    );
    const circle = screen.getByTestId('status-circle');
    expect(circle).toHaveTextContent('←');
  });

  it('renders a current bar for a normal in-range issue', () => {
    const issue = makeIssue({ key: 'A', start: new Date('2025-01-10'), due: new Date('2025-01-20') });
    const { container } = render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={false}
        workTypesWithWork={[]}
      />,
    );
    expect(container.querySelector('.identifier-current-time')).toBeInTheDocument();
  });

  it('renders a shadow bar when the last period differs from the current period', () => {
    const issue = makeIssue({
      key: 'A',
      start: new Date('2025-01-10'),
      due: new Date('2025-01-20'),
      lastPeriod: { start: new Date('2025-01-05'), due: new Date('2025-01-15') },
    });
    render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={false}
        workTypesWithWork={[]}
      />,
    );
    expect(screen.getByTestId('shadow-bar')).toBeInTheDocument();
  });

  it('renders an empty-set-past circle when the last period lost its dates', () => {
    const issue = makeIssue({ key: 'A', start: new Date('2025-01-10'), due: new Date('2025-01-20') });
    // simulate a lastPeriod with no dates
    issue.rollupStatuses.rollup.lastPeriod = { start: null, due: null };
    render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={false}
        workTypesWithWork={[]}
      />,
    );
    const circle = screen.getByTestId('status-circle');
    expect(circle).toHaveTextContent('∅');
  });

  it('renders one bar per work type with work in breakdown mode', () => {
    const issue = makeIssue({
      key: 'A',
      start: new Date('2025-01-10'),
      due: new Date('2025-01-20'),
      workTypeRollups: {
        dev: { status: 'complete', start: new Date('2025-01-10'), due: new Date('2025-01-15'), issueKeys: ['DEV-1'] },
        qa: { status: 'ontrack', start: new Date('2025-01-16'), due: new Date('2025-01-20'), issueKeys: ['QA-1'] },
      },
    });
    const { container } = render(
      <TimelineBar
        issue={issue}
        range={range}
        roundTo="day"
        isDense={false}
        isBreakdown={true}
        workTypesWithWork={[
          { type: 'design', hasWork: false },
          { type: 'dev', hasWork: true },
          { type: 'qa', hasWork: true },
          { type: 'uat', hasWork: false },
        ]}
      />,
    );
    expect(container.querySelector('.dev_time')).toBeInTheDocument();
    expect(container.querySelector('.qa_time')).toBeInTheDocument();
    expect(container.querySelector('.uat_time')).not.toBeInTheDocument();
  });

  describe('Color by', () => {
    const striped = makeIssue({
      key: 'E',
      status: 'notstarted',
      jiraColor: 'notstarted',
      start: new Date('2025-02-01'),
      due: new Date('2025-03-01'),
      childMismatch: { own: 'todo', children: 'inprogress', issues: [] },
    });
    const renderBar = (issue: ReturnType<typeof makeIssue>, colorBy: ColorBy, isBreakdown = false) =>
      render(
        <ColorByProvider colorBy={colorBy}>
          <TimelineBar
            issue={issue}
            range={range}
            roundTo="day"
            isDense={false}
            isBreakdown={isBreakdown}
            workTypesWithWork={[{ type: 'dev', hasWork: true }]}
          />
        </ColorByProvider>,
      );

    it('draws status in Dates mode and jiraColor in Jira mode', () => {
      const issue = makeIssue({
        key: 'A',
        status: 'complete',
        jiraColor: 'ontrack',
        start: new Date('2025-01-10'),
        due: new Date('2025-02-01'),
      });
      const { container, unmount } = renderBar(issue, 'dates');
      expect(container.querySelector('.identifier-current-time')).toHaveClass('color-text-and-bg-complete');
      unmount();
      expect(renderBar(issue, 'jira').container.querySelector('.identifier-current-time')).toHaveClass(
        'color-text-and-bg-ontrack',
      );
    });

    it('stripes a disagreeing bar in Jira mode only', () => {
      const { container, unmount } = renderBar(striped, 'dates');
      expect(container.querySelector('.status-mismatch')).toBeNull();
      unmount();
      const bar = renderBar(striped, 'jira').container.querySelector('.identifier-current-time') as HTMLElement;
      expect(bar).toHaveClass('status-mismatch');
      expect(bar.style.getPropertyValue('--mismatch-children-color')).toBe('var(--ontrack-color)');
    });

    it('stripes the past-due circle with the thin pattern', () => {
      renderBar(
        {
          ...striped,
          rollupStatuses: {
            ...striped.rollupStatuses,
            rollup: { ...striped.rollupStatuses.rollup, start: new Date('2024-10-01'), due: new Date('2024-11-01') },
          },
        },
        'jira',
      );
      expect(screen.getByTestId('status-circle')).toHaveClass('status-mismatch-thin');
    });

    it('explains the stripes in the hover tooltip in Jira mode', async () => {
      const issue = makeIssue({
        key: 'E',
        type: 'Epic',
        jiraColor: 'complete',
        start: new Date('2025-02-01'),
        due: new Date('2025-03-01'),
        childMismatch: {
          own: 'done',
          children: 'inprogress',
          issues: [{ key: 'S-1', summary: 'Payment form', type: 'Story', state: 'inprogress' }],
        },
      });
      const { container } = renderBar(issue, 'jira');
      fireEvent.mouseEnter(container.querySelector('.identifier-current-time')!.parentElement!);
      expect(await screen.findByTestId('dates-tooltip-note')).toHaveTextContent(
        'This epic is Done, but 1 story is still open:S-1 Payment form',
      );
    });

    it('colors the undated marker in Jira mode only', () => {
      const undated = makeIssue({ key: 'U', status: 'unknown', jiraColor: 'blocked' });
      const { unmount } = renderBar(undated, 'dates');
      expect(screen.getByTestId('status-circle')).toHaveClass('color-text-and-bg-notstarted');
      unmount();
      renderBar(undated, 'jira');
      expect(screen.getByTestId('status-circle')).toHaveClass('color-text-and-bg-blocked');
    });

    it('colors lanes by jiraColor without stripes', () => {
      const issue = makeIssue({
        key: 'A',
        start: new Date('2025-01-10'),
        due: new Date('2025-02-01'),
        childMismatch: { own: 'todo', children: 'inprogress', issues: [] },
        workTypeRollups: {
          dev: {
            status: 'complete',
            jiraColor: 'ontrack',
            start: new Date('2025-01-10'),
            due: new Date('2025-02-01'),
            issueKeys: ['D-1'],
          },
        },
      });
      const { container } = renderBar(issue, 'jira', true);
      expect(container.querySelector('.dev_time')).toHaveClass('color-text-and-bg-ontrack');
      expect(container.querySelector('.status-mismatch, .status-mismatch-thin')).toBeNull();
    });
  });
});
