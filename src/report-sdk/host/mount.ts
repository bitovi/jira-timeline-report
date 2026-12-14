import { BRIDGE_VERSION } from '../types';
import { buildReportDocument } from './document';

/** What the host posts to the report (through the frame page, which relays it unchanged). */
export interface IssuesMessage {
  type: 'issues';
  bridge: typeof BRIDGE_VERSION;
  issues: unknown[];
}

export interface MountedReport {
  /** The frame page's iframe; the report runs in a `srcdoc` frame inside it. */
  iframe: HTMLIFrameElement;
  /** Posts `issues` to the report — now if it is running, else as soon as it is. Latest wins. */
  sendIssues(issues: unknown[]): void;
  destroy(): void;
}

export interface MountReportOptions {
  /** The report frame page (`server/report-frame.js`), served with `Connection-Allowlist: ()`. */
  frameUrl: string;
  /** The browser can't isolate the report, a post failed, or the report tried to navigate. */
  onError?: (error: Error) => void;
  /** How long to wait for the frame page to report its network check. */
  timeoutMs?: number;
  /** The same WebRTC check, run on this page as the control. Injectable: jsdom has no WebRTC. */
  countLocalCandidates?: (ms: number) => Promise<number>;
  /** This browser's Chromium major version, or `null` if it isn't Chromium. Injectable for tests. */
  chromiumVersion?: number | null;
}

/** How long each WebRTC check listens. Matches `PROBE_MS` in `server/report-frame.js`. */
export const PROBE_MS = 1000;

/**
 * The oldest Chromium the frame page is tried in. Not a security check — the WebRTC check is — but
 * Chrome for Testing 156 crashes the tab when WebRTC is used in a `srcdoc` frame under
 * `Connection-Allowlist`; 158 is the first version verified to enforce it without crashing.
 */
export const MIN_CHROMIUM_VERSION = 158;

export const UNSUPPORTED_MESSAGE = `This browser can't cut custom reports off from the network, so they don't run here. Open this report in Chrome or Edge, version ${MIN_CHROMIUM_VERSION} or later.`;

interface NavigatorWithBrands {
  userAgent: string;
  userAgentData?: { brands: { brand: string; version: string }[] };
}

/** The Chromium major version, or `null` for other engines (Chrome on iOS is WebKit: `CriOS`). */
export function chromiumVersion(nav: NavigatorWithBrands = navigator as NavigatorWithBrands): number | null {
  const brand = nav.userAgentData?.brands.find((entry) => entry.brand === 'Chromium');
  if (brand) return Number(brand.version);
  const match = / Chrome\/(\d+)/.exec(nav.userAgent);
  return match ? Number(match[1]) : null;
}

/**
 * Counts the WebRTC ICE candidates this page gathers in `ms`, with no STUN/TURN servers: local
 * gathering needs no network, so a browser with WebRTC available finds at least one within ms.
 */
export async function countLocalCandidates(ms: number, win: Window = window): Promise<number> {
  let candidates = 0;
  try {
    const pc = new (win as Window & typeof globalThis).RTCPeerConnection();
    pc.onicecandidate = (event) => {
      if (event.candidate) candidates++;
    };
    pc.createDataChannel('probe');
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((resolve) => setTimeout(resolve, ms));
    pc.close();
  } catch {
    return 0;
  }
  return candidates;
}

interface ProbeMessage {
  type: 'probe';
  candidates: number;
  error?: string;
}

/**
 * Runs `html` as a custom report, isolated from the network (spec/045).
 *
 * WebRTC ignores CSP and iframe sandboxing, and a report can always reach fresh, unpatched WebRTC in
 * a child frame of its own. Only `Connection-Allowlist` closes that, and only as an HTTP response
 * header, which local-scheme frames (`srcdoc`) inherit from their parent. So the report runs as a
 * `srcdoc` frame *inside* the frame page, which our server sends with `Connection-Allowlist: ()` and
 * the report CSP.
 *
 * Browsers without `Connection-Allowlist` ignore the header, so enforcement is checked, not assumed:
 * the frame page gathers WebRTC candidates in a nested frame (where a report would) and must find
 * none, while this page, as the control, must find some. Anything else — including no answer —
 * refuses to run the report. Only then is the report document sent, and issues after it.
 *
 * Messages are only accepted from the frame page's window, and go to it with target origin `'*'`
 * because a sandboxed frame's origin is opaque (`"null"`).
 *
 * Documented in docs/custom-reports-iframe.md and docs/custom-reports-worker.md; update both with any
 * change to the sandbox or browser checks.
 */
export function mountReport(container: HTMLElement, html: string, options: MountReportOptions): MountedReport {
  let pending: unknown[] | undefined;
  const frame = openReportFrame(container, options, {
    style: 'display:block;width:100%;height:75vh;border:0;background:#fff',
    start(post) {
      post({ type: 'mount', srcdoc: buildReportDocument(html) });
      if (pending) post({ type: 'issues', bridge: BRIDGE_VERSION, issues: pending } satisfies IssuesMessage);
    },
  });

  return {
    iframe: frame.iframe,
    sendIssues(issues) {
      pending = issues;
      if (frame.isRunning()) frame.post({ type: 'issues', bridge: BRIDGE_VERSION, issues } satisfies IssuesMessage);
    },
    destroy: frame.destroy,
  };
}

export interface MountedWorkerReport {
  /** The frame page's iframe (hidden); the report runs as a worker started by it. */
  iframe: HTMLIFrameElement;
  destroy(): void;
}

export interface MountWorkerReportOptions extends MountReportOptions {
  /**
   * Called once the frame page has passed the network check and started the worker, with this end of
   * the only channel to it. Everything else (Remote DOM's traffic, issues) goes over this port.
   */
  onConnect: (port: MessagePort) => void;
}

/**
 * Runs `code` as a worker report (spec/045 remote-dom-worker): the frame page, after the same network
 * check as {@link mountReport}, starts `code` as a `blob:` worker and hands it one end of a
 * `MessageChannel`; the other end goes to `onConnect`. The worker inherits the frame page's
 * `Connection-Allowlist` and CSP. It isn't a window, so a page with a handle to this tab can't reach it.
 *
 * The browser and WebRTC check is inherited from the iframe path and limits this to Chrome/Edge 158+, but worker
 * reports are meant to run in every modern browser: the inherited CSP blocks the worker's network and workers have
 * no WebRTC (docs/custom-reports-worker.md § Where it runs). Not yet changed or tested in other browsers.
 */
export function mountWorkerReport(
  container: HTMLElement,
  code: string,
  { onConnect, ...options }: MountWorkerReportOptions,
): MountedWorkerReport {
  const frame = openReportFrame(container, options, {
    style: 'display:none',
    start(post) {
      const channel = new MessageChannel();
      post({ type: 'mount', mode: 'remote-dom-worker', code }, [channel.port2]);
      onConnect(channel.port1);
    },
  });
  return { iframe: frame.iframe, destroy: frame.destroy };
}

interface ReportFrame {
  iframe: HTMLIFrameElement;
  post(message: unknown, transfer?: Transferable[]): void;
  isRunning(): boolean;
  destroy(): void;
}

/** Frames the report frame page and calls `start` once it has proven it has no network (see `mountReport`). */
function openReportFrame(
  container: HTMLElement,
  {
    frameUrl,
    onError = () => {},
    timeoutMs = 10_000,
    countLocalCandidates: control = countLocalCandidates,
    chromiumVersion: version = chromiumVersion(),
  }: MountReportOptions,
  { style, start }: { style: string; start: (post: ReportFrame['post']) => void },
): ReportFrame {
  const iframe = document.createElement('iframe');
  if (version === null || version < MIN_CHROMIUM_VERSION) {
    onError(new Error(UNSUPPORTED_MESSAGE));
    return { iframe, post: () => {}, isRunning: () => false, destroy: () => {} };
  }
  // No allow-same-origin => opaque origin: no access to the app's storage, cookies or DOM. And no
  // allow-top-navigation, allow-popups, allow-forms, allow-modals or allow-downloads. The report's
  // own frame inherits these flags.
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('title', 'Custom report');
  iframe.style.cssText = style;
  iframe.src = frameUrl;

  let alive = true;
  let running = false;
  let loads = 0;
  let probe: ProbeMessage | undefined;
  let controlCandidates: number | undefined;

  const post = (message: unknown, transfer?: Transferable[]) => {
    try {
      if (transfer) iframe.contentWindow?.postMessage(message, '*', transfer);
      else iframe.contentWindow?.postMessage(message, '*');
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const stop = (error: Error) => {
    if (!alive) return;
    alive = false;
    onError(error);
  };

  const refuse = (error: Error) => {
    stop(error);
    destroy();
  };

  const decide = () => {
    if (!alive || running || !probe || controlCandidates === undefined) return;
    clearTimeout(timer);
    if (probe.error || probe.candidates !== 0 || controlCandidates === 0) {
      refuse(new Error(UNSUPPORTED_MESSAGE));
      return;
    }
    running = true;
    start(post);
  };

  const onMessage = (event: MessageEvent) => {
    if (!alive || event.source !== iframe.contentWindow || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'probe' && !probe) {
      probe = {
        type: 'probe',
        candidates: Number(event.data.candidates),
        error: event.data.error ? String(event.data.error) : undefined,
      };
      decide();
    } else if (event.data.type === 'stopped') {
      stop(new Error('The report tried to leave its page, so it was stopped and no longer receives data.'));
    } else if (event.data.type === 'error' && running) {
      onError(new Error(`The report failed: ${String(event.data.message)}`));
    }
  };

  // The frame page never navigates; if its document is replaced, nothing more goes to it.
  const onLoad = () => {
    loads++;
    if (loads > 1) stop(new Error('The report frame was replaced, so the report no longer receives data.'));
  };

  const timer = setTimeout(
    () => refuse(new Error("The custom report frame didn't load. Check your connection and reload.")),
    timeoutMs,
  );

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

  control(PROBE_MS).then(
    (candidates) => {
      controlCandidates = candidates;
      decide();
    },
    () => {
      controlCandidates = 0;
      decide();
    },
  );

  return { iframe, post, isRunning: () => alive && running, destroy };
}
