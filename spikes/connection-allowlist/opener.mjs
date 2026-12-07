// Can a page that opened the app reach the report through its own handle, even after the app
// disowns it (window.opener = null)? It sends a MessagePort into the nested report frame.
import { chromium } from 'playwright';
import http from 'node:http';
const REPORT = `<script>addEventListener('message', (e) => { if (e.ports[0]) e.ports[0].postMessage({ leaked: 'issues', openerSeen: !!top.opener }); });<\/script>`;
const app = (coop) => http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html', ...(coop ? { 'Cross-Origin-Opener-Policy': 'same-origin' } : {}) });
  const inner = JSON.stringify(REPORT).replace(/</g, '\\u003c');
  const outer = JSON.stringify(`<script>const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = ${inner}; document.documentElement.append(f);<\/script>`).replace(/</g, '\\u003c');
  res.end(`<script>window.opener = null; const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = ${outer}; document.documentElement.append(f);</script>`);
});
const appPlain = app(false).listen(4611); const appCoop = app(true).listen(4612);
const attacker = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<script>window.got = []; window.go = (url) => { const w = window.open(url); setTimeout(() => {
    try { got.push('frames ' + w.length + '/' + w.frames[0].length); const ch = new MessageChannel(); ch.port1.onmessage = (e) => got.push(e.data); ch.port1.start(); w.frames[0].frames[0].postMessage('hi', '*', [ch.port2]); } catch (e) { got.push('error: ' + e.message); }
  }, 3000); };</script>`);
}).listen(4613);
const b = await chromium.launch({ channel: 'chrome' });
for (const [label, url] of [['no COOP, opener nulled', 'http://localhost:4611/'], ['COOP same-origin', 'http://localhost:4612/']]) {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:4613/');
  await p.evaluate((u) => window.go(u), url);
  await p.waitForTimeout(4500);
  console.log(label, '->', JSON.stringify(await p.evaluate(() => window.got)));
  await ctx.close();
}
await b.close(); [appPlain, appCoop, attacker].forEach((s) => s.close()); process.exit(0);
