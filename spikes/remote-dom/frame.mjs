/**
 * Spike copy of `server/report-frame.js` (spec/045 remote-dom-worker/spike.md); the real file is untouched. Same
 * WebRTC probe and iframe relay, plus `mode: 'remote-dom-worker'`, which runs the report as a blob: worker in this
 * page instead of a srcdoc frame. A worker isn't a window, so a page holding a handle to the app's tab can't reach
 * it through `frames[]`.
 */
import { REPORT_FRAME_HEADERS, REPORT_FRAME_PROBE_MS } from '../../server/report-frame.js';

const { 'Connection-Allowlist': _allowlist, 'Content-Security-Policy': csp, ...baseHeaders } = REPORT_FRAME_HEADERS;

export const FRAME_HEADERS = {
  protected: { ...REPORT_FRAME_HEADERS, 'Content-Security-Policy': `${csp}; worker-src blob:` },
  // Isolates Connection-Allowlist: without a CSP nothing else blocks the worker's fetch or WebSocket.
  'allowlist-only': { ...baseHeaders, 'Connection-Allowlist': '()' },
  // Control: the worker must be able to reach the exfil listeners here, or the protected runs prove nothing.
  unprotected: baseHeaders,
};

/** Runs in the frame page. Serialized with `toString()`, so it must not use anything from this module. */
function spikeFrame(probeMs) {
  const toApp = (message) => parent.postMessage(message, '*');
  let report = null;
  let worker = null;
  let relaying = false;
  let loads = 0;
  let alive = true;
  let pending = null;

  const relay = (message) => {
    try {
      report.contentWindow.postMessage(message, '*');
    } catch (error) {
      toApp({ type: 'error', message: String(error) });
    }
  };

  const probe = document.createElement('iframe');
  probe.setAttribute('sandbox', 'allow-scripts');
  probe.setAttribute('name', 'probe');
  probe.style.display = 'none';
  probe.srcdoc = `<script>(async () => {
    let candidates = 0, error;
    try {
      const pc = new RTCPeerConnection();
      pc.onicecandidate = (e) => { if (e.candidate) candidates++; };
      pc.createDataChannel('probe');
      await pc.setLocalDescription(await pc.createOffer());
      await new Promise((r) => setTimeout(r, ${Number(probeMs)}));
      pc.close();
    } catch (e) { error = String(e); }
    parent.postMessage({ candidates, error }, '*');
  })()<\/script>`;

  addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (event.source === probe.contentWindow) {
      probe.remove();
      toApp({ type: 'probe', candidates: Number(data.candidates), error: data.error });
      return;
    }
    if (event.source !== parent) return;
    const started = report || worker;

    if (data.type === 'mount' && !started && data.mode === 'remote-dom-worker' && typeof data.code === 'string') {
      worker = new Worker(URL.createObjectURL(new Blob([data.code], { type: 'text/javascript' })));
      worker.onerror = (error) => toApp({ type: 'error', message: error.message || 'worker error' });
      // Only a port the app sent (this message is from `parent`) is passed on; nothing else reaches the worker.
      const port = data.transport === 'port' ? event.ports[0] : undefined;
      if (port) {
        worker.postMessage({ type: 'connect', port }, [port]);
      } else {
        relaying = true;
        worker.onmessage = (message) => toApp({ type: 'rd', data: message.data });
        worker.postMessage({ type: 'connect' });
      }
    } else if (data.type === 'mount' && !started && data.mode === 'iframe' && typeof data.srcdoc === 'string') {
      report = document.createElement('iframe');
      report.setAttribute('sandbox', 'allow-scripts');
      report.setAttribute('title', 'Custom report');
      report.addEventListener('load', () => {
        loads++;
        if (loads === 1) {
          if (pending) relay(pending);
        } else if (alive) {
          alive = false;
          toApp({ type: 'stopped' });
        }
      });
      report.srcdoc = data.srcdoc;
      document.body.append(report);
    } else if (data.type === 'rd' && relaying) {
      worker.postMessage(data.data);
    } else if (data.type === 'issues') {
      pending = data;
      if (alive && loads === 1) relay(data);
    }
  });

  document.body.append(probe);
}

const frameScript = spikeFrame.toString().replace(/<\/script/gi, () => '<\\/script');

export const SPIKE_FRAME_HTML =
  '<!doctype html><meta charset="utf-8"><title>Custom report</title>' +
  '<style>html,body{margin:0;height:100%}body>iframe{display:block;width:100%;height:100%;border:0}</style>' +
  `<body><script>(${frameScript})(${REPORT_FRAME_PROBE_MS})</script>`;

export function serveSpikeFrame(variant, res) {
  res.writeHead(200, FRAME_HEADERS[variant]);
  res.end(SPIKE_FRAME_HTML);
}
