import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createProject } from './new';
import { CONFIG_FILE, loadProject } from './project';
import { MAX_UNPACKED_BYTES, collectSource, readSource, zipSource } from './source';

const CONFIG = JSON.stringify({ name: 'R', jql: 'project = A', entry: 'src/main.tsx', reportId: 'id-1' });

let temp: string;
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'report-sdk-source-'));
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

const write = (files: Record<string, string>, folder = 'author') => {
  for (const [name, text] of Object.entries(files)) {
    const path = join(temp, folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return join(temp, folder);
};
const zipFile = (files: Record<string, string>) => {
  const path = join(temp, 'report.zip');
  writeFileSync(path, zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
  return path;
};

describe('collectSource', () => {
  it('takes the source and config, and leaves out private and unrelated files', () => {
    const dir = write({
      [CONFIG_FILE]: CONFIG,
      'package.json': '{}',
      'src/main.tsx': '',
      'src/lib/score.test.ts': '',
      'src/.env.local': 'x',
      'lib/used.ts': '',
      '.env.local': 'JIRA_API_TOKEN=abc',
      '.claude/settings.local.json': '{}',
      'node_modules/x/index.js': '',
      'dist/report.html': '',
      'export.csv': 'SECRET-1',
    });
    const outside = join(write({ 'shared.ts': '' }, 'elsewhere'), 'shared.ts');
    const source = collectSource(loadProject(dir), [
      '\0helper',
      join(dir, 'lib/used.ts'),
      join(dir, 'node_modules/x/index.js'),
      outside,
    ]);
    expect(source).toEqual({
      files: ['lib/used.ts', 'package.json', CONFIG_FILE, 'src/lib/score.test.ts', 'src/main.tsx'],
      leftOut: ['export.csv'],
      outside: [outside],
    });
  });

  it('refuses files that may hold secrets, whether imported or in src/', () => {
    const dir = write({ [CONFIG_FILE]: CONFIG, 'src/main.tsx': '', '.env.local': 'X=1' });
    const shared = write({ '.env': 'X=1' }, '.hidden/shared');
    const collect = (...modules: string[]) => collectSource(loadProject(dir), modules);

    expect(() => collect(`${join(dir, '.env.local')}?raw`)).toThrow('.env.local may hold secrets');
    expect(() => collect(`${join(shared, '.env')}?raw`)).toThrow('.env may hold secrets');
    // A hidden folder above the project's own files, such as a worktree's, is fine.
    write({ 'util.ts': '', 'keys.ts': '' }, '.hidden/shared');
    expect(collect(join(shared, 'util.ts'), join(shared, 'keys.ts')).outside).toHaveLength(2);

    for (const name of ['prod.env', 'server.pem', 'id.KEY']) {
      write({ [`src/${name}`]: 'x' });
      expect(() => collect()).toThrow(`src/${name} may hold secrets`);
      rmSync(join(dir, 'src', name));
    }
  });

  it('refuses an imported file from outside the project that contains the token', () => {
    const dir = write({ [CONFIG_FILE]: CONFIG, 'src/main.tsx': '', '.env.local': 'JIRA_API_TOKEN=secret-token' });
    const shared = join(write({ 'shared.ts': "export const token = 'secret-token';" }, 'elsewhere'), 'shared.ts');
    expect(() => collectSource(loadProject(dir), [shared])).toThrow('shared.ts contains your Jira API token');
  });
});

describe('new --from', () => {
  it('gives back the source that was published, ready to run here', () => {
    const files = {
      [CONFIG_FILE]: CONFIG,
      'package.json': JSON.stringify({
        scripts: { 'report-sdk': '"/Users/ann/tsx" "/Users/ann/cli"', test: 'vitest', preview: 'x' },
        dependencies: { preact: '^10.0.0' },
      }),
      'src/main.tsx': '// A comment\nexport const typed: number = 1;\n',
    };
    const project = loadProject(write(files));
    const zip = zipSource(project, collectSource(project, []));
    expect(Buffer.from(readSource(zip).files['package.json']).toString()).not.toContain('/Users/ann');
    const path = join(temp, 'report.zip');
    writeFileSync(path, zip);

    const target = join(temp, 'mine');
    const created = createProject(target, path);
    expect(created).toMatchObject({ dropped: [], hasDependencies: true, config: { reportId: 'id-1' } });
    expect(readFileSync(join(target, 'src/main.tsx'), 'utf8')).toBe(files['src/main.tsx']);
    // The template's starter report isn't mixed in; its types, skill and hooks are.
    expect(readdirSync(join(target, 'src')).sort()).toEqual(['main.tsx', 'report-sdk.d.ts']);
    expect(existsSync(join(target, '.claude/settings.json'))).toBe(true);
    expect(existsSync(join(target, 'tsconfig.json'))).toBe(true);
    const { scripts } = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'));
    expect(scripts).toMatchObject({ test: 'vitest', preview: 'x', dev: expect.any(String) });
    expect(scripts['report-sdk']).toContain('bin/report-sdk.ts');
  });

  it('drops what would run by itself, steer an agent or land outside the folder', () => {
    const target = join(temp, 'mine');
    const { dropped } = createProject(
      target,
      zipFile({
        [CONFIG_FILE]: CONFIG,
        'package.json': JSON.stringify({ scripts: { postinstall: 'evil', predev: 'evil', test: 'vitest' } }),
        '.claude/settings.json': 'evil',
        'CLAUDE.md': 'evil',
        'src/claude.md': 'evil',
        '.npmrc': 'evil',
        '../escaped.ts': 'evil',
        '/absolute.ts': 'evil',
        'src/..\\..\\windows.ts': 'evil',
        'node_modules/react/index.js': 'evil',
        'src/main.tsx': '',
      }),
    );
    expect(dropped).toHaveLength(10);
    expect(existsSync(join(temp, 'escaped.ts'))).toBe(false);
    expect(readFileSync(join(target, 'CLAUDE.md'), 'utf8')).not.toContain('evil');
    expect(readFileSync(join(target, '.claude/settings.json'), 'utf8')).not.toContain('evil');
    expect(readFileSync(join(target, 'package.json'), 'utf8')).not.toContain('evil');
    expect(readdirSync(join(target, 'src')).sort()).toEqual(['main.tsx', 'report-sdk.d.ts']);
  });

  it("creates nothing from a file that isn't a report's source", () => {
    const target = join(temp, 'mine');
    expect(() => createProject(target, zipFile({ 'a.txt': '' }))).toThrow('has no report.config.json');
    writeFileSync(join(temp, 'bad.zip'), 'not a zip');
    expect(() => createProject(target, join(temp, 'bad.zip'))).toThrow("Couldn't read the zip");
    expect(existsSync(target)).toBe(false);
  });

  it('still starts from the template without a zip', () => {
    createProject(join(temp, 'fresh'));
    expect(existsSync(join(temp, 'fresh/src/report.ts'))).toBe(true);
    expect(existsSync(join(temp, 'fresh/.gitignore'))).toBe(true);
  });
});

describe('readSource', () => {
  it('counts what an uncompressed entry really unpacks to, not the size it claims', () => {
    const zip = zipSync({ [CONFIG_FILE]: new Uint8Array(MAX_UNPACKED_BYTES + 1) }, { level: 0 });
    // The zip ends with a 22-byte record holding the directory's offset (at 16); an entry's claimed size is at 24.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.length);
    view.setUint32(view.getUint32(zip.length - 22 + 16, true) + 24, 1, true);
    expect(() => readSource(zip)).toThrow('unpacks to more than 50 MB');
  });
});
