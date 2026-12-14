/**
 * The page an iframe custom report runs inside (spec/045). Shelved with iframe reports (spec/045 § 0 row 1): the app
 * no longer mounts it, but it and its sandbox tests are kept for later. Worker reports use the static
 * `report-frame.html` from the app's own build instead (`src/report-sdk/frame/`). The app frames this page,
 * sandboxed; the report runs as a `srcdoc` frame in it.
 *
 * Why a served page: WebRTC ignores CSP and iframe sandboxing, and a report can always reach fresh,
 * unpatched WebRTC in a child frame of its own. `Connection-Allowlist` (Chromium 152+) blocks every
 * connection, WebRTC included, and local-scheme documents (`srcdoc`, `about:blank`) inherit it, so a
 * report can't escape it by nesting frames. It only works as a response header, so this page has to
 * come from a server we control: the auth server, because the app itself is static files on S3.
 *
 * Browsers without it ignore the header. So before the report runs, this page gathers WebRTC
 * candidates in a nested frame (where a report would) and tells the app how many it found; the app
 * compares that with its own count and only then sends the report (`src/report-sdk/host/mount.ts`).
 *
 * What reports can and can't do is documented in docs/custom-reports-iframe.md and
 * docs/custom-reports-worker.md; update them with any change here.
 */

/** Matches `PROBE_MS` in `src/report-sdk/host/mount.ts`. */
export const REPORT_FRAME_PROBE_MS = 1000;

/** `REPORT_CSP` from `src/report-sdk/host/document.ts`. A `srcdoc` report inherits it and keeps its own copy. */
const REPORT_FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  "font-src data:; base-uri 'none'; form-action 'none'";

export const REPORT_FRAME_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  // An empty allowlist: no fetches, navigations, DNS prefetch, WebSockets or WebRTC.
  'Connection-Allowlist': '()',
  'Content-Security-Policy': REPORT_FRAME_CSP,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-cache',
};

/**
 * Runs in the frame page. Serialized into it with `toString()`, so it must not use anything from
 * this module.
 */
function reportFrame(probeMs) {
  const toApp = (message) => parent.postMessage(message, '*');
  let report = null;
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

  // A fresh realm, as a report could make one: no prelude here, so only the header can block it.
  const probe = document.createElement('iframe');
  probe.setAttribute('sandbox', 'allow-scripts');
  // Lets tooling (scripts/custom-reports/report-frame-cdp.mjs) tell it from the report.
  probe.setAttribute('name', 'probe');
  probe.setAttribute('aria-hidden', 'true');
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

    if (data.type === 'mount' && !report && typeof data.srcdoc === 'string') {
      report = document.createElement('iframe');
      report.setAttribute('sandbox', 'allow-scripts');
      report.setAttribute('title', 'Custom report');
      // A report that navigates its own frame becomes a different document: stop relaying, so data
      // posted with target origin '*' can't follow it.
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
    } else if (data.type === 'issues') {
      pending = data;
      if (alive && loads === 1) relay(data);
    }
  });

  document.body.append(probe);
}

// `</script` can only occur in strings, templates or regexes, where `<\/script` means the same; a
// bundler that re-prints this function (Vite does, for the sandbox harness) drops the source's escape.
const frameScript = reportFrame.toString().replace(/<\/script/gi, () => '<\\/script');

export const REPORT_FRAME_HTML =
  '<!doctype html><meta charset="utf-8"><title>Custom report</title>' +
  '<style>html,body{margin:0;height:100%}body>iframe{display:block;width:100%;height:100%;border:0}</style>' +
  `<body><script>(${frameScript})(${REPORT_FRAME_PROBE_MS})</script>`;

/** `GET /report-frame`. Plain Node response methods, so Express and Vite's preview server can both use it. */
export function serveReportFrame(req, res) {
  res.writeHead(200, REPORT_FRAME_HEADERS);
  res.end(REPORT_FRAME_HTML);
}
