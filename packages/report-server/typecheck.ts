/**
 * Type-checks an upload against the SDK's types: the bundler drops types without checking them, so without this a call
 * to something that doesn't exist would be "Built" and only fail in the user's browser.
 */
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SDK_TYPES = fileURLToPath(new URL('../report-sdk/template/src/report-sdk.d.ts', import.meta.url));
const REPORT = '/report.ts';
const MAX_ERRORS = 20;

/** As in the template's tsconfig.json. No `types`: this server's own packages aren't the report's. */
const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  // As the bundler sees it: a report has no exports, but its names still aren't globals.
  moduleDetection: ts.ModuleDetectionKind.Force,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};

const LIB_DIR = dirname(ts.getDefaultLibFilePath(OPTIONS));
/** Only these can be read: a `/// <reference>` or `import()` type must not reach this machine's other files. */
const isAllowed = (path: string) => path === SDK_TYPES || (dirname(path) === LIB_DIR && /\/lib\.[\w.]+$/.test(path));

/** The libraries and SDK types don't change while the server runs. */
const parsed = new Map<string, ts.SourceFile>();
let previous: ts.Program | undefined;

/** The errors, one per line with its line number; empty if there are none. */
export function typeErrors(source: string): string[] {
  const host: ts.CompilerHost = {
    getSourceFile(path, languageVersion) {
      if (path === REPORT) return ts.createSourceFile(path, source, languageVersion);
      if (!isAllowed(path)) return undefined;
      if (!parsed.has(path)) parsed.set(path, ts.createSourceFile(path, readFileSync(path, 'utf8'), languageVersion));
      return parsed.get(path);
    },
    fileExists: (path) => path === REPORT || isAllowed(path),
    readFile: (path) => (path === REPORT ? source : isAllowed(path) ? readFileSync(path, 'utf8') : undefined),
    directoryExists: () => false,
    getDirectories: () => [],
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getDefaultLibLocation: () => LIB_DIR,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (path) => path,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    writeFile: () => {},
  };
  const program = ts.createProgram([REPORT, SDK_TYPES], OPTIONS, host, previous);
  previous = program;

  const report = program.getSourceFile(REPORT)!;
  const errors = [...program.getSyntacticDiagnostics(report), ...program.getSemanticDiagnostics(report)];
  const lines = errors.slice(0, MAX_ERRORS).map(({ start, messageText }) => {
    const line = report.getLineAndCharacterOfPosition(start ?? 0).line + 1;
    return `Line ${line}: ${ts.flattenDiagnosticMessageText(messageText, '\n  ')}`;
  });
  if (errors.length > MAX_ERRORS) lines.push(`…and ${errors.length - MAX_ERRORS} more.`);
  return lines;
}
