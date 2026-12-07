import { Thread, ThreadMessagePort, type ThreadMessageTarget } from '@quilted/threads';
import { countLocalCandidates, PROBE_MS } from '../../../src/report-sdk/host/mount';
import { FRAME_ORIGIN, FRAME_PATHS } from '../config.mjs';
import type { WorkerApi } from '../report/worker';

export type FrameVariant = 'protected' | 'allowlist-only' | 'unprotected';
export type Transport = 'relay' | 'port';
export type MountRequest =
  | { mode: 'iframe'; srcdoc: string }
  | { mode: 'remote-dom-worker'; code: string; transport: Transport };

export interface MountedFrame {
  iframe: HTMLIFrameElement;
  /** Only for `remote-dom-worker`. */
  thread?: Thread<WorkerApi>;
  postIssues(issues: unknown[]): void;
}

/**
 * Frames the spike's `/report-frame`, waits for its WebRTC check as `mountReport` does, then mounts the report in
 * the requested mode. `unprotected` is the control run: its probe finds candidates, so the check is skipped there.
 */
export async function mountFrame(
  container: HTMLElement,
  variant: FrameVariant,
  request: MountRequest,
): Promise<MountedFrame> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('title', 'Custom report');
  iframe.style.cssText = request.mode === 'iframe' ? 'display:block;width:100%;height:300px;border:0' : 'display:none';
  iframe.src = FRAME_ORIGIN + FRAME_PATHS[variant];

  const probe = new Promise<{ candidates: number; error?: string }>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || event.data?.type !== 'probe') return;
      removeEventListener('message', onMessage);
      resolve(event.data);
    };
    addEventListener('message', onMessage);
  });
  container.append(iframe);

  const [frameProbe, control] = await Promise.all([probe, countLocalCandidates(PROBE_MS)]);
  if (variant !== 'unprotected' && (frameProbe.error || frameProbe.candidates !== 0 || control === 0)) {
    throw new Error(`frame probe failed: ${JSON.stringify({ frameProbe, control })}`);
  }

  const post = (message: unknown, transfer: Transferable[] = []) =>
    iframe.contentWindow!.postMessage(message, '*', transfer);
  const postIssues = (issues: unknown[]) => post({ type: 'issues', bridge: '1', issues });

  if (request.mode === 'iframe') {
    post({ type: 'mount', mode: 'iframe', srcdoc: request.srcdoc });
    return { iframe, postIssues };
  }
  if (request.transport === 'port') {
    const channel = new MessageChannel();
    post({ type: 'mount', mode: 'remote-dom-worker', code: request.code, transport: 'port' }, [channel.port2]);
    const thread = new ThreadMessagePort<WorkerApi>(channel.port1);
    // `ThreadMessagePort` listens with `addEventListener`, which delivers nothing until the port is started.
    channel.port1.start();
    return { iframe, postIssues, thread };
  }
  post({ type: 'mount', mode: 'remote-dom-worker', code: request.code, transport: 'relay' });
  return { iframe, postIssues, thread: new Thread<WorkerApi>(relayTarget(iframe)) };
}

/** Transport A: Remote DOM's messages travel through the frame page wrapped as `{ type: 'rd', data }`. */
function relayTarget(iframe: HTMLIFrameElement): ThreadMessageTarget {
  return {
    send: (message) => iframe.contentWindow!.postMessage({ type: 'rd', data: message }, '*'),
    listen: (listener, { signal }) =>
      addEventListener(
        'message',
        (event) => {
          if (event.source === iframe.contentWindow && event.data?.type === 'rd') listener(event.data.data);
        },
        { signal },
      ),
  };
}
