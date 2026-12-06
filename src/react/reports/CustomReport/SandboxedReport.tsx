import type { FC } from 'react';
import type { MountedReport } from '../../../report-sdk/host';

import React, { useEffect, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

import { ensurePageBlocksFrames, mountReport } from '../../../report-sdk/host';

export interface SandboxedReportProps {
  html: string;
  /** Raw issues to send; `undefined` while they load. */
  issues: unknown[] | undefined;
  /** Injectable for tests: jsdom has no CSP to enforce. */
  ensurePageSafe?: () => Promise<void>;
}

/**
 * Runs a report's HTML in the sandbox and keeps it supplied with issues. Mounts nothing until the
 * page is seen blocking frame navigations, because without that a report can navigate itself away
 * and leak what it was sent.
 */
export const SandboxedReport: FC<SandboxedReportProps> = ({
  html,
  issues,
  ensurePageSafe = ensurePageBlocksFrames,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<MountedReport | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    let report: MountedReport | undefined;
    setError(null);

    ensurePageSafe().then(
      () => {
        if (cancelled || !containerRef.current) return;
        report = mountReport(containerRef.current, html, { onError: setError });
        setMounted(report);
      },
      (reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason : new Error(String(reason)));
      },
    );

    return () => {
      cancelled = true;
      report?.destroy();
      setMounted(null);
    };
  }, [html, ensurePageSafe]);

  useEffect(() => {
    if (mounted && issues) mounted.sendIssues(issues);
  }, [mounted, issues]);

  return (
    <>
      {error && (
        <SectionMessage title="The custom report could not run" appearance="error">
          {error.message}
        </SectionMessage>
      )}
      <div ref={containerRef} />
    </>
  );
};
