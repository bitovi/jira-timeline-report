/**
 * The file declaration (spec/045 handoff §5): what a `report.html` was built for, read before it runs.
 * Documented in docs/custom-reports-worker.md § The file declaration; update it with any change here.
 *
 *   <script type="application/json" id="report-manifest">{ "bridge": "1", "render": "remote-dom-worker" }</script>
 *
 * A file with no declaration is an iframe report (bridge 1, the `issues` push). A worker report also
 * carries its code, as text the browser never runs:
 *
 *   <script type="text/plain" id="report-worker">…bundled worker code…</script>
 *
 * Parsed with `DOMParser`, which builds an inert document: nothing in the file runs on the app page.
 */
export const MANIFEST_ID = 'report-manifest';
export const WORKER_CODE_ID = 'report-worker';

export type RenderMode = 'iframe' | 'remote-dom-worker';

export interface FileDeclaration {
  render: RenderMode;
}

const RENDER_MODES = new Set<string>(['iframe', 'remote-dom-worker']);

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

/** Throws on a declaration this app can't run, so the reason can be shown instead of a broken report. */
export function readFileDeclaration(html: string): FileDeclaration {
  const text = parse(html).getElementById(MANIFEST_ID)?.textContent;
  if (!text) return { render: 'iframe' };

  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error(`The report's file declaration (#${MANIFEST_ID}) isn't valid JSON.`);
  }
  const render = (manifest as { render?: unknown })?.render ?? 'iframe';
  if (typeof render !== 'string' || !RENDER_MODES.has(render)) {
    throw new Error(`This report was built for a renderer this app doesn't have: "${String(render)}".`);
  }
  const bridge = (manifest as { bridge?: unknown }).bridge;
  if (bridge !== undefined && bridge !== '1') {
    throw new Error(`This report speaks bridge version "${String(bridge)}", which this app doesn't support.`);
  }
  return { render: render as RenderMode };
}

/** A worker report's code, or `undefined` if the file has none. */
export function extractWorkerCode(html: string): string | undefined {
  const code = parse(html).getElementById(WORKER_CODE_ID)?.textContent;
  return code?.trim() ? code : undefined;
}
