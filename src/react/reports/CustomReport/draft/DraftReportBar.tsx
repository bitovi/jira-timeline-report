import type { FC } from 'react';
import type { DraftConfig } from '../../../../report-sdk/draft/file';
import type { createDraftPublisher, PublishedDraft } from '../../../../report-sdk/draft/publish';
import type { DraftState } from './draft-connection';

import React, { useEffect, useState } from 'react';
import Button from '@atlaskit/button/new';
import SectionMessage from '@atlaskit/section-message';

export interface DraftReportBarProps {
  state: DraftState;
  isLoggedIn: boolean;
  onLogin: () => void;
  /** Points the app at the draft's issues. Called when its settings change, not on every edit to its code. */
  onConfig: (config: DraftConfig) => void;
  publisher: ReturnType<typeof createDraftPublisher>;
  /** The Jira site in use, e.g. `acme.atlassian.net`. */
  site?: string;
}

type Publishing =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'failed'; message: string }
  | ({ kind: 'done' } & PublishedDraft);

/** Above a draft custom report (`?draft=1`): where it comes from, what's wrong with its file, and Publish. */
export const DraftReportBar: FC<DraftReportBarProps> = ({ state, isLoggedIn, onLogin, onConfig, publisher, site }) => {
  const { draft, status, error, receivedAt } = state;
  const [publishing, setPublishing] = useState<Publishing>({ kind: 'idle' });
  const [published, setPublished] = useState<string | undefined>();
  const id = draft?.config.id;

  const configKey = draft && JSON.stringify(draft.config);
  useEffect(() => {
    if (configKey) onConfig(JSON.parse(configKey));
  }, [configKey, onConfig]);

  // The name it was published under, so the button says "Update" before anything is replaced.
  useEffect(() => {
    let cancelled = false;
    setPublished(undefined);
    if (!id || !isLoggedIn) return;
    publisher.find(id).then(
      (report) => !cancelled && setPublished(report?.name),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [id, isLoggedIn, publisher]);

  const publish = async () => {
    if (!draft) return;
    setPublishing({ kind: 'busy' });
    try {
      const result = await publisher.publish(draft);
      setPublished(draft.config.name);
      setPublishing({ kind: 'done', ...result });
    } catch (reason) {
      setPublishing({ kind: 'failed', message: reason instanceof Error ? reason.message : String(reason) });
    }
  };

  return (
    <div className="flex flex-col gap-2 pt-4" data-testid="draft-report-bar">
      <div className="flex flex-wrap items-center gap-3">
        <strong>{draft ? `Draft: ${draft.config.name}` : 'Draft report'}</strong>
        <span className="grow text-sm">
          {status === 'waiting' && 'Waiting for the report file…'}
          {status === 'lost' && draft && 'The report file was closed, so changes no longer arrive.'}
          {status === 'connected' && receivedAt && `Updated ${receivedAt.toLocaleTimeString()}`}
          {isLoggedIn && site ? ` · ${site}` : ''}
        </span>
        {isLoggedIn ? (
          <Button
            appearance="primary"
            onClick={publish}
            isDisabled={!draft || Boolean(error)}
            isLoading={publishing.kind === 'busy'}
          >
            {published ? 'Update' : 'Publish'}
          </Button>
        ) : (
          <Button appearance="primary" onClick={onLogin}>
            Sign in to Jira
          </Button>
        )}
      </div>
      {isLoggedIn && published && (
        <p className="text-sm">Update replaces the published report “{published}” for everyone who uses it.</p>
      )}
      {status === 'lost' && !draft && (
        <SectionMessage title="Open this from your report file">
          Open report.html in your browser and select <strong>Open with my Jira data</strong>. If you just signed in, go
          back to it and select that again.
        </SectionMessage>
      )}
      {!isLoggedIn && draft && (
        <SectionMessage title="Sign in to see this report with your Jira data">
          Keep the report.html tab open while you do.
        </SectionMessage>
      )}
      {error && (
        <SectionMessage title="The report file has a mistake" appearance="error">
          {error} {draft ? 'Showing the version before it.' : ''}
        </SectionMessage>
      )}
      {publishing.kind === 'failed' && (
        <SectionMessage title="Not published" appearance="error">
          {publishing.message}
        </SectionMessage>
      )}
      {publishing.kind === 'done' && (
        <SectionMessage title={publishing.created ? 'Published' : 'Updated'} appearance="success">
          Saved in {publishing.issueKey}.{' '}
          <a href={`/?report=${id}`} target="_blank" rel="noreferrer">
            Open the published report
          </a>
        </SectionMessage>
      )}
    </div>
  );
};
