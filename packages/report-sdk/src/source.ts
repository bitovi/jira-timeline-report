/**
 * `report.zip`: the report's source, attached beside `report.html` so someone else can change the report. The HTML is
 * minified and has no types, comments or separate files, so it can't be edited in any useful way.
 *
 * Everyone who can see the work item can download the zip, so it holds a fixed set of files, not the whole folder:
 * notes, exported data and `.env.local` stay on the author's machine. In the other direction, a downloaded zip is
 * untrusted: anyone who can attach files can replace it. `readSource` and `new --from` drop whatever would run without
 * being asked to (Claude Code hooks, npm install scripts) or steer an agent (CLAUDE.md, skills), and use the template's.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, unzipSync, zipSync } from 'fflate';

import { CONFIG_FILE, type Project } from './project';

export const SOURCE_FILENAME = 'report.zip';

const TEMPLATE_PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '../template/package.json');
const ROOT_FILES = [CONFIG_FILE, 'package.json', 'package-lock.json', 'tsconfig.json', 'README.md'];
/** Never in the zip and not worth telling the author about: `new --from` recreates them, or they're private. */
const EXPECTED_LEFT_OUT = /^(node_modules|dist|CLAUDE\.md|\..*)$/;
/** Hidden files (`.env.local`, `.npmrc`) and the usual names for secrets and keys. */
const isPrivate = (path: string) => path.split('/').some((part) => /^\.|\.(env|pem|key)$/i.test(part));
/** Far above any real report's source; stops a zip that unpacks to gigabytes. */
export const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;

export interface ReportSource {
  /** Paths in the project folder, with `/`. */
  files: string[];
  /** Top-level files and folders that aren't in the zip, for the author to know. */
  leftOut: string[];
  /** Bundled files from outside the project folder: without them the zip doesn't build. */
  outside: string[];
}

const toPosix = (path: string) => path.split(sep).join('/');
const isInside = (path: string) => path !== '' && !path.startsWith('..') && !isAbsolute(path);

/** Files under `dir`, without dotfiles, `node_modules` or symlinks (which could point anywhere). */
function walk(root: string, dir: string): string[] {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(root, path);
    return entry.isFile() ? [path] : [];
  });
}

/**
 * The files `report.zip` gets: the config files, `src/`, the entry's folder, and anything else in the project the
 * bundle used (`modules`). Throws if one of them looks private or contains the API token. An imported file is in
 * `report.html` too, so leaving it out of the zip wouldn't be enough.
 */
export function collectSource(project: Project, modules: string[]): ReportSource {
  const root = realpathSync(project.dir);
  const files = new Set(ROOT_FILES.filter((name) => existsSync(resolve(root, name))));
  const outside: string[] = [];
  const refused = new Set<string>();

  const entryDir = toPosix(relative(project.dir, dirname(project.entry)));
  for (const dir of new Set(['src', entryDir])) {
    if (isInside(dir) && existsSync(resolve(root, dir))) walk(root, dir).forEach((file) => files.add(file));
  }
  for (const id of modules) {
    const path = id.replace(/\?.*$/, '');
    if (!isAbsolute(path) || path.includes('/node_modules/') || !existsSync(path)) continue;
    const file = relative(root, realpathSync(path));
    if (isInside(file)) {
      files.add(toPosix(file));
    } else {
      outside.push(path);
      // Only its own name: the folders above it are the author's business.
      if (isPrivate(basename(path))) refused.add(path);
    }
  }
  for (const file of files) if (isPrivate(file)) refused.add(file);
  if (refused.size) {
    throw new Error(
      `Not published: ${[...refused].join(', ')} may hold secrets, and everyone who can see the report's work item ` +
        "could read it. Remove the import, or move the file out of the report's source.",
    );
  }

  const token = project.env.JIRA_API_TOKEN;
  // Outside files too: they aren't in the zip, but their code is in `report.html`.
  for (const file of [...files, ...outside]) {
    if (token && readFileSync(resolve(root, file)).includes(token)) {
      throw new Error(`Not published: ${file} contains your Jira API token. Keep it only in .env.local.`);
    }
  }

  const included = new Set([...files].map((file) => file.split('/')[0]));
  const leftOut = readdirSync(root).filter((name) => !included.has(name) && !EXPECTED_LEFT_OUT.test(name));
  return { files: [...files].sort(), leftOut, outside };
}

/** Reads the files now, so call it once `reportId` is in report.config.json. */
export function zipSource(project: Project, { files }: ReportSource): Uint8Array<ArrayBuffer> {
  const entries = files.map((file): [string, Uint8Array] => {
    const content = readFileSync(resolve(project.dir, file));
    return [file, file === 'package.json' ? strToU8(withoutLocalPaths(content.toString('utf8'))) : content];
  });
  return new Uint8Array(zipSync(Object.fromEntries(entries)));
}

/** `new` writes this machine's path to the SDK into package.json; it's private, and wrong anywhere else. */
function withoutLocalPaths(text: string) {
  const pkg = JSON.parse(text);
  const template = JSON.parse(readFileSync(TEMPLATE_PACKAGE, 'utf8'));
  return JSON.stringify({ ...pkg, scripts: { ...pkg.scripts, ...template.scripts } }, null, 2) + '\n';
}

/** The files of a downloaded `report.zip` that are safe to write, by path, and the ones that were dropped. */
export function readSource(zip: Uint8Array): { files: Record<string, Uint8Array>; dropped: string[] } {
  const dropped: string[] = [];
  let bytes = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, {
      filter: ({ name, originalSize, size, compression }) => {
        if (name.endsWith('/')) return false;
        const parts = name.split('/');
        const unsafe =
          /[\\:\p{Cc}\p{Cf}]/u.test(name) ||
          parts.some((part) => part === '' || part.startsWith('.') || part.toLowerCase() === 'node_modules') ||
          /^(claude|agents)\.md$/i.test(parts[parts.length - 1]);
        if (unsafe) {
          dropped.push(name);
          return false;
        }
        // fflate unpacks `size` bytes of an uncompressed entry, whatever `originalSize` claims.
        bytes += compression === 0 ? size : originalSize;
        if (bytes > MAX_UNPACKED_BYTES) throw new Error('it unpacks to more than 50 MB');
        return true;
      },
    });
  } catch (error) {
    throw new Error(`Couldn't read the zip: ${(error as Error).message}.`);
  }
  if (!files[CONFIG_FILE]) throw new Error(`The zip has no ${CONFIG_FILE}, so it isn't a report's source.`);
  return { files, dropped };
}
