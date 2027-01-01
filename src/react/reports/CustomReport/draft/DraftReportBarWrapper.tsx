import type { FC } from 'react';
import type { CanObservable } from '../../../hooks/useCanObservable';
import type { DraftConfig } from '../../../../report-sdk/draft/file';

import React, { useEffect, useMemo, useState } from 'react';

import { queues } from '../../../../can';
import routeData from '../../../../canjs/routing/route-data';
import { getReportsStorageConfig } from '../../../../jira/reports/backend';
import { createDraftPublisher } from '../../../../report-sdk/draft/publish';
import { useCanObservable } from '../../../hooks/useCanObservable';
import { useReportsBackend } from '../../../services/reports/useReportsBackend';
import { useUserServices } from '../../../services/user/UserServicesProvider';
import { draftConnection, useDraft } from './draft-connection';
import { DraftReportBar } from './DraftReportBar';

const rd = routeData as any;

/** Loads the draft's issues the way the Sources panel would. */
const applyConfig = ({ jql, loadChildren, fields }: DraftConfig) => {
  queues.batch.start();
  rd.jql = jql;
  rd.loadChildren = loadChildren;
  rd.childJQL = '';
  rd.customReportFields = fields;
  queues.batch.stop();
};

/** Connects {@link DraftReportBar} to the page's data. Mounted by the shell while the address has `?draft=1`. */
const DraftReportBarWrapper: FC<{ onLogin: () => void }> = ({ onLogin }) => {
  const isLoggedIn = useCanObservable(routeData.isLoggedInObservable as unknown as CanObservable<boolean>);
  const backend = useReportsBackend();
  const { readCurrentAccountId } = useUserServices();
  const [site, setSite] = useState<string>();

  useEffect(() => draftConnection.start(), []);

  useEffect(() => {
    if (!isLoggedIn) return;
    Promise.resolve(rd.serverInfoPromise).then(
      (info: { baseUrl?: string } | undefined) => info?.baseUrl && setSite(new URL(info.baseUrl).host),
      () => {},
    );
  }, [isLoggedIn]);

  const publisher = useMemo(
    () =>
      createDraftPublisher({
        backend,
        usesReportsSpace: () => getReportsStorageConfig().kind === 'space',
        uploadAttachment: rd.jiraHelpers.uploadJiraAttachment,
        readAccountId: async () => (await readCurrentAccountId()) ?? undefined,
        shellUrl: `${window.location.origin}/report-kit/shell.js`,
      }),
    [backend, readCurrentAccountId],
  );

  return (
    <DraftReportBar
      state={useDraft()}
      isLoggedIn={Boolean(isLoggedIn)}
      onLogin={onLogin}
      onConfig={applyConfig}
      publisher={publisher}
      site={site}
    />
  );
};

export default DraftReportBarWrapper;
