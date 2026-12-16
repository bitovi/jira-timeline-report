import React, { FC, ReactNode } from 'react';
import Lozenge from '@atlaskit/lozenge';
import { useTheme } from '../../../services/theme';
import { getThemeItemDisplay } from '../../../../jira/theme';

interface StatusKeyProps {
  /** The report's "Color by" mode: names the colors, and in Jira mode adds the striped item. */
  colorBy?: 'dates' | 'jira';
}

const StatusKey: FC<StatusKeyProps> = ({ colorBy = 'dates' }) => {
  const theme = useTheme();

  return (
    <div className="flex flex-wrap gap-x-4 gap-y-3 p-4 justify-between bg-white">
      <div className="flex gap-x-8">
        <ItemStatus icon={<img className="m-0.5" src="./images/empty-set.svg" />}>Unknown dates</ItemStatus>
        <ItemStatus icon="←">Dates are in the past outside this view</ItemStatus>
        <ItemStatus icon="→">Dates are in the future outside this view</ItemStatus>
        {colorBy === 'jira' && (
          <ItemStatus
            icon={
              <span
                className="status-mismatch-thin w-full h-full rounded-full"
                style={
                  {
                    '--mismatch-own-color': 'var(--ontrack-color)',
                    '--mismatch-children-color': 'var(--complete-color)',
                  } as React.CSSProperties
                }
              />
            }
          >
            Parent and children disagree
          </ItemStatus>
        )}
      </div>
      <div className="flex gap-x-1">
        {/* Statuses only — the theme also carries non-status entries (the report-of-reports section
            background), and those are not legend items. */}
        {theme
          .filter(({ group }) => group === 'status')
          .map((item) => ({ ...item, displayLabel: getThemeItemDisplay(item, colorBy).label }))
          .map(({ backgroundCssVar, textCssVar, label, displayLabel }) => (
            <Lozenge
              key={label}
              style={{
                backgroundColor: `var(${backgroundCssVar})`,
                color: `var(${textCssVar})`,
              }}
            >
              {displayLabel}
            </Lozenge>
          ))}
      </div>
    </div>
  );
};

export default StatusKey;

interface ItemStatusProps {
  icon: ReactNode;
  children: ReactNode;
}

const ItemStatus: FC<ItemStatusProps> = ({ icon, children }) => {
  return (
    <div className="flex space-x-2 content-center">
      <div className="color-text-and-bg-notstarted text-xs w-4 h-4 shrink-0 relative flex content-center justify-center rounded-full">
        {icon}
      </div>
      <div className="color-text-notstarted text-xs">{children}</div>
    </div>
  );
};
