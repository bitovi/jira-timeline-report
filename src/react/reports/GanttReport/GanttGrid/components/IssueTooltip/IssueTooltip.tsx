import React, { useState } from 'react';
import Popup, { type TriggerProps } from '@atlaskit/popup';
import type { ChildMismatch, IssueOrRelease, RollupStatus } from '../../types';
import { describeChildMismatch } from '../../helpers/childMismatch';
import { getDrawnStatus, useColorBy } from '../../../../shared/timeline/helpers';

const WORK_PARTS = ['rollup', 'dev', 'qa', 'uat'] as const;

function prettyDate(date?: Date | null): string {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' }).format(date);
}

function buildExploreUrl(issue: IssueOrRelease): string {
  const url = new URL(window.location.href);
  url.searchParams.set('jql', 'issue = ' + issue.key);
  url.searchParams.set('loadChildren', 'true');
  url.searchParams.set('childJQL', '');
  // The explore view is scoped to ONE issue's children. Reset the blocker expansion too, or it is
  // inherited from whatever the current URL carried and drags a whole upstream graph in with it.
  url.searchParams.set('loadBlockers', 'false');
  url.searchParams.set('blockerJQL', '');
  url.searchParams.delete('statusesToShow');
  url.searchParams.delete('statusesToRemove');
  url.searchParams.delete('releasesToShow');
  url.searchParams.delete('groupBy');
  return url.href;
}

const MAX_LISTED = 10;

const ChildMismatchMessage: React.FC<{ issueType?: string; mismatch: ChildMismatch }> = ({ issueType, mismatch }) => {
  const { message, showList } = describeChildMismatch(issueType, mismatch);
  const listed = mismatch.issues.slice(0, MAX_LISTED);
  const more = mismatch.issues.length - listed.length;
  return (
    <div className="p-2" data-testid="child-mismatch">
      <p>{message}</p>
      {showList && (
        <ul className="list-disc pl-5">
          {listed.map((child) => (
            <li key={child.key}>
              {child.url ? (
                <a href={child.url} target="_blank" rel="noreferrer" className="link">
                  {child.key}
                </a>
              ) : (
                child.key
              )}{' '}
              {child.summary}
            </li>
          ))}
          {more > 0 && <li>+{more} more</li>}
        </ul>
      )}
    </div>
  );
};

const WorkPartSection: React.FC<{ part: (typeof WORK_PARTS)[number]; data: RollupStatus }> = ({ part, data }) => {
  const colorBy = useColorBy();
  return (
    <div className="p-2">
      <div className="flex items-center gap-1">
        <span className={`color-text-and-bg-${getDrawnStatus(data, colorBy)} px-1`}>{part.toUpperCase()}</span>
        {data.status !== 'unknown' && (
          <span>
            {prettyDate(data.start)} - {prettyDate(data.due)}
          </span>
        )}
      </div>
      {part !== 'rollup' && data.statusFrom?.warning && (
        <div className="color-bg-warning">{data.statusFrom.message}</div>
      )}
      {data.status !== 'unknown' && (
        <>
          <p>
            Start:{' '}
            {data.startFrom?.reference?.url ? (
              <a href={data.startFrom.reference.url} target="_blank" rel="noreferrer" className="link">
                {data.startFrom.reference.summary}
              </a>
            ) : null}{' '}
            {data.startFrom?.message}
          </p>
          <p>
            End:{' '}
            {data.dueTo?.reference?.url ? (
              <a href={data.dueTo.reference.url} target="_blank" rel="noreferrer" className="link">
                {data.dueTo.reference.summary}
              </a>
            ) : null}{' '}
            {data.dueTo?.message}
          </p>
        </>
      )}
    </div>
  );
};

export interface IssueTooltipProps {
  issue: IssueOrRelease;
  children: (triggerProps: TriggerProps & { onClick: () => void }) => React.ReactElement;
}

/**
 * Click-triggered popup showing an issue's title, a "Show Children" explore link, and per
 * work-part (rollup/dev/qa/uat) date breakdowns.
 *
 * Ports [issue-tooltip.js](src/canjs/controls/issue-tooltip.js) using `@atlaskit/popup`.
 */
export const IssueTooltip: React.FC<IssueTooltipProps> = ({ issue, children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const colorBy = useColorBy();
  const rollup = issue.rollupStatuses.rollup;
  const mismatch = colorBy === 'jira' ? rollup?.childMismatch : undefined;

  return (
    <Popup
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      placement="bottom-start"
      content={() => (
        <div className="max-w-md" data-testid="issue-tooltip">
          <div className="flex items-center p-2 justify-between">
            <a
              className={`text-lg font-bold ${issue.url ? 'link' : ''}`}
              href={issue.url || ''}
              target="_blank"
              rel="noreferrer"
            >
              {issue.summary}
            </a>
            <button type="button" onClick={() => setIsOpen(false)} aria-label="Close">
              ❌
            </button>
          </div>
          <a className="link px-2" href={buildExploreUrl(issue)}>
            Show Children
          </a>
          {mismatch && <ChildMismatchMessage issueType={issue.type} mismatch={mismatch} />}
          {/* With a mismatch shown, the status warning would only repeat it in Dates-mode terms. */}
          {!mismatch && rollup?.statusFrom?.warning && (
            <div className="color-bg-warning">{rollup.statusFrom.message}</div>
          )}
          {WORK_PARTS.map((part) => {
            const data = issue.rollupStatuses[part];
            return data ? <WorkPartSection key={part} part={part} data={data} /> : null;
          })}
        </div>
      )}
      trigger={(triggerProps) => children({ ...triggerProps, onClick: () => setIsOpen((open) => !open) })}
    />
  );
};
