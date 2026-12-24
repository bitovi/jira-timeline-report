/**
 * Mounts a worker report in the report frame (spec/045 § 0 rows 3 and 6), from the app page.
 *
 * The frame is a static page from the app's own build (`report-frame.html`), framed with `sandbox="allow-scripts"`
 * only: an opaque origin with no access to this page's storage, cookies or DOM. It starts the report as a `blob:`
 * worker and draws its output itself, so neither the report's code nor what it draws ever reaches this page.
 * Unlike the shelved iframe reports (`mount.ts`), there is no browser or WebRTC check: a worker has no WebRTC, and the
 * frame's CSP, which the worker inherits, blocks its network in every modern browser.
 *
 * Messages are plain `postMessage`, accepted only from the frame's window; they go to it with target origin `'*'`
 * because its origin is opaque (`"null"`). Documented in docs/custom-reports-worker.md; update it with any change.
 */
import type { AppToFrame, FrameToApp } from '../frame/protocol';
import type { WorkerReportContext, WorkerReportData } from '../types';
import { jiraLink } from '../frame/links';

/** A guard against a frame that reports absurd heights; the frame has its own guard against growth loops. */
export const MAX_FRAME_HEIGHT = 50_000;

/** How much of a report-written error message the app shows. */
export const MAX_REPORT_TEXT = 200;

export interface WorkerFrameOptions {
  /** The report's code, from the file's `#report-worker` script. */
  code: string;
  /** `report-frame.html` from the app's own build. */
  frameUrl: string;
  onError?: (error: Error) => void;
  /** Something the report drew was dropped, or similar author-facing notes. */
  onWarn?: (message: string) => void;
  /**
   * Opens a work-item link the user clicked in the report. Only called with a URL that passes `jiraLink` for the
   * context's `baseUrl`, checked here again whatever the frame says.
   */
  onOpen?: (url: string) => void;
  /** How long to wait for the frame to say it is ready. */
  timeoutMs?: number;
}

export interface MountedWorkerFrame {
  iframe: HTMLIFrameElement;
  /** Sends issues, context and rolled-up data, in one message so they always match, now if the frame is running, else as soon as it is. Latest wins. */
  sendIssues(issues: unknown[], context: WorkerReportContext, data: WorkerReportData): void;
  destroy(): void;
}

export function mountWorkerFrame(
  container: HTMLElement,
  { code, frameUrl, onError = () => {}, onWarn = () => {}, onOpen = () => {}, timeoutMs = 10_000 }: WorkerFrameOptions,
): MountedWorkerFrame {
  const iframe = document.createElement('iframe');
  // No allow-same-origin => opaque origin. And no allow-top-navigation, allow-popups, allow-forms, allow-modals or
  // allow-downloads. Never add allow-same-origin: the frame would share this page's origin and storage.
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('title', 'Custom report');
  iframe.style.cssText = 'display:block;width:100%;height:0;border:0';
  iframe.src = frameUrl;

  let alive = true;
  let running = false;
  let loads = 0;
  let pending: Extract<AppToFrame, { type: 'issues' }> | undefined;

  const post = (message: AppToFrame) => {
    if (!alive) return;
    try {
      iframe.contentWindow?.postMessage(message, '*');
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const stop = (error: Error) => {
    if (!alive) return;
    alive = false;
    onError(error);
  };

  const onMessage = (event: MessageEvent) => {
    if (!alive || event.source !== iframe.contentWindow || !event.data || typeof event.data !== 'object') return;
    const data = event.data as FrameToApp;
    if (data.type === 'ready' && !running) {
      running = true;
      clearTimeout(timer);
      post({ type: 'mount', code });
      if (pending) post(pending);
    } else if (data.type === 'size') {
      const height = Number(data.height);
      if (!Number.isFinite(height)) return;
      iframe.style.height = `${Math.min(MAX_FRAME_HEIGHT, Math.max(0, Math.ceil(height)))}px`;
    } else if (data.type === 'error') {
      // The report writes this text: cap it and say whose it is, so it can't pose as a message from the app.
      const text = String(data.message).replace(/\s+/g, ' ').slice(0, MAX_REPORT_TEXT);
      onError(new Error(`The report's own error message: “${text}”`));
    } else if (data.type === 'warn') {
      onWarn(String(data.message));
    } else if (data.type === 'open') {
      const url = jiraLink(data.url, pending?.context.baseUrl);
      if (url) onOpen(url);
      else onWarn(`refused to open a link that isn't a work item on this Jira site: ${String(data.url).slice(0, 100)}`);
    }
  };

  // The frame never navigates; if its document is replaced, nothing more goes to it.
  const onLoad = () => {
    loads++;
    if (loads > 1) stop(new Error('The report frame was replaced, so the report no longer receives data.'));
  };

  const timer = setTimeout(() => {
    stop(new Error("The custom report frame didn't load. Check your connection and reload."));
    destroy();
  }, timeoutMs);

  function destroy() {
    alive = false;
    clearTimeout(timer);
    window.removeEventListener('message', onMessage);
    iframe.removeEventListener('load', onLoad);
    iframe.remove();
  }

  window.addEventListener('message', onMessage);
  iframe.addEventListener('load', onLoad);
  container.append(iframe);

  return {
    iframe,
    sendIssues(issues, context, data) {
      pending = { type: 'issues', issues, context, data };
      if (running) post(pending);
    },
    destroy,
  };
}
