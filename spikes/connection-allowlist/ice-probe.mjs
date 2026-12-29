// Does a no-iceServers RTCPeerConnection give a usable signal? Count host candidates with and without the header.
import { chromium } from 'playwright';
import http from 'node:http';
const probe = `<script>(async () => {
  const t0 = performance.now(); const pc = new RTCPeerConnection(); const c = [];
  pc.onicecandidate = (e) => { if (e.candidate) c.push(e.candidate.type + '@' + Math.round(performance.now() - t0) + 'ms'); };
  pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer());
  setTimeout(() => parent.postMessage({ c, state: pc.iceGatheringState }, '*'), 2000);
})()</script>`;
const srv = http.createServer((req, res) => {
  const headers = { 'Content-Type': 'text/html' };
  if (req.url === '/framed-header') headers['Connection-Allowlist'] = '()';
  if (req.url.startsWith('/framed')) { res.writeHead(200, headers); return res.end(probe); }
  res.writeHead(200, headers);
  res.end(`<script>window.r = {}; addEventListener('message', (e) => { r[e.source === a.contentWindow ? 'plain' : 'header'] = e.data; });
    const mk = (src) => { const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.src = src; document.documentElement.append(f); return f; };
    const a = mk('/framed-plain'); mk('/framed-header');</script>`);
}).listen(8127);
const b = await chromium.launch(process.env.CHANNEL === 'none' ? {} : { channel: 'chrome' }); const p = await b.newPage();
await p.goto('http://127.0.0.1:8127/'); await p.waitForTimeout(3000);
console.log(b.version(), JSON.stringify(await p.evaluate(() => window.r)));
await b.close(); srv.close(); process.exit(0);
