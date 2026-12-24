import { chromium, firefox, webkit } from 'playwright';
import http from 'node:http';
const srv = http.createServer((req, res) => {
  if (req.url === '/framed') {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Connection-Allowlist': '(); report-to=ep', 'Reporting-Endpoints': 'ep="http://127.0.0.1:8125/r"' });
    return res.end(`<script>
      const out = [];
      try { new ReportingObserver((rs) => rs.forEach((r) => out.push(r.type)), { buffered: true }).observe(); } catch (e) { out.push('noRO'); }
      fetch('/ping').then(() => out.push('fetch-ok'), () => out.push('fetch-blocked'));
      setTimeout(() => parent.postMessage(out, '*'), 1500);
    </script>`);
  }
  if (req.url === '/ping') { res.setHeader('Access-Control-Allow-Origin', '*'); return res.end('pong'); }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<script>
    window.idl = 'connectionAllowlist' in HTMLIFrameElement.prototype;
    addEventListener('message', (e) => { window.framed = e.data; });
    const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.src = '/framed'; document.documentElement.append(f);
  </script>`);
}).listen(8126);
for (const [name, bt, opts] of [['chrome', chromium, { channel: 'chrome' }], ['pw-chromium', chromium, {}], ['firefox', firefox, {}], ['webkit', webkit, {}]]) {
  try {
    const b = await bt.launch(opts); const p = await b.newPage();
    await p.goto('http://127.0.0.1:8126/'); await p.waitForTimeout(2500);
    console.log(name, b.version(), await p.evaluate(() => JSON.stringify({ idl: window.idl, framed: window.framed })));
    await b.close();
  } catch (e) { console.log(name, 'ERR', e.message.split('\n')[0]); }
}
srv.close(); process.exit(0);
