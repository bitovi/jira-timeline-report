/**
 * Turns a remote element's `style` attribute into a React style object, dropping anything that could load a URL
 * (the app page has no report CSP) or escape the report's box. A security control once reports render in the app
 * page: see spec/045 remote-dom-rendering.md § Styles.
 *
 * Declarations are split on `;`. A `;` inside a quoted value splits it into pieces that are dropped as malformed or
 * blocked, which is safe.
 */
const PROPERTY_NAME = /^(--)?[a-z][a-z0-9-]*$/;
// Functions that fetch (`-webkit-image-set` matches via `image-set`), plus backslashes: CSS escapes can spell
// `url(` as `u\72l(`.
const LOADS_RESOURCE = /\b(?:url|image-set|image|src|expression|element|paint|cross-fade)\s*\(|-moz-binding|\\/i;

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
    if (!PROPERTY_NAME.test(name) || !value) {
      warn(`dropped style "${declaration}"`);
      continue;
    }
    if (LOADS_RESOURCE.test(value) || (name === 'position' && /^fixed\b/i.test(value))) {
      warn(`dropped style ${name}: ${value}`);
      continue;
    }
    style[toCamel(name)] = value;
  }
  return style;
}
