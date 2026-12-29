import { chromium } from 'playwright';
import http from 'node:http';
import { REPORT_FRAME_HEADERS, REPORT_FRAME_HTML } from '../../server/report-frame.js';
const { 'Connection-Allowlist': ca, 'Content-Security-Policy': csp, ...rest } = REPORT_FRAME_HEADERS;
const rtcChild = `<iframe sandbox="allow-scripts" srcdoc="<script>const pc = new RTCPeerConnection(); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o));</script>"></iframe>`;
const variants = {
  full: [REPORT_FRAME_HEADERS, REPORT_FRAME_HTML],
  'no-csp': [{ ...rest, 'Connection-Allowlist': ca }, REPORT_FRAME_HTML],
  'no-allowlist': [{ ...rest, 'Content-Security-Policy': csp }, REPORT_FRAME_HTML],
  'allowlist-rtc-child': [{ 'Content-Type': 'text/html', 'Connection-Allowlist': '()' }, rtcChild],
  'allowlist-rtc-child-csp': [{ 'Content-Type': 'text/html', 'Connection-Allowlist': '()', 'Content-Security-Policy': csp }, rtcChild],
};
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (variants[u.pathname.slice(1)]) { const [h, body] = variants[u.pathname.slice(1)]; res.writeHead(200, h); return res.end(body); }
  const requestedVariant = u.searchParams.get('v');
  const safeVariant = requestedVariant && variants[requestedVariant] ? requestedVariant : 'full';
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<iframe sandbox="allow-scripts" src="http://127.0.0.1:8129/${safeVariant}"></iframe>`);
}).listen(8129);
const b = await chromium.launch(process.env.EXE ? { executablePath: process.env.EXE } : process.env.CHANNEL ? { channel: process.env.CHANNEL } : {});
console.log(b.version());
for (const v of Object.keys(variants)) {
  const p = await b.newPage(); let crashed = false; p.on('crash', () => (crashed = true));
  await p.goto(`http://localhost:8129/?v=${v}`).catch(() => {});
  await p.waitForTimeout(2500).catch(() => {});
  console.log(v, crashed ? 'CRASH' : 'ok');
  await p.close().catch(() => {});
}
await b.close(); srv.close(); process.exit(0);
