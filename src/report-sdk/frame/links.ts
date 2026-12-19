/**
 * Which links a worker report may draw (spec/045 § 0 row 8): only to the viewer's own Jira site, on a work item's
 * page (`<site>/browse/PROJ-123`). Anything else renders as text. No query, fragment or credentials, and no other
 * path, so a link can't carry data anywhere but a work-item key on a site the viewer already uses.
 *
 * Shared by the report frame (which keeps the `href` and turns a click into an `open` message) and the app (which
 * checks the URL again before opening it). `baseUrl` always comes from the app's context, never from the report.
 * Documented in docs/custom-reports-worker.md § Links.
 */
// Jira project keys are at most 10 characters by default; allow 20. Issue numbers: at most 10 digits. Caps keep a
// link from carrying more than a plausible key.
const WORK_ITEM_PATH = /^\/browse\/[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/;
// Browsers strip tab and newline anywhere in a URL; refuse them, and any other control or space character, outright.
const UNSAFE_CHARACTERS = /[\u0000-\u0020\u007f]/;

/** The normalized URL if `href` may be linked for a viewer on `baseUrl`, else `null`. */
export function jiraLink(href: unknown, baseUrl: unknown): string | null {
  if (typeof href !== 'string' || typeof baseUrl !== 'string' || !baseUrl) return null;
  // No query or fragment at all, not even an empty one.
  if (UNSAFE_CHARACTERS.test(href) || /[?#]/.test(href)) return null;
  let url: URL;
  let site: URL;
  try {
    url = new URL(href);
    site = new URL(baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || site.protocol !== 'https:') return null;
  if (url.origin !== site.origin || url.username || url.password || url.search || url.hash) return null;
  // `new URL` resolves dot segments and percent-encoding stays as written, so this sees the path the browser requests.
  const sitePath = site.pathname.replace(/\/$/, '');
  if (!url.pathname.startsWith(`${sitePath}/`)) return null;
  if (!WORK_ITEM_PATH.test(url.pathname.slice(sitePath.length))) return null;
  return url.href;
}
