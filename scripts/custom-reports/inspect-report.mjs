// Opens a saved custom report in the local app and reports what it rendered (spec/045).
//
// Drives the Chrome from launch-chrome.sh. The report runs in an opaque-origin `srcdoc` frame inside
// the report frame page (served by the auth server), so `iframe.contentDocument` is null and
// Playwright's connectOverCDP doesn't see it; this evaluates inside it over CDP instead
// (report-frame-cdp.mjs).
//
// Usage:
//   node scripts/custom-reports/inspect-report.mjs --report <saved report id>
//        [--eval '<expression run inside the report frame>'] [--screenshot out.png]
//        [--app http://localhost:5173] [--port 9333] [--timeout 30000]
// Prints JSON: { url, header, messages, frame: { origin, text, eval } }. Exits 1 if nothing ran.
import { chromium } from '@playwright/test';
import { evaluateInReport, findReportFrameTarget } from './report-frame-cdp.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) args[process.argv[i].slice(2)] = process.argv[++i];
}
const reportId = args.report;
const app = args.app ?? 'http://localhost:5173';
const port = args.port ?? '9333';
const timeout = Number(args.timeout ?? 30000);

if (!reportId) {
  console.error('Usage: node scripts/custom-reports/inspect-report.mjs --report <saved report id> [--eval expr]');
  process.exit(2);
}

const cdpBase = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let browser;
try {
  browser = await chromium.connectOverCDP(cdpBase);
} catch {
  console.error(`No Chrome on port ${port}. Run scripts/custom-reports/launch-chrome.sh and log in first.`);
  process.exit(1);
}
const context = browser.contexts()[0];
const page = context.pages().find((p) => p.url().startsWith(app)) ?? (await context.newPage());
const url = `${app}/?report=${encodeURIComponent(reportId)}`;
await page.goto(url);

// The header line, or one of the report's own messages, appears once the file lookup settles.
const settled =
  /report\.html from|Attach a report\.html|Custom reports need|Save this report first|could not|tried to leave|Chrome or Edge/i;
let messages = [];
for (const end = Date.now() + timeout; Date.now() < end; await sleep(500)) {
  messages = await page.getByText(settled).allInnerTexts();
  if (messages.length) break;
}
const header = messages.find((text) => /report\.html from/.test(text)) ?? null;

// The frame page is a CDP target of this page; the report runs in a child frame of it, which exists
// only once the page has checked the browser and the app has sent the report. Waits for the report to
// draw something (it gets its issues just after it loads), or uses what it has at the timeout.
let frame = null;
let target = null;
if (header) {
  const session = await context.newCDPSession(page);
  const { targetInfo } = await session.send('Target.getTargetInfo');
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(500)) {
    target = await findReportFrameTarget(cdpBase, targetInfo.targetId);
    const found =
      target &&
      (await evaluateInReport(target, '({ origin: self.origin, text: document.body ? document.body.innerText : "" })'));
    if (found) frame = found.error ? { error: found.error } : found.value;
    if (frame && (frame.error || frame.text)) break;
  }
  if (frame && args.eval) {
    const evaluated = await evaluateInReport(target, args.eval);
    frame.eval = evaluated?.error ? { error: evaluated.error } : evaluated?.value;
  }
}

if (args.screenshot) await page.locator('#react-report-container').screenshot({ path: args.screenshot });

console.log(JSON.stringify({ url, header, messages, frame }, null, 2));
process.exit(header && frame ? 0 : 1);
