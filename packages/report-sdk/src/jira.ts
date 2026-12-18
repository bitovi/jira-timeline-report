/**
 * Jira with an API token, from Node only: the token never reaches a browser (author-harness.md, decision D1).
 *
 * Issues come from the app's own loader (`createJiraHelpers`), so a report sees the same display-name fields here as
 * in production. Saved reports are written by the app's own Reports-space backend.
 */
import createJiraHelpers from '../../../src/jira-oidc-helpers/index';
import { CORE_FIELDS } from '../../../src/stateful-data/core-fields';
import { getSimplifiedIssueHierarchy } from '../../../src/stateful-data/jira-data-requests.js';
import { createFullyInheritedConfig } from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration/inheritance';
import { createNormalizeConfiguration } from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/shared/normalize';
import type { JiraEnv, ReportConfig } from './project';

export type JiraHelpers = ReturnType<typeof createJiraHelpers>;

export interface JiraConnection {
  /** `https://<site>.atlassian.net` */
  siteUrl: string;
  /** Where REST calls go: the site itself (classic token) or the API gateway (scoped token). */
  restBase: string;
  via: 'site' | 'gateway';
  jira: JiraHelpers;
  /** Who the token belongs to; unknown for a scoped token without read:jira-user. */
  me?: { accountId: string; displayName?: string };
  request: (path: string, init?: RequestInit) => Promise<Response>;
}

export const siteUrlOf = (site: string) => `https://${site.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`;

/**
 * Connects with Basic auth. A classic token works on the site's own URL; a scoped token works only through
 * `api.atlassian.com/ex/jira/<cloudId>`, so if the site refuses it, the cloud id comes from the site's public
 * `/_edge/tenant_info` and the gateway is tried.
 */
export async function connectJira(env: JiraEnv): Promise<JiraConnection> {
  const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = env;
  if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
    throw new Error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN in .env.local for live data and publishing.');
  }
  const siteUrl = siteUrlOf(JIRA_SITE);
  const authorization = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
  const call = (url: string, init: RequestInit = {}) =>
    fetch(url, {
      ...init,
      headers: {
        Authorization: authorization,
        Accept: 'application/json',
        ...(init.headers as Record<string, string>),
      },
    });

  // A classic token answers /myself on the site. A scoped token works only through the gateway, which never answers
  // anonymously; it may lack read:jira-user (/myself), so a permissions read proves it instead. The site URL can't be
  // probed with a work call: it answers those anonymously on sites that allow anonymous browsing.
  let restBase = `${siteUrl}/rest/`;
  let via: JiraConnection['via'] = 'site';
  let me: JiraConnection['me'];
  let refused = 0;
  const site = await call(`${restBase}api/3/myself`);
  if (site.ok) {
    me = await site.json();
  } else {
    refused = site.status;
    const tenant = await fetch(`${siteUrl}/_edge/tenant_info`).then((response) =>
      response.ok ? response.json() : undefined,
    );
    if (!tenant?.cloudId) throw new Error(`${siteUrl} isn't a Jira Cloud site, or it's unreachable.`);
    const gatewayBase = `https://api.atlassian.com/ex/jira/${tenant.cloudId}/rest/`;
    const gatewayMe = await call(`${gatewayBase}api/3/myself`);
    const works = gatewayMe.ok || (await call(`${gatewayBase}api/3/mypermissions?permissions=BROWSE_PROJECTS`)).ok;
    if (works) {
      restBase = gatewayBase;
      via = 'gateway';
      me = gatewayMe.ok ? await gatewayMe.json() : undefined;
    } else {
      refused = gatewayMe.status;
    }
  }
  if (via === 'site' && refused) {
    throw new Error(
      `Jira refused the token (${refused} from ${siteUrl}). Check JIRA_EMAIL and JIRA_API_TOKEN; a scoped token needs ` +
        'read:jira-work (and write:jira-work to publish).',
    );
  }

  const request = (path: string, init: RequestInit = {}) =>
    call(path.startsWith('https://') ? path : restBase + path.replace(/^\/?(rest\/)?/, ''), init);

  // The app's RequestHelper contract: a path under /rest/, JSON in and out, errors thrown.
  const requestHelper = async (urlFragment: string, options: any = {}) => {
    const response = await request(urlFragment, {
      method: options.method ?? 'GET',
      body: options.body,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
    if (!response.ok) {
      const text = await response.text();
      throw Object.assign(new Error(`${response.status} ${urlFragment}: ${text.slice(0, 300)}`), {
        status: response.status,
      });
    }
    if (options.responseType === 'text') return response.text();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  };

  // 'jira': authenticated by its container, which is what makes the helpers load the field catalog at once.
  const jira = createJiraHelpers({} as never, requestHelper as never, 'jira');
  return { siteUrl, restBase, via, jira, me, request };
}

/**
 * The fields the app loads for a site with no team settings saved (the defaults from Teams settings, e.g. "Start
 * date", "Story points"), plus the report's own. Saved team settings can change the app's list; add any field the
 * report reads to `fields` in report.config.json.
 */
export async function fieldsToLoad(connection: JiraConnection, extra: string[] = []): Promise<string[]> {
  let defaults: string[] = [];
  try {
    const jiraFields = await connection.jira.fetchJiraFields();
    const hierarchy = await getSimplifiedIssueHierarchy({ jiraHelpers: connection.jira, isLoggedIn: true });
    const teamData = createFullyInheritedConfig(
      {} as never,
      jiraFields as never,
      hierarchy.map((type: { hierarchyLevel: number }) => type.hierarchyLevel.toString()),
    );
    defaults = (createNormalizeConfiguration(teamData) as { fields?: string[] }).fields ?? [];
  } catch (error) {
    console.warn(`report-sdk: couldn't work out the app's default fields (${(error as Error).message})`);
  }
  return [...new Set([...defaults, ...extra, ...CORE_FIELDS])];
}

export interface LoadedIssues {
  issues: unknown[];
  baseUrl: string;
  fields: string[];
}

/** The report's issues, loaded the way the app's Sources panel loads them. */
export async function loadIssues(connection: JiraConnection, config: ReportConfig): Promise<LoadedIssues> {
  const fields = await fieldsToLoad(connection, config.fields);
  const request = {
    jql: config.jql,
    childJQL: config.childJql ? ` and ${config.childJql}` : '',
    fields,
    expand: ['changelog'],
  };
  const jira = connection.jira as any;
  const load = config.loadChildren
    ? jira.fetchAllJiraIssuesAndDeepChildrenWithJQLAndFetchAllChangelogUsingNamedFields
    : jira.fetchAllJiraIssuesWithJQLAndFetchAllChangelogUsingNamedFields;
  const quiet = console.log;
  console.log = () => {}; // the loader logs every changelog page
  try {
    const issues = (await load(request, () => {})) as unknown[];
    const serverInfo = (await connection.jira.getServerInfo().catch(() => undefined)) as
      | { baseUrl?: string }
      | undefined;
    return { issues, baseUrl: serverInfo?.baseUrl ?? connection.siteUrl, fields };
  } finally {
    console.log = quiet;
  }
}

/** Attaches `html` as a new `report.html` (Jira keeps the name; the app runs the newest one). */
export async function uploadReportHtml(connection: JiraConnection, issueKey: string, html: string) {
  const form = new FormData();
  form.append('file', new Blob([html], { type: 'text/html' }), 'report.html');
  const response = await connection.request(`api/3/issue/${encodeURIComponent(issueKey)}/attachments`, {
    method: 'POST',
    headers: { 'X-Atlassian-Token': 'no-check' },
    body: form,
  });
  if (!response.ok) {
    throw new Error(
      `Uploading report.html to ${issueKey} failed: ${response.status} ${(await response.text()).slice(0, 300)}`,
    );
  }
  const [attachment] = (await response.json()) as { id: string; filename: string }[];
  return attachment;
}
