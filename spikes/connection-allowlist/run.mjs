import { chromium } from 'playwright';
import { APP_PORT, hits, resetHits, scenarios, server } from './server.mjs';

const channel = process.env.CHANNEL ?? 'chrome';
const browser = await chromium.launch({ channel, headless: process.env.HEADED !== '1' });
console.log(`browser: ${channel} ${browser.version()}\n`);

for (const path of scenarios) {
  resetHits();
  const page = await browser.newPage();
  const issues = [];
  page.on('console', (m) => issues.push(m.text()));
  await page.goto(`http://127.0.0.1:${APP_PORT}${path}`);
  await page.waitForFunction(() => window.__done, null, { timeout: 30000 }).catch(() => issues.push('TIMEOUT'));
  await page.waitForTimeout(500);
  const results = await page.evaluate(() => window.__results);
  console.log(`=== ${path}`);
  for (const r of results) console.log('  page:', JSON.stringify(r));
  console.log('  wire: udp', JSON.stringify(hits.udp), 'tcp', JSON.stringify(hits.tcp), 'http', JSON.stringify(hits.http));
  for (const i of issues.filter((t) => /allowlist|blocked|refused/i.test(t)).slice(0, 6)) console.log('  console:', i.slice(0, 200));
  console.log();
  await page.close();
}

await browser.close();
server.close();
process.exit(0);
