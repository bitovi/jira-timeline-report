/** `new`: a report folder from the template or, with `from`, from a published report's `report.zip`. */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_FILE, type ReportConfig } from './project';
import { readSource } from './source';

const SDK = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(SDK, '../..');
const TEMPLATE = resolve(SDK, 'template');
/** Template files that don't replace, or join, the zip's. (`src/report-sdk.d.ts` does: it describes this checkout.) */
const REPORTS_OWN = [CONFIG_FILE, 'package.json', 'src/report.ts'];
const ON_INSTALL = /^((pre|post)?(install|prepare)|prepublish|dependencies)$/;
/** Whether npm runs this script by itself: on `npm install`, or before or after another script. */
const runsByItself = (name: string, scripts: object) =>
  ON_INSTALL.test(name) || (/^(pre|post)/.test(name) && name.replace(/^(pre|post)/, '') in scripts);

export interface NewProject {
  /** From the zip but not written; see `readSource`. */
  dropped: string[];
  hasDependencies: boolean;
  config: ReportConfig;
}

export function createProject(target: string, from?: string): NewProject {
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} isn't empty.`);
  // Read first, so a bad zip leaves nothing behind.
  const source = from ? readSource(readFileSync(resolve(from))) : undefined;

  const template = (name: string) => resolve(TEMPLATE, name);
  const dropped = source?.dropped ?? [];
  if (source) {
    for (const [name, content] of Object.entries(source.files)) {
      const path = resolve(target, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }
  // Over the zip's files, so nothing in it can stand in for these, whatever the disk treats as the same name.
  cpSync(TEMPLATE, target, {
    recursive: true,
    filter: (path) =>
      !source ||
      !(
        REPORTS_OWN.some((name) => path === template(name)) ||
        (path === template('tsconfig.json') && source.files['tsconfig.json'])
      ),
  });
  // npm skips files named .gitignore when packing, so the template ships it as gitignore.
  renameSync(resolve(target, 'gitignore'), resolve(target, '.gitignore'));

  const pkgPath = resolve(target, 'package.json');
  const templatePkg = JSON.parse(readFileSync(template('package.json'), 'utf8'));
  const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : templatePkg;
  pkg.name = target
    .split(sep)
    .pop()!
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-');
  const allScripts = { ...pkg.scripts, ...templatePkg.scripts };
  for (const name of Object.keys(pkg.scripts ?? {})) {
    if (!runsByItself(name, allScripts)) continue;
    dropped.push(`package.json script "${name}"`);
    delete pkg.scripts[name];
  }
  const tsx = resolve(REPO, 'node_modules/.bin/tsx');
  const cli = resolve(SDK, 'bin/report-sdk.ts');
  pkg.scripts = { ...pkg.scripts, ...templatePkg.scripts, 'report-sdk': `"${tsx}" "${cli}"` };
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

  return {
    dropped,
    hasDependencies: [pkg.dependencies, pkg.devDependencies].some((deps) => Object.keys(deps ?? {}).length > 0),
    config: JSON.parse(readFileSync(resolve(target, CONFIG_FILE), 'utf8')),
  };
}
