/**
 * What the report frame refuses to draw (spec/045 § 0, worker reports). The frame runs only our code and a report's
 * output can't leave it, so this is a blocklist of things that run code, load content or navigate, not an allowlist.
 * The frame's CSP (`report-frame.html`) is the other layer: even a missed `<script src>` or `onclick` can't run, and
 * nothing can be fetched.
 *
 * Every element is created in the HTML namespace (Remote DOM sends only a local name), so an `<svg>` here is an inert
 * HTML element: SVG's own ways to load or run code (`<use href>`, `<animate>`, `<foreignObject>`) don't exist.
 *
 * Documented in docs/custom-reports-worker.md (checked by blocklist.docs.test.ts); update it with any change here.
 */

import { jiraLink } from './links';

/** Elements that run code, load other documents or change how the page resolves URLs. */
export const BLOCKED_ELEMENTS = [
  'script',
  'iframe',
  'frame',
  'object',
  'embed',
  'portal',
  'fencedframe',
  'meta',
  'base',
  'link',
] as const;

/**
 * Attributes dropped on every element. Links come in a later slice (spec/045 § 0 row 8); until then nothing in the
 * frame may name a URL, so the frame never navigates. `src` is allowed only as an `img` `data:` URL (below).
 */
export const BLOCKED_ATTRIBUTES = [
  'on*',
  'srcdoc',
  'href',
  'xlink:href',
  'action',
  'formaction',
  'src',
  'srcset',
  'poster',
  'background',
  'ping',
  'is',
] as const;

/** Form-control state the worker may set as a property (Remote DOM sends these as properties, not attributes). */
const ALLOWED_PROPERTIES: Record<string, readonly string[]> = {
  input: ['value', 'checked'],
  textarea: ['value'],
  // `noSelection` isn't a DOM property: `true` leaves the `<select>` with no option selected.
  select: ['value', 'noSelection'],
  option: ['selected'],
};

const BLOCKED_ELEMENT_SET = new Set<string>(BLOCKED_ELEMENTS);
const BLOCKED_ATTRIBUTE_SET = new Set<string>(BLOCKED_ATTRIBUTES.filter((name) => name !== 'on*'));

const ELEMENT_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ATTRIBUTE_NAME = /^[a-z_:][a-z0-9_:.-]*$/;
// Browsers strip ASCII tab and newline anywhere in a URL and leading C0 controls and spaces, so `java\tscript:` and
// `\x01javascript:` still run. Checked on every attribute value, not just URL attributes, to stay simple.
const JAVASCRIPT_URL = /^[\u0000-\u0020]*javascript:/i;
const STRIPPED_URL_CHARACTERS = /[\t\n\r]/g;
const IMAGE_DATA_URL = /^data:image\//i;

/** `null` if `tag` may be drawn; otherwise why it was dropped. */
export function checkElement(tag: string): string | null {
  const name = String(tag).toLowerCase();
  if (!ELEMENT_NAME.test(name)) return `dropped element <${String(tag)}>: not an element name`;
  if (BLOCKED_ELEMENT_SET.has(name)) return `dropped element <${name}>`;
  if (name.includes('-')) return `dropped element <${name}>: custom elements aren't supported yet`;
  return null;
}

/**
 * `null` if the attribute may be set on `tag`; otherwise why it was dropped. `linkBase` is the viewer's Jira site,
 * from the app's context: an `<a href>` to a work item there is kept (see `links.ts`).
 */
export function checkAttribute(tag: string, name: string, value: string, linkBase?: string): string | null {
  const attribute = String(name).toLowerCase();
  const element = String(tag).toLowerCase();
  if (!ATTRIBUTE_NAME.test(attribute))
    return `dropped attribute "${String(name)}" on <${element}>: not an attribute name`;
  if (attribute.startsWith('on'))
    return `dropped attribute "${attribute}" on <${element}>: event handler attributes never run`;
  // Strip only what the URL parser strips (leading C0 controls and spaces), not what `trim()` does (U+FEFF, NBSP…).
  if (attribute === 'src' && element === 'img' && IMAGE_DATA_URL.test(String(value).replace(/^[\u0000-\u0020]+/, '')))
    return null;
  if (attribute === 'href' && element === 'a') {
    if (jiraLink(value, linkBase)) return null;
    return `dropped attribute "href" on <a>: links go only to work items on this Jira site (…/browse/KEY), as text otherwise`;
  }
  if (BLOCKED_ATTRIBUTE_SET.has(attribute)) return `dropped attribute "${attribute}" on <${element}>`;
  if (JAVASCRIPT_URL.test(String(value).replace(STRIPPED_URL_CHARACTERS, ''))) {
    return `dropped attribute "${attribute}" on <${element}>: javascript: URLs never run`;
  }
  return null;
}

/** `null` if the worker may set this property on `tag`; otherwise why it was dropped. */
export function checkProperty(tag: string, name: string): string | null {
  const element = String(tag).toLowerCase();
  if (ALLOWED_PROPERTIES[element]?.includes(name)) return null;
  return `dropped property "${String(name)}" on <${element}>`;
}
