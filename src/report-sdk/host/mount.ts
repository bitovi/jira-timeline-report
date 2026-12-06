import { BRIDGE_VERSION } from '../types';
import { buildReportDocument } from './document';

/** What the host posts to the report. The only message there is, for now (spec/045, first slice). */
export interface IssuesMessage {
  type: 'issues';
  bridge: typeof BRIDGE_VERSION;
  issues: unknown[];
}

export interface MountedReport {
  iframe: HTMLIFrameElement;
  /** Posts `issues` to the report — now if it has loaded, else as soon as it does. Latest wins. */
  sendIssues(issues: unknown[]): void;
  destroy(): void;
}

export interface MountReportOptions {
  /** A post failed (e.g. data that can't be structured-cloned), or the frame navigated away. */
  onError?: (error: Error) => void;
}

/**
 * Mounts `html` in a sandboxed `srcdoc` frame inside `container`.
 *
 * The host only ever *sends*: it never listens to the report, so there is no request surface to
 * validate. Messages go to `iframe.contentWindow` with target origin `'*'` because a sandboxed frame's
 * origin is opaque (`"null"`); what makes that safe is that the window is this frame's, and that the
 * host stops sending once the frame navigates (below).
 *
 * The page hosting this must block frame navigations (`frame-src 'none'`, see `page-csp.ts`):
 * otherwise a report can navigate itself to a URL or a `blob:` document and leak data.
 */
export function mountReport(
  container: HTMLElement,
  html: string,
  { onError = () => {} }: MountReportOptions = {},
): MountedReport {
  const iframe = document.createElement('iframe');
  // No allow-same-origin => opaque origin: no access to the app's storage, cookies or DOM. And no
  // allow-top-navigation, allow-popups, allow-forms, allow-modals or allow-downloads.
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('title', 'Custom report');
  iframe.style.cssText = 'display:block;width:100%;height:75vh;border:0;background:#fff';
  iframe.srcdoc = buildReportDocument(html);

  let loads = 0;
  let alive = true;
  let pending: unknown[] | undefined;

  const post = (issues: unknown[]) => {
    if (!alive || !iframe.contentWindow) return;
    try {
      const message: IssuesMessage = { type: 'issues', bridge: BRIDGE_VERSION, issues };
      iframe.contentWindow.postMessage(message, '*');
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  };

  // A report that navigates its own frame becomes a different document. Stop sending once that
  // happens, so data posted with target origin '*' can't follow it. (Only Chromium fires a second
  // `load` for a navigation the page CSP blocked; Firefox and WebKit keep the original document.)
  const onLoad = () => {
    loads++;
    if (loads === 1) {
      if (pending) post(pending);
      return;
    }
    if (alive) {
      alive = false;
      onError(new Error('The report tried to leave its page, so it was stopped and no longer receives data.'));
    }
  };
  iframe.addEventListener('load', onLoad);

  container.append(iframe);

  return {
    iframe,
    sendIssues(issues) {
      pending = issues;
      if (loads === 1) post(issues);
    },
    destroy() {
      alive = false;
      iframe.removeEventListener('load', onLoad);
      iframe.remove();
    },
  };
}
