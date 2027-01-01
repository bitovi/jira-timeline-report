/**
 * `preview.js`: draws a local `report.html` with sample data in the app's own sandboxed frame, redraws it when the file
 * changes, and passes each version to the app tab the user opened for their own Jira data.
 */
import { mountWorkerFrame, type MountedWorkerFrame } from '@app/report-sdk/host/worker-frame';
import { parseDraft, readDraftText, type DraftText } from '@app/report-sdk/draft/file';
import {
  DRAFT_SEARCH,
  POLL_MS,
  type DraftPoll,
  type DraftProbe,
  type DraftUpdate,
} from '@app/report-sdk/draft/protocol';
import { sampleInput } from './sample';

/** `report-frame.html` with its script inlined, set by vite-plugin-report-kit.ts. */
declare const __REPORT_FRAME__: string;

const APP = new URL((document.currentScript as HTMLScriptElement).src).origin;
const PROBE_TIMEOUT_MS = 5000;

const style = document.createElement('style');
style.textContent = `
  body { margin: 0; font: 14px/1.4 system-ui, sans-serif; color: #172b4d; background: #f7f8f9; }
  #kit-bar { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; padding: 10px 16px; background: #fff;
    border-bottom: 1px solid #dfe1e6; }
  #kit-bar h1 { font-size: 16px; margin: 0; }
  #kit-bar span { color: #626f86; flex: 1; }
  #kit-bar button { font: inherit; padding: 6px 12px; border: 0; border-radius: 4px; background: #0c66e4; color: #fff;
    cursor: pointer; }
  .kit-message { margin: 12px 16px 0; padding: 8px 12px; border-radius: 4px; background: #fff7d6;
    border: 1px solid #f5cd47; overflow-wrap: anywhere; }
  .kit-message.error { background: #ffeceb; border-color: #f87168; }
  #kit-report { margin: 12px 16px 24px; padding: 16px; background: #fff; border: 1px solid #dfe1e6; border-radius: 4px; }
`;
document.head.append(style);

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, text = '') => {
  const element = document.createElement(tag);
  element.id = id;
  element.textContent = text;
  return element;
};
const bar = make('div', 'kit-bar');
const title = make('h1', 'kit-title');
const open = make('button', 'kit-open', 'Open with my Jira data');
const status = make('span', 'kit-status');
bar.append(title, status, open);
const messages = make('div', 'kit-messages');
messages.setAttribute('role', 'status');
const container = make('div', 'kit-report');
document.body.append(bar, messages, container);

const show = (text: string, kind = '') => {
  const box = document.createElement('div');
  box.className = `kit-message ${kind}`;
  box.textContent = text;
  messages.append(box);
};

const sample = sampleInput();
const frameUrl = URL.createObjectURL(new Blob([__REPORT_FRAME__], { type: 'text/html' }));
/** Differs after a reload of this page, so the app tab never mistakes a new version for one it has. */
const session = crypto.randomUUID();
let count = 0;
let current: DraftText;
let currentKey = '';
let frame: MountedWorkerFrame | undefined;

function draw(file: DraftText) {
  current = file;
  currentKey = JSON.stringify(file);
  count += 1;
  frame?.destroy();
  frame = undefined;
  messages.replaceChildren();
  status.textContent = `Sample data (${sample.issues.length} issues) · updated ${new Date().toLocaleTimeString()}`;
  try {
    const { config, code } = parseDraft(file);
    title.textContent = document.title = config.name;
    open.disabled = false;
    frame = mountWorkerFrame(container, {
      code,
      frameUrl,
      onError: (error) => show(error.message, 'error'),
      onWarn: (text) => show(`Not shown: ${text}`),
      onOpen: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
    });
    frame.sendIssues(sample.issues, sample.context, sample.data);
  } catch (error) {
    title.textContent ||= 'Report';
    open.disabled = true;
    show((error as Error).message, 'error');
  }
}

// --- watching the file ---
let probe: HTMLIFrameElement | undefined;
let probeStarted = 0;

function checkFile() {
  if (probe && Date.now() - probeStarted < PROBE_TIMEOUT_MS) return;
  probe?.remove();
  probeStarted = Date.now();
  probe = document.createElement('iframe');
  probe.hidden = true;
  // The query stops a local web server's copy from being cached; a file:// address ignores it.
  probe.src = `${location.href.split(/[?#]/)[0]}?t=${probeStarted}#probe`;
  document.body.append(probe);
}

addEventListener('message', (event: MessageEvent) => {
  if (probe && event.source === probe.contentWindow) {
    const data = event.data as DraftProbe;
    if (data?.type !== 'report-draft:probe') return;
    probe.remove();
    probe = undefined;
    // Neither script: read while the file was half written.
    if (data.file.config === null && data.file.code === null) return;
    if (JSON.stringify(data.file) !== currentKey) draw(data.file);
    return;
  }
  // The app tab. By origin, not by window: the tab outlives a reload of this page.
  if (event.origin !== APP || (event.data as DraftPoll)?.type !== 'report-draft:poll') return;
  checkFile();
  const version = `${session}:${count}`;
  if (event.data.have !== version) {
    const update: DraftUpdate = { type: 'report-draft:update', version, file: current };
    (event.source as Window).postMessage(update, APP);
  }
});

// Not `noopener`: the tab asks this page for the report through its opener.
open.addEventListener('click', () => {
  if (!window.open(`${APP}/${DRAFT_SEARCH}`, '_blank')) show('The browser blocked the new tab. Allow pop-ups here.');
});

draw(readDraftText(document));
setInterval(checkFile, POLL_MS);
