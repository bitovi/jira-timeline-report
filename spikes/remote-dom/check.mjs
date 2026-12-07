// Runs the Remote DOM spike's checks in stable Chrome (spec/045 remote-dom-worker/spike.md). Build first:
// `node spikes/remote-dom/build.mjs`. `--serve` keeps the servers running for manual viewing instead.
import { chromium } from 'playwright';
import { preview } from 'vite';
import http from 'node:http';
import net from 'node:net';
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

  // Later tasks add checks 3 and 4 here, with `page`, `warnings` and `label` in scope.

  await page.close();
}

await checkWorkerMode('relay', 'protected');
await checkWorkerMode('port', 'protected');

await browser.close();
await server.close();
exfilHttp.close();
exfilTcp.close();
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
