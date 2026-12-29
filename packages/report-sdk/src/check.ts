/**
 * The static check for worker custom reports (spec/045 decision D3, author-harness.md).
 *
 * A guardrail for honest mistakes, **not** the security boundary. The sandbox is the boundary: a `blob:` worker under
 * the frame's CSP, an opaque origin and the renderer's blocklist (docs/custom-reports-worker.md). Code can always hide
 * what it does from a static check (`self['fe' + 'tch']`), so this never decides that a report is safe; it tells an
 * author, early and with a line number, about things the sandbox will refuse or that look like an escape attempt.
 *
 * It reads what is shipped: the built `report.html`, and each bundled module's own code from the build.
 * - The author's own modules: errors and warnings.
 * - Known libraries (React, Preact, …): skipped, but listed.
 * - Any other library: checked too, with its findings lowered to warnings and named, so nothing is hidden.
 */
import { parse, type Node } from 'acorn';
import { fullAncestor } from 'acorn-walk';
import { TraceMap, originalPositionFor, type SourceMapInput } from '@jridgewell/trace-mapping';

export type Severity = 'error' | 'warning';

export interface Finding {
  severity: Severity;
  rule: string;
  message: string;
  /** The module the finding is in, relative to the report's folder when it can be, else the package name. */
  file?: string;
  line?: number;
  column?: number;
}

export interface CheckInput {
  /** The built report.html. */
  html: string;
  /**
   * Each bundled module's own code (`bundleWorkerReport`). The author's files come as their whole transformed source,
   * with a source map, so findings point at the lines they wrote.
   */
  modules: { id: string; code: string; map?: SourceMapInput }[];
  /** The report's folder, to show short file names. */
  projectDir?: string;
}

export interface CheckResult {
  ok: boolean;
  findings: Finding[];
  /** Library packages bundled into the report, and whether their code was checked. */
  packages: { name: string; checked: boolean }[];
  bytes: number;
}

/** Libraries known to do nothing the sandbox refuses; skipped so their internals don't bury the author's findings. */
export const KNOWN_PACKAGES = new Set(['react', 'react-dom', 'scheduler', 'preact', 'preact/hooks', '@preact/signals']);

/** Over this the file is refused; over the lower one, a warning. The app parses the whole file on every open. */
export const MAX_BYTES = 5 * 1024 * 1024;
export const WARN_BYTES = 1024 * 1024;

/** Globals that reach the network or start code the frame doesn't control. */
const NETWORK_GLOBALS = new Map<string, string>([
  ['fetch', 'Worker reports have no network: `fetch` is blocked. Use the issues passed to `onIssues`.'],
  ['XMLHttpRequest', 'Worker reports have no network: `XMLHttpRequest` is blocked.'],
  ['WebSocket', 'Worker reports have no network: `WebSocket` is blocked.'],
  ['EventSource', 'Worker reports have no network: `EventSource` is blocked.'],
  ['WebTransport', 'Worker reports have no network: `WebTransport` is blocked.'],
  ['RTCPeerConnection', 'Worker reports have no network: WebRTC is not available.'],
  ['importScripts', 'Worker reports load no scripts: bundle everything into the one file.'],
  ['Worker', 'A report cannot start workers of its own.'],
  ['SharedWorker', 'A report cannot start workers of its own.'],
]);
const GLOBAL_OBJECTS = new Set(['self', 'globalThis', 'window']);
const TIMERS = new Set(['setTimeout', 'setInterval']);

/** Hosts a link or image may point at: the viewer's Jira site. Anything else is dropped by the frame. */
const JIRA_HOST = /^https?:\/\/[^/\s"'`]*\.(atlassian\.net|jira\.com)(\/|$)/i;
const URL_IN_TEXT = /https?:\/\/[^\s"'`<>)]+/gi;
/** XML namespaces and spec URLs that libraries carry as plain strings; they are never fetched. */
const HARMLESS_URLS =
  /^https?:\/\/(www\.w3\.org|reactjs\.org|react\.dev|github\.com\/facebook|developer\.mozilla\.org)\//i;

const STRING_RULES: { rule: string; test: RegExp; message: string }[] = [
  {
    rule: 'inline-handler',
    test: /<[a-z][^>]*\son[a-z]+\s*=/i,
    message: 'Inline `on…=` attributes are dropped. Use `addEventListener` (or your framework’s handlers).',
  },
  { rule: 'javascript-url', test: /javascript:/i, message: '`javascript:` URLs are dropped.' },
  { rule: 'svg', test: /<svg[\s>]/i, message: '`<svg>` isn’t drawn yet (spec/045 § 0 row 10). Use HTML and CSS.' },
  { rule: 'iframe', test: /<iframe[\s>]/i, message: '`<iframe>` is dropped.' },
  { rule: 'image', test: /<img[\s>]/i, message: '`<img>` shows nothing yet: `src` is dropped (icons are planned).' },
  {
    rule: 'viewport-height',
    test: /\b100vh\b/,
    message:
      'The frame grows to fit its content, so `100vh` keeps growing until the frame stops it. Use a fixed height.',
  },
];

const packageName = (id: string): string | undefined => {
  const index = id.lastIndexOf('/node_modules/');
  if (index < 0) return undefined;
  const parts = id.slice(index + '/node_modules/'.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
};

const shortName = (id: string, projectDir?: string) =>
  projectDir && id.startsWith(projectDir) ? id.slice(projectDir.length).replace(/^\//, '') : id;

type Located = Omit<Finding, 'file'>;

/** Checks one module's code; with `map`, positions are the original file's. Exported for tests. */
export function checkCode(code: string, map?: SourceMapInput): Located[] {
  const trace = map ? new TraceMap(map) : undefined;
  const found: Located[] = [];
  let ast: Node;
  try {
    ast = parse(code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true,
      allowReturnOutsideFunction: true,
    });
  } catch (error) {
    return [{ severity: 'error', rule: 'parse', message: `Couldn't parse the code: ${(error as Error).message}` }];
  }
  const add = (severity: Severity, rule: string, message: string, node: any) => {
    let line: number | undefined = node.loc?.start.line;
    let column: number | undefined = node.loc?.start.column;
    if (trace && line !== undefined) {
      const original = originalPositionFor(trace, { line, column: column ?? 0 });
      if (original.line !== null) [line, column] = [original.line, original.column ?? 0];
    }
    found.push({ severity, rule, message, line, column });
  };

  fullAncestor(ast, (node: any, _state: unknown, ancestors: any[]) => {
    const parent = ancestors[ancestors.length - 2];

    if (node.type === 'Identifier' && isReference(node, parent)) {
      const message = NETWORK_GLOBALS.get(node.name);
      if (message) add('error', `global:${node.name}`, message, node);
      if (node.name === 'eval') add('error', 'eval', '`eval` is refused: the frame allows no dynamic code.', node);
      if (node.name === 'postMessage') {
        add(
          'error',
          'post-message',
          'Talk to the app only through `reportSdk.connectReport()`, not `postMessage`.',
          node,
        );
      }
    }

    if (node.type === 'MemberExpression' && node.object.type === 'Identifier' && GLOBAL_OBJECTS.has(node.object.name)) {
      if (node.computed && !(node.property.type === 'Literal' && typeof node.property.value === 'string')) {
        add(
          'error',
          'computed-global',
          `Computed access on \`${node.object.name}[…]\` can't be checked. Name what you use.`,
          node,
        );
      } else {
        const name = node.computed ? node.property.value : node.property.name;
        const message = NETWORK_GLOBALS.get(name);
        if (message) add('error', `global:${name}`, message, node);
        if (name === 'eval') add('error', 'eval', '`eval` is refused: the frame allows no dynamic code.', node);
        if (name === 'postMessage') {
          add(
            'error',
            'post-message',
            'Talk to the app only through `reportSdk.connectReport()`, not `postMessage`.',
            node,
          );
        }
      }
    }

    if (node.type === 'MemberExpression' && !node.computed && node.property.name === 'sendBeacon') {
      add('error', 'global:sendBeacon', 'Worker reports have no network: `sendBeacon` is blocked.', node);
    }

    if ((node.type === 'NewExpression' || node.type === 'CallExpression') && node.callee.type === 'Identifier') {
      if (node.callee.name === 'Function') {
        add('error', 'function-constructor', '`Function(…)` is refused: the frame allows no dynamic code.', node);
      }
      if (TIMERS.has(node.callee.name) && isStringLike(node.arguments[0])) {
        add('error', 'string-timer', `\`${node.callee.name}\` with a string is refused. Pass a function.`, node);
      }
    }

    if (node.type === 'ImportExpression') {
      add('error', 'dynamic-import', '`import()` is refused: bundle everything into the one file.', node);
    }

    if (node.type === 'Literal' && typeof node.value === 'string') checkText(node.value, node, add);
    if (node.type === 'TemplateElement') checkText(node.value.cooked ?? node.value.raw, node, add);
  });
  return found;
}

const isStringLike = (node: any) =>
  node && ((node.type === 'Literal' && typeof node.value === 'string') || node.type === 'TemplateLiteral');

/** Whether an identifier reads a variable, rather than naming a property, key, label or a new binding. */
function isReference(node: any, parent: any): boolean {
  if (!parent) return true;
  switch (parent.type) {
    case 'MemberExpression':
      return parent.object === node || parent.computed;
    case 'Property':
    case 'PropertyDefinition':
    case 'MethodDefinition':
      // acorn-walk visits a key only when it's computed; a value (shorthand included) is a read.
      return parent.value === node || (parent.computed && parent.key === node);
    case 'VariableDeclarator':
      return parent.init === node;
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
      return parent.body === node;
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
      return false;
    default:
      return true;
  }
}

function checkText(
  text: string,
  node: any,
  add: (severity: Severity, rule: string, message: string, node: any) => void,
) {
  for (const url of text.match(URL_IN_TEXT) ?? []) {
    if (JIRA_HOST.test(url) || HARMLESS_URLS.test(url)) continue;
    add(
      'warning',
      'external-url',
      `\`${url.slice(0, 80)}\` isn't on the Jira site: links to it render as text, and images or styles from it don't load.`,
      node,
    );
  }
  for (const { rule, test, message } of STRING_RULES) if (test.test(text)) add('warning', rule, message, node);
}

/**
 * Checks a built report. `html` is read with the app's own declaration parser, so a file this passes is one the app
 * would try to run. Needs a `DOMParser` (the browser's, or jsdom's in Node).
 */
export async function checkReport({ html, modules, projectDir }: CheckInput): Promise<CheckResult> {
  const { readFileDeclaration, extractWorkerCode } = await import('../../../src/report-sdk/host/declaration');
  const findings: Finding[] = [];
  const bytes = Buffer.byteLength(html);

  try {
    readFileDeclaration(html);
    if (!extractWorkerCode(html)) {
      findings.push({ severity: 'error', rule: 'structure', message: 'The file has no `#report-worker` code.' });
    }
  } catch (error) {
    findings.push({ severity: 'error', rule: 'declaration', message: (error as Error).message });
  }
  const workerScripts = html.match(/id=["']?report-worker["'\s>]/g)?.length ?? 0;
  if (workerScripts > 1) {
    findings.push({ severity: 'error', rule: 'structure', message: 'The file has more than one `#report-worker`.' });
  }
  if (bytes > MAX_BYTES) {
    findings.push({
      severity: 'error',
      rule: 'size',
      message: `The file is ${mb(bytes)}; the limit is ${mb(MAX_BYTES)}.`,
    });
  } else if (bytes > WARN_BYTES) {
    findings.push({
      severity: 'warning',
      rule: 'size',
      message: `The file is ${mb(bytes)}; it is parsed on every open.`,
    });
  }

  const packages = new Map<string, boolean>();
  for (const { id, code, map } of modules) {
    if (id.startsWith('\0')) continue; // bundler helpers
    const name = packageName(id);
    if (name && (KNOWN_PACKAGES.has(name) || [...KNOWN_PACKAGES].some((known) => name === known.split('/')[0]))) {
      packages.set(name, false);
      continue;
    }
    if (name) packages.set(name, true);
    for (const finding of checkCode(code, map)) {
      findings.push({
        ...finding,
        severity: name ? 'warning' : finding.severity,
        message: name ? `In the library "${name}": ${finding.message}` : finding.message,
        file: name ?? shortName(id, projectDir),
      });
    }
  }

  return {
    ok: !findings.some((finding) => finding.severity === 'error'),
    findings,
    packages: [...packages].map(([name, checked]) => ({ name, checked })).sort((a, b) => a.name.localeCompare(b.name)),
    bytes,
  };
}

const mb = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Human-readable lines, errors first. */
export function formatResult(result: CheckResult): string {
  const order = (finding: Finding) => (finding.severity === 'error' ? 0 : 1);
  const lines = [...result.findings]
    .sort((a, b) => order(a) - order(b))
    .map((finding) => {
      const where = finding.file
        ? `${finding.file}${finding.line ? `:${finding.line}:${(finding.column ?? 0) + 1}` : ''}  `
        : '';
      return `${finding.severity === 'error' ? 'error  ' : 'warning'}  ${where}${finding.message}  [${finding.rule}]`;
    });
  const errors = result.findings.filter((finding) => finding.severity === 'error').length;
  const warnings = result.findings.length - errors;
  const skipped = result.packages.filter((pkg) => !pkg.checked).map((pkg) => pkg.name);
  lines.push(
    `${errors} error(s), ${warnings} warning(s). ${mb(result.bytes)}.` +
      (skipped.length ? ` Known libraries not checked: ${skipped.join(', ')}.` : ''),
  );
  lines.push('This check catches mistakes; the sandbox is what keeps reports safe (docs/custom-reports-worker.md).');
  return lines.join('\n');
}
