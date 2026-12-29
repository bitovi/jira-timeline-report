/**
 * A report project: a folder with `report.config.json`, an entry file and, for live data, `.env.local`.
 * See packages/report-sdk/README.md.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface ReportConfig {
  /** The saved report's name in Status Reports. */
  name: string;
  /** The JQL whose issues the report receives, as in the app's Sources panel. */
  jql: string;
  /** "Load all children of JQL specified issues". */
  loadChildren?: boolean;
  /** Extra JQL for those children. */
  childJql?: string;
  /** Fields to load besides the app's defaults, by display name (e.g. "Tech Lead"). */
  fields?: string[];
  /** The report's code. Default `src/report.ts`. */
  entry?: string;
  /**
   * Overrides the Reports space (Status Reports → Settings → Storage). Normally left out: `publish` looks it up on the
   * site (`reports-space.ts`). Needed on a site that only uses the Jira app, whose settings a token can't read.
   */
  space?: { project: string; issueType: string };
  /** Set by `publish` on the first run; later runs update that saved report. */
  reportId?: string;
  /** The site `reportId` is on (e.g. `acme.atlassian.net`). Set by `publish`, which refuses another site. */
  reportSite?: string;
}

export interface JiraEnv {
  JIRA_SITE?: string;
  JIRA_EMAIL?: string;
  JIRA_API_TOKEN?: string;
}

export interface Project {
  dir: string;
  configPath: string;
  config: ReportConfig;
  entry: string;
  env: JiraEnv;
}

export const CONFIG_FILE = 'report.config.json';
export const ENV_FILE = '.env.local';

/** `KEY=value` lines; `#` comments and blank lines skipped; optional quotes stripped. */
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

export function loadProject(dir = '.'): Project {
  const root = resolve(dir);
  const configPath = resolve(root, CONFIG_FILE);
  if (!existsSync(configPath)) {
    throw new Error(`No ${CONFIG_FILE} in ${root}. Run \`report-sdk new <dir>\` to start a report.`);
  }
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as ReportConfig;
  if (!config.name || !config.jql) throw new Error(`${CONFIG_FILE} needs a "name" and a "jql".`);

  const envPath = resolve(root, ENV_FILE);
  const fileEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {};
  const pick = (key: keyof JiraEnv) => process.env[key] || fileEnv[key] || undefined;
  const env: JiraEnv = {
    JIRA_SITE: pick('JIRA_SITE'),
    JIRA_EMAIL: pick('JIRA_EMAIL'),
    JIRA_API_TOKEN: pick('JIRA_API_TOKEN'),
  };

  return { dir: root, configPath, config, entry: resolve(root, config.entry ?? 'src/report.ts'), env };
}

export const hasToken = (env: JiraEnv) => Boolean(env.JIRA_SITE && env.JIRA_EMAIL && env.JIRA_API_TOKEN);

/** Writes `patch` into report.config.json, keeping its other keys and their order. */
export function saveConfig(project: Project, patch: Partial<ReportConfig>) {
  const current = JSON.parse(readFileSync(project.configPath, 'utf8'));
  writeFileSync(project.configPath, JSON.stringify({ ...current, ...patch }, null, 2) + '\n');
  Object.assign(project.config, patch);
}
