import type { FC } from 'react';
import type { CustomReportProps } from './CustomReport';

import React, { Suspense } from 'react';
import { ErrorBoundary } from '@sentry/react';
import { QueryClientProvider } from '@tanstack/react-query';
import SectionMessage from '@atlaskit/section-message';

// @ts-ignore - can.js has loose types
import { value } from '../../../can';
import routeData from '../../../canjs/routing/route-data';
import { StorageProvider } from '../../services/storage';
import { JiraProvider } from '../../services/jira';
import { queryClient } from '../../services/query';
import { CustomReport } from './CustomReport';
import { useReportSettings } from './useReportSettings';

// Not in the shared report props: only custom reports read these.
const compareToObs = (value as any).from(routeData, 'compareTo');
const normalizeConfigurationObs = (value as any).from(routeData, 'normalizeConfiguration');

type ShellProps = Omit<CustomReportProps, 'theme' | 'teamData'>;

const CustomReportWithSettings: FC<ShellProps> = (props) => (
  <CustomReport
    {...props}
    {...useReportSettings()}
    compareToObs={compareToObs}
    normalizeConfigurationObs={normalizeConfigurationObs}
    serverInfoPromise={routeData.serverInfoPromise}
  />
);

/**
 * Provider stack for {@link CustomReport}, like `ReportOfReportsWrapper`: the shell's report body has
 * no `StorageProvider`, and `useReportsBackend` needs one.
 */
const CustomReportWrapper: FC<ShellProps> = (props) => (
  <StorageProvider storage={routeData.storage}>
    <ErrorBoundary
      fallback={({ error }) => (
        <SectionMessage title="Could not load the custom report" appearance="error">
          {error instanceof Error ? error.message : String(error)}
        </SectionMessage>
      )}
    >
      <QueryClientProvider client={queryClient}>
        <JiraProvider jira={routeData.jiraHelpers}>
          <Suspense fallback="Loading the custom report…">
            <CustomReportWithSettings {...props} />
          </Suspense>
        </JiraProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StorageProvider>
);

export default CustomReportWrapper;
