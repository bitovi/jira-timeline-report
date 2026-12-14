/**
 * Turns a remote element's `style` attribute into a React style object, dropping anything that could load a URL
 * (the app page has no report CSP) or escape the report's box. A security control once reports render in the app
 * page: see spec/045 remote-dom-rendering.md § Styles. Documented in docs/custom-reports-worker.md § Styles; change both.
 *
 * Declarations are split on `;`. A `;` inside a quoted value splits it into pieces that are dropped as malformed or
 * blocked, which is safe.
 */
const PROPERTY_NAME = /^(--)?[a-z][a-z0-9-]*$/;
// React assigns styles as `style[name] = value`. These names are style-object members, not CSS properties:
// `cssText` would replace the element's whole inline style, and overwriting a method crashes React's next update.
// Object.prototype members (`hasOwnProperty`, …) are rejected too: React calls `styles.hasOwnProperty()` on the object.
const NOT_PROPERTIES = new Set([
  'css-text',
  'length',
  'parent-rule',
  'item',
  'get-property-value',
  'get-property-priority',
  'set-property',
  'remove-property',
]);
// Functions that fetch (`-webkit-image-set` matches via `image-set`), backslashes (CSS escapes can spell `url(` as
// `u\72l(`), and comments (they vanish when the value is parsed: `position: /**/fixed`).
const UNSAFE_VALUE = /\b(?:url|image-set|image|src|expression|element|paint|cross-fade)\s*\(|-moz-binding|\\|\/\*/i;
// `fixed` would cover the app, and `var()` can resolve to it, so plain keywords only. The report container's
// `contain: paint` is the main defense; this is the backup.
const POSITIONS = /^(static|relative|absolute|sticky)$/i;

function toCamel(name: string): string {
  return name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

export function sanitizeStyle(text: string, warn: (message: string) => void): Record<string, string> {
  const style: Record<string, string> = {};
  for (const raw of text.split(';')) {
    const declaration = raw.trim();
    if (!declaration) continue;
    const colon = declaration.indexOf(':');
    const name = colon === -1 ? '' : declaration.slice(0, colon).trim().toLowerCase();
    const value = colon === -1 ? '' : declaration.slice(colon + 1).trim();
    if (!PROPERTY_NAME.test(name) || NOT_PROPERTIES.has(name) || toCamel(name) in Object.prototype || !value) {
      warn(`dropped style "${declaration}"`);
      continue;
    }
    if (UNSAFE_VALUE.test(value) || (name === 'position' && !POSITIONS.test(value))) {
      warn(`dropped style ${name}: ${value}`);
      continue;
    }
    style[toCamel(name)] = value;
  }
  return style;
}
