/**
 * The file declaration (spec/045 § 0 row 17): what a `report.html` was built for, read before it runs.
 * Documented in docs/custom-reports-worker.md § The file declaration; update it with any change here.
 *
 *   <script type="application/json" id="report-manifest">{ "bridge": "2", "render": "worker" }</script>
 *   <script type="text/plain" id="report-worker">…the report's code, never run by the app page…</script>
 *
 * Only worker reports run: iframe reports are shelved (spec/045 § 0 row 1). Bridge 2 means the app injects the
 * worker SDK (`reportSdk.connectReport`); files built for the bridge 1 preview bundled their own and must be rebuilt.
 *
 * Parsed with `DOMParser`, which builds an inert document: nothing in the file runs on the app page.
 */
export const MANIFEST_ID = 'report-manifest';
export const WORKER_CODE_ID = 'report-worker';
export const WORKER_BRIDGE_VERSION = '2';

export type RenderMode = 'worker';

export interface FileDeclaration {
  render: RenderMode;
}

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const IFRAME_SHELVED =
  "This report.html has no worker declaration. Iframe reports aren't supported; rebuild it as a worker report " +
  '(`{ "bridge": "2", "render": "worker" }`).';
const OLDER_PREVIEW = 'This report was built for an older preview; rebuild it with the current template.';

/** Throws on a declaration this app can't run, so the reason can be shown instead of a broken report. */
export function readFileDeclaration(html: string): FileDeclaration {
  const text = parse(html).getElementById(MANIFEST_ID)?.textContent;
  if (!text) throw new Error(IFRAME_SHELVED);

  let manifest: { render?: unknown; bridge?: unknown };
  try {
    manifest = JSON.parse(text) ?? {};
  } catch {
    throw new Error(`The report's file declaration (#${MANIFEST_ID}) isn't valid JSON.`);
  }
  const { render = 'iframe', bridge } = manifest;
  if (render === 'iframe') throw new Error(IFRAME_SHELVED);
  if (render === 'remote-dom-worker' || bridge === '1') throw new Error(OLDER_PREVIEW);
  if (render !== 'worker') {
    throw new Error(`This report was built for a renderer this app doesn't have: "${String(render)}".`);
  }
  if (bridge !== WORKER_BRIDGE_VERSION) {
    throw new Error(`This report speaks bridge version "${String(bridge)}", which this app doesn't support.`);
  }
  return { render };
}

/** A worker report's code, or `undefined` if the file has none. */
export function extractWorkerCode(html: string): string | undefined {
  const code = parse(html).getElementById(WORKER_CODE_ID)?.textContent;
  return code?.trim() ? code : undefined;
}
