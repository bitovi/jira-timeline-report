/**
 * A report an agent edits by hand: one `report.html`, no build. It holds what the app already reads (the file
 * declaration and the code, `host/declaration.ts`) plus its settings, and loads the preview shell:
 *
 *   <script type="application/json" id="report-manifest">{ "bridge": "2", "render": "worker" }</script>
 *   <script type="application/json" id="report-config">{ "id", "name", "jql", "loadChildren", "fields" }</script>
 *   <script type="text/plain" id="report-worker">…the report's code…</script>
 *   <script src="<app>/report-kit/shell.js"></script>
 *
 * The app ignores the last two when it runs a published file, so the file you edit is the file that is published.
 */
import { MANIFEST_ID, WORKER_BRIDGE_VERSION, WORKER_CODE_ID } from '../host/declaration';

export const CONFIG_ID = 'report-config';

export interface DraftConfig {
  /** The saved report's id: publishing the same id again updates that report. */
  id: string;
  name: string;
  jql: string;
  loadChildren: boolean;
  /** Fields to load besides the app's defaults, by display name. */
  fields: string[];
}

export interface Draft {
  config: DraftConfig;
  code: string;
}

/** As the file has them, unchecked: `null` when the script is missing. */
export interface DraftText {
  config: string | null;
  code: string | null;
}

const MAX_CODE = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEYS = ['id', 'name', 'jql', 'loadChildren', 'fields'];

export const readDraftText = (document: Document): DraftText => ({
  config: document.getElementById(CONFIG_ID)?.textContent ?? null,
  code: document.getElementById(WORKER_CODE_ID)?.textContent ?? null,
});

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max;

/**
 * Checks a draft, with messages an agent can act on. The shell uses it to show mistakes; the app uses it again because
 * any page can open a draft and send it anything.
 */
export function parseDraft(text: DraftText): Draft {
  if (typeof text?.config !== 'string') throw new Error(`The file has no <script id="${CONFIG_ID}">.`);
  if (!isText(text.code, MAX_CODE)) {
    throw new Error(`The file has no code in <script type="text/plain" id="${WORKER_CODE_ID}">, or over 5 MB of it.`);
  }

  let input: Record<string, unknown>;
  try {
    input = JSON.parse(text.config);
  } catch (error) {
    throw new Error(`#${CONFIG_ID} isn't valid JSON: ${(error as Error).message}`);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`#${CONFIG_ID} must be an object.`);

  const unknown = Object.keys(input).filter((key) => !KEYS.includes(key));
  if (unknown.length) throw new Error(`#${CONFIG_ID}: unknown "${unknown.join('", "')}". Use ${KEYS.join(', ')}.`);
  const { id, name, jql, loadChildren = false, fields = [] } = input;
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new Error(`#${CONFIG_ID}: "id" must be a UUID of this report's own, for example "${crypto.randomUUID()}".`);
  }
  if (!isText(name, 200)) throw new Error(`#${CONFIG_ID}: "name" must be text, up to 200 characters.`);
  if (!isText(jql, 5000)) throw new Error(`#${CONFIG_ID}: "jql" must be text, up to 5000 characters.`);
  if (typeof loadChildren !== 'boolean') throw new Error(`#${CONFIG_ID}: "loadChildren" must be true or false.`);
  if (!Array.isArray(fields) || fields.length > 50 || !fields.every((field) => isText(field, 200))) {
    throw new Error(`#${CONFIG_ID}: "fields" must be a list of up to 50 Jira field names.`);
  }
  return { config: { id: id.toLowerCase(), name: name.trim(), jql, loadChildren, fields }, code: text.code };
}

/** The file to publish: the same four scripts, so whoever downloads it can open and change it. */
export function draftToHtml({ config, code }: Draft, shellUrl: string): string {
  // Neither may end or reopen a script element. See `toReportHtml` in scripts/custom-reports/build-worker-report.mjs.
  const safeCode = code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const safeConfig = JSON.stringify(config, null, 2).replace(/</g, '\\u003c');
  const manifest = JSON.stringify({ bridge: WORKER_BRIDGE_VERSION, render: 'worker' });
  return (
    '<!doctype html>\n<meta charset="utf-8">\n' +
    `<script type="application/json" id="${MANIFEST_ID}">${manifest}</script>\n` +
    `<script type="application/json" id="${CONFIG_ID}">\n${safeConfig}\n</script>\n` +
    `<script type="text/plain" id="${WORKER_CODE_ID}">${safeCode}</script>\n` +
    `<script src="${encodeURI(shellUrl)}"></script>\n`
  );
}

/** What the app's Sources panel saves for a custom report; it fills in every other setting with its defaults. */
export function customReportQueryParams({
  jql,
  loadChildren,
  childJql,
  fields,
}: {
  jql: string;
  loadChildren?: boolean;
  childJql?: string;
  fields?: string[];
}): string {
  const params = new URLSearchParams({
    jql,
    loadChildren: String(Boolean(loadChildren)),
    childJQL: childJql ?? '',
    primaryReportType: 'custom',
  });
  // The app loads these for the report besides its defaults (route data `customReportFields`).
  if (fields?.length) params.set('customReportFields', JSON.stringify(fields));
  return params.toString();
}
