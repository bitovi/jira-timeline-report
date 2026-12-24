// Runs the Remote DOM spike's checks in stable Chrome (spec/045 remote-dom-worker/spike.md). Build first:
// `node spikes/remote-dom/build.mjs`. `--serve` keeps the servers running for manual viewing instead.
import { chromium } from 'playwright';
import { preview } from 'vite';
import http from 'node:http';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { EXFIL_HTTP_PORT, EXFIL_TCP_PORT, HOST_PORT } from './config.mjs';

const hits = { http: [], tcp: 0 };
const resetHits = () => {
  hits.http = [];
  hits.tcp = 0;
};
const exfilHttp = http
  .createServer((req, res) => {
    hits.http.push(req.url);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end('ok');
  })
  .listen(EXFIL_HTTP_PORT);
const exfilTcp = net
  .createServer((socket) => {
    hits.tcp++;
    socket.destroy();
  })
  .listen(EXFIL_TCP_PORT);
const server = await preview({ configFile: fileURLToPath(new URL('./vite.host.config.ts', import.meta.url)) });

if (process.argv.includes('--serve')) {
  console.log(`Serving http://localhost:${HOST_PORT}/?mode=remote-dom-worker&transport=relay (Ctrl-C to stop)`);
  await new Promise(() => {});
}

const browser = await chromium.launch({ channel: 'chrome', headless: process.env.HEADED !== '1' });
console.log(`browser: chrome ${browser.version()}\n`);

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function openHost(query) {
  const page = await browser.newPage();
  const warnings = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
    if (message.type() === 'error') console.log(`  console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  await page.goto(`http://localhost:${HOST_PORT}/?${query}`);
  await page
    .waitForFunction(() => window.spike?.status !== 'loading', null, { timeout: 20_000 })
    .catch(() => console.log('  timed out waiting for the host'));
  const { status, error } = await page.evaluate(() => ({ status: window.spike?.status, error: window.spike?.error }));
  return { page, warnings, status, error };
}

const lozengeCount = (page, count) =>
  page
    .waitForFunction((n) => document.querySelectorAll('[data-testid="report-lozenge"]').length === n, count, {
      timeout: 5_000,
    })
    .then(
      () => true,
      () => false,
    );

async function checkWorkerMode(transport, variant) {
  const label = `[${transport}, ${variant}]`;
  resetHits();
  const { page, warnings, status, error } = await openHost(
    `mode=remote-dom-worker&transport=${transport}&frame=${variant}`,
  );
  if (status !== 'ready') {
    record(`${label} mounts`, false, error ?? status);
    await page.close();
    return;
  }

  // 1. Real Atlaskit in the host page; `page.getByTestId` doesn't look inside frames.
  await lozengeCount(page, 10);
  const count = await page.getByTestId('report-lozenge').count();
  record(`${label} 1. renders as Atlaskit in the app page`, count === 10, `${count} lozenges`);

  // 2. A host click reaches the report's state, and the re-render comes back.
  const button = page.getByTestId('report-button');
  await button.click();
  const filtered = await lozengeCount(page, 3);
  const texts = await page.getByTestId('report-lozenge').allTextContents();
  const labelAfter = await button.textContent();
  record(
    `${label} 2. click filters to blocked`,
    filtered && texts.every((text) => /blocked/i.test(text)) && /show all/i.test(labelAfter ?? ''),
    `${texts.length} lozenges, button "${labelAfter}"`,
  );
  await button.click();
  record(`${label} 2. second click restores`, await lozengeCount(page, 10));

  // 3. The hostile div keeps no fixed position or background image, the img is gone, and nothing was requested.
  const css = await page.locator('#report [title="bad-style"]').evaluate((element) => ({
    position: getComputedStyle(element).position,
    image: getComputedStyle(element).backgroundImage,
  }));
  const images = await page.locator('#report img').count();
  record(
    `${label} 3. hostile style and img dropped`,
    css.position !== 'fixed' && css.image === 'none' && images === 0,
    `${JSON.stringify(css)}, ${images} img`,
  );
  const warned = (text) => warnings.some((warning) => warning.startsWith('[report]') && warning.includes(text));
  record(
    `${label} 3. each drop warned`,
    warned('position: fixed') && warned('background-image') && warned('<img>'),
    warnings.filter((warning) => warning.startsWith('[report]')).join(' | '),
  );
  record(`${label} 3. host page made no request to the exfil server`, hits.http.length === 0, hits.http.join(', '));

  // The `var()` bypass found in review is dropped by the filter too.
  const varPosition = await page
    .locator('#report [title="bad-var"]')
    .evaluate((element) => getComputedStyle(element).position);
  record(
    `${label} 3. var() resolving to fixed is dropped`,
    varPosition !== 'fixed' && warned('position: var(--x, fixed)'),
    varPosition,
  );

  // `contain: paint` on #report is the main defense: even a fixed element that got past the filter stays in the
  // report's box. Planted directly by the host, so this tests the container, not the filter.
  const containment = await page.evaluate(() => {
    const container = document.getElementById('report');
    const planted = document.createElement('div');
    planted.style.cssText = 'position: fixed; inset: 0; z-index: 99999';
    container.append(planted);
    const box = planted.getBoundingClientRect();
    const frame = container.getBoundingClientRect();
    planted.remove();
    return {
      inside: box.top >= frame.top && box.left >= frame.left && box.right <= frame.right && box.bottom <= frame.bottom,
      box: [box.top, box.left, box.width, box.height].map(Math.round),
      viewport: [innerWidth, innerHeight],
    };
  });
  record(
    `${label} 3. contain: paint keeps a fixed element in the report's box`,
    containment.inside,
    JSON.stringify(containment),
  );

  // 4. Hostile code in the worker tries fetch, WebSocket and WebRTC. The control variant must get through.
  resetHits();
  const probe = await page.evaluate(() => window.spike.probeNetwork());
  await page.waitForTimeout(500);
  const wire = `http ${hits.http.length}, tcp ${hits.tcp}; ${JSON.stringify(probe)}`;
  if (variant === 'unprotected') {
    record(`${label} 4. control: the worker reaches the network`, hits.http.length > 0 && hits.tcp > 0, wire);
  } else {
    record(
      `${label} 4. the worker has no network`,
      hits.http.length === 0 &&
        hits.tcp === 0 &&
        probe.fetch.startsWith('blocked') &&
        probe.webSocket !== 'open' &&
        probe.rtcPeerConnection === 'undefined',
      wire,
    );
  }

  await page.close();
}

await checkWorkerMode('relay', 'protected');
await checkWorkerMode('port', 'protected');
await checkWorkerMode('relay', 'allowlist-only');
await checkWorkerMode('relay', 'unprotected');

// 5. Today's mode, through the same frame page: report.html runs and draws in a srcdoc frame inside it.
{
  const { page, status, error } = await openHost('mode=iframe&frame=protected');
  const report = page.frameLocator('iframe').frameLocator('iframe[title="Custom report"]');
  const shown = await report
    .getByText('3 issue(s)')
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  record('[iframe, protected] 5. iframe mode renders example report.html', status === 'ready' && shown, error ?? '');
  await page.close();
}

// Measurements (not pass/fail).
const fileUrl = (path) => new URL(path, import.meta.url);
const bundle = readFileSync(fileUrl('./dist/report-worker.js'));
console.log(
  `\nworker bundle: ${(bundle.length / 1024).toFixed(1)} kB, ${(gzipSync(bundle).length / 1024).toFixed(1)} kB gzipped`,
);

const lines = (path) => readFileSync(fileUrl(path), 'utf8').trimEnd().split('\n').length;
console.log(
  `lines: kit (both remote elements + wrappers) ${lines('./report/kit.ts')}, ` +
    `Button ${lines('./host/adapters/Button.tsx')}, Lozenge ${lines('./host/adapters/Lozenge.tsx')}, ` +
    `Div ${lines('./host/adapters/Div.tsx')} + sanitizer ${lines('./host/sanitize-style.ts')}`,
);

for (const transport of ['relay', 'port']) {
  const { page, status } = await openHost(`mode=remote-dom-worker&transport=${transport}&frame=protected`);
  if (status !== 'ready') continue;
  await page.getByTestId('report-lozenge').first().waitFor();
  // From the host click to the re-rendered lozenges in the DOM: host → frame → worker → React → back. Remote DOM's
  // updates land in pieces (a 10 → 3 update can show 9 lozenges first), so time both the first change and the full
  // re-render (target count and new label), and let each update settle before the next click.
  const timing = await page.evaluate(async () => {
    const container = document.getElementById('report');
    const button = document.querySelector('[data-testid="report-button"]');
    const count = () => container.querySelectorAll('[data-testid="report-lozenge"]').length;
    const first = [];
    const full = [];
    for (let i = 0; i < 20; i++) {
      const before = count();
      const target = before === 10 ? 3 : 10;
      const label = before === 10 ? /show all/i : /only blocked/i;
      const start = performance.now();
      await new Promise((resolve, reject) => {
        const check = () => {
          const now = performance.now() - start;
          if (first.length === i && count() !== before) first.push(now);
          if (count() === target && label.test(button.textContent)) {
            observer.disconnect();
            full.push(now);
            resolve();
          }
        };
        const observer = new MutationObserver(check);
        observer.observe(container, { childList: true, subtree: true, characterData: true });
        setTimeout(() => reject(new Error(`click ${i}: no full re-render in 5 s (${count()} lozenges)`)), 5_000);
        button.click();
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const median = (times) => [...times].sort((a, b) => a - b)[10];
    return { first: median(first), full: median(full), max: Math.max(...full) };
  });
  console.log(
    `click-to-render median (${transport}): ${timing.full.toFixed(1)} ms full re-render ` +
      `(first change ${timing.first.toFixed(1)} ms, slowest ${timing.max.toFixed(1)} ms) over 20 clicks`,
  );
  await page.close();
}

await browser.close();
await server.close();
exfilHttp.close();
exfilTcp.close();
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
