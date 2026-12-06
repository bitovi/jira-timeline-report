// Opens a saved custom report in the local app and reports what it rendered (spec/045).
//
// Drives the Chrome from launch-chrome.sh. The report runs in an opaque-origin frame, so
// `iframe.contentDocument` is null and Playwright's connectOverCDP doesn't see the frame; this
// evaluates inside it through the frame's own CDP target instead.
//
// Usage:
//   node scripts/custom-reports/inspect-report.mjs --report <saved report id>
//        [--eval '<expression run inside the report frame>'] [--screenshot out.png]
//        [--app http://localhost:5173] [--port 9333] [--timeout 30000]
// Prints JSON: { url, header, messages, frame: { origin, text, eval } }. Exits 1 if nothing ran.
import { chromium } from '@playwright/test';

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

async function evaluateInTarget(target, expression) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const reply = await new Promise((resolve) => {
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id === 1) resolve(message);
    };
    ws.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true },
      }),
    );
  });
  ws.close();
  const { result, exceptionDetails } = reply.result ?? {};
  if (exceptionDetails) return { error: exceptionDetails.exception?.description ?? exceptionDetails.text };
  return result?.value;
}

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
  /report\.html from|Attach a report\.html|Custom reports need|Save this report first|could not|tried to leave/i;
let messages = [];
for (const end = Date.now() + timeout; Date.now() < end; await sleep(500)) {
  messages = await page.getByText(settled).allInnerTexts();
  if (messages.length) break;
}
const header = messages.find((text) => /report\.html from/.test(text)) ?? null;

// The report frame is its own CDP target (out-of-process), a child of this page's target.
let frame = null;
if (header) {
  const session = await context.newCDPSession(page);
  const { targetInfo } = await session.send('Target.getTargetInfo');
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(500)) {
    const targets = await (await fetch(`${cdpBase}/json/list`)).json();
    const target = targets.find(
      (t) => t.type === 'iframe' && t.url === 'about:srcdoc' && (!t.parentId || t.parentId === targetInfo.targetId),
    );
    if (target) {
      frame = await evaluateInTarget(
        target,
        '({ origin: self.origin, text: document.body ? document.body.innerText : "" })',
      );
      if (args.eval) frame.eval = await evaluateInTarget(target, args.eval);
      break;
    }
  }
}

if (args.screenshot) await page.locator('#react-report-container').screenshot({ path: args.screenshot });

console.log(JSON.stringify({ url, header, messages, frame }, null, 2));
process.exit(header && frame ? 0 : 1);
