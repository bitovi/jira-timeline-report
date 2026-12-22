/**
 * report-sdk: the author harness for worker custom reports (spec/045-vibe-coded-reports/author-harness.md).
 *
 *   report-sdk new <dir>              start a report from the template
 *   report-sdk dev [dir] [--port N]   run it locally, the way the app does, with live or sample data
 *   report-sdk check [dir] [--json]   the static check; exit 1 on errors
 *   report-sdk build [dir]            write dist/report.html; refuses on check errors
 *   report-sdk publish [dir]          build, then save it to the Reports space and attach report.html
 *   report-sdk hook post-edit|pre-publish   Claude Code hooks (stdin: the hook's JSON)
 *
 * Runs on this repository's node_modules through tsx; `new` points the template's npm scripts here.
 */
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildReport, writeReport } from '../src/build';
import { formatResult } from '../src/check';
import { CONFIG_FILE, loadProject } from '../src/project';

const SDK = fileURLToPath(new URL('..', import.meta.url));
const REPO = resolve(SDK, '../..');
const TEMPLATE = resolve(SDK, 'template');

const [command = 'help', ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((arg) => arg.startsWith('--')));
const flagValue = (name: string) => {
  const index = rest.indexOf(name);
  return index >= 0 ? rest[index + 1] : undefined;
};
const positional = rest.filter((arg, index) => !arg.startsWith('--') && !rest[index - 1]?.startsWith('--port'));
const dir = positional[0] ?? '.';

const fail = (text: string): never => {
  console.error(`report-sdk: ${text}`);
  process.exit(1);
};

const readStdin = async () => {
  if (process.stdin.isTTY) return '';
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
};

async function main() {
  switch (command) {
    case 'new': {
      if (!positional[0]) fail('usage: report-sdk new <dir>');
      const target = resolve(positional[0]);
      if (existsSync(target) && readdirSync(target).length) fail(`${target} isn't empty.`);
      cpSync(TEMPLATE, target, { recursive: true });
      const tsx = resolve(REPO, 'node_modules/.bin/tsx');
      const cli = resolve(SDK, 'bin/report-sdk.ts');
      const pkgPath = resolve(target, 'package.json');
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      pkg.name = target
        .split(sep)
        .pop()!
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-');
      pkg.scripts['report-sdk'] = `"${tsx}" "${cli}"`;
      writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
      // npm skips files named .gitignore when packing, so the template ships it as gitignore.
      if (existsSync(resolve(target, 'gitignore')))
        renameSync(resolve(target, 'gitignore'), resolve(target, '.gitignore'));
      const shown = relative(process.cwd(), target).startsWith('..') ? target : relative(process.cwd(), target) || '.';
      console.log(`Created ${shown}. Next:`);
      console.log(`  cd ${shown}`);
      console.log('  cp .env.local.example .env.local   # optional: live data and publishing');
      console.log('  npm run dev');
      return;
    }
    case 'dev': {
      const { dev } = await import('../src/dev'); // see `publish`
      await dev(loadProject(dir), { port: Number(flagValue('--port') ?? 5180), open: flags.has('--open') });
      return;
    }
    case 'check':
    case 'build': {
      const project = loadProject(dir);
      const built = await buildReport(project);
      if (flags.has('--json')) {
        console.log(JSON.stringify(built.check, null, 2));
      } else {
        console.log(formatResult(built.check));
      }
      if (!built.check.ok) process.exit(1);
      if (command === 'build') console.log(`Wrote ${relative(process.cwd(), writeReport(project, built.html))}`);
      return;
    }
    case 'publish': {
      const project = loadProject(dir);
      // Loaded only here: it imports the app's storage code, which logs its feature flags to stdout on load, and that
      // would corrupt the JSON that `check --json` and the hooks print.
      const { publish } = await import('../src/publish');
      const result = await publish(project);
      const site = project.env.JIRA_SITE?.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      console.log(
        `\n${result.created ? 'Created' : 'Updated'} saved report "${project.config.name}" (${result.reportId}) in ` +
          `${result.issueKey}, and attached report.html (attachment ${result.attachmentId}).`,
      );
      console.log(`  Work item: https://${site}/browse/${result.issueKey}`);
      console.log(
        `  Open it:   Status Reports → Saved reports → "${project.config.name}" (or add ?report=${result.reportId})`,
      );
      return;
    }
    case 'hook': {
      await hook(positional[0]);
      return;
    }
    default:
      console.log(
        readFileSync(fileURLToPath(import.meta.url), 'utf8')
          .split('*/')[0]
          .replace(/^\/\*\*?|^ \* ?/gm, ''),
      );
  }
}

/**
 * Claude Code hooks shipped in the template's .claude/settings.json. Deterministic, so an agent can't forget them.
 * - post-edit (PostToolUse on Write|Edit): after an edit in the report's folder, run the check. Errors exit 2, which
 *   hands them back to the agent; warnings come back as context.
 * - pre-publish (PreToolUse on Bash): a command that publishes runs the check first and is blocked on errors.
 */
async function hook(kind: string | undefined) {
  const input = JSON.parse((await readStdin()) || '{}');
  const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
  if (!existsSync(resolve(projectDir, CONFIG_FILE))) return;
  const project = loadProject(projectDir);

  if (kind === 'post-edit') {
    const file = resolve(projectDir, input.tool_input?.file_path ?? '');
    const inProject =
      file.startsWith(project.dir) && !file.includes(`${sep}dist${sep}`) && !file.includes('node_modules');
    if (!inProject || !/\.(m?[jt]sx?|css|json|html)$/.test(file)) return;
  } else if (kind === 'pre-publish') {
    const command: string = input.tool_input?.command ?? '';
    if (!/\bpublish\b|\/attachments\b/.test(command)) return;
  } else {
    fail('usage: report-sdk hook post-edit|pre-publish');
  }

  let result: Awaited<ReturnType<typeof buildReport>>['check'];
  try {
    result = (await buildReport(project)).check;
  } catch (error) {
    console.error(`report-sdk check: the report doesn't build: ${(error as Error).message}`);
    process.exit(2);
  }
  const text = formatResult(result);
  if (!result.ok) {
    console.error(kind === 'pre-publish' ? `Not publishing: the check found errors.\n${text}` : text);
    process.exit(2);
  }
  if (kind === 'post-edit' && result.findings.length) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `report-sdk check:\n${text}` },
      }),
    );
  }
}

main().catch((error) => fail(error?.message ?? String(error)));
