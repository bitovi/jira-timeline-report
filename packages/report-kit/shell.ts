/**
 * `shell.js`: what a `report.html` loads (src/report-sdk/draft/file.ts). Tiny, because the preview reloads the file once
 * a second in a hidden frame to see whether it changed: a local page can't read its own file any other way. That copy
 * only sends back what the file says; the visible one loads the preview.
 */
import { readDraftText } from '@app/report-sdk/draft/file';
import type { DraftProbe } from '@app/report-sdk/draft/protocol';

const { src } = document.currentScript as HTMLScriptElement;

document.addEventListener('DOMContentLoaded', () => {
  if (location.hash === '#probe') {
    if (parent !== window) {
      parent.postMessage({ type: 'report-draft:probe', file: readDraftText(document) } satisfies DraftProbe, '*');
    }
    return;
  }
  const preview = document.createElement('script');
  preview.src = new URL('./preview.js', src).href;
  document.body.append(preview);
});
