# Worker custom reports, first slice (spec/045): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A worker custom report draws plain HTML in a static, sandboxed `report-frame.html` from the app's own build,
with no network, in Chrome, Firefox and WebKit, with no Jira or Forge needed to test it.

**Architecture:** The app frames `report-frame.html` (`sandbox="allow-scripts"`). That page runs one classic-script
IIFE of ours: it starts the report as a `blob:` worker (our injected SDK prepended), owns the `MessageChannel` to it,
and draws the worker's Remote DOM tree into its own DOM with our own renderer, which applies a blocklist. The app and
the frame speak plain `postMessage` (`mount`, `issues` in; `ready`, `size`, `error`, `warn` out); the frame and the
worker speak `@quilted/threads` on the port.

**Tech Stack:** Remote DOM 1.12 (`@remote-dom/core`, polyfill), `@quilted/threads` 4, Vite (IIFE lib builds), Vitest +
jsdom, Playwright (Chrome, Firefox, WebKit), React 19 only inside a test report.

## Global Constraints

- Spec: `spec/045-vibe-coded-reports/remote-dom-worker/render-frame-and-sdk.md` § 0 overrides everything else.
- Frame CSP (meta): `default-src 'none'; script-src 'self'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'`.
- Frame refuses to start unless `self.origin === 'null'`.
- Frame code: one classic script (IIFE) via `<script src>`; no ES modules, no `import()`.
- Never `allow-same-origin`; never run report code in a window; never inject React or another UI framework.
- Declaration: `{ "bridge": "2", "render": "worker" }`. `remote-dom-worker` / bridge `"1"` → "built for an older
  preview; rebuild it". No declaration → "iframe reports aren't supported".
- One feature flag: `customReport` (`customReportWorker` is removed).
- Context: `ReportContext` + `version: 1`, pushed with issues. No pull calls.
- Prettier: single quotes, 120 columns. `npm run typecheck`, `npm run test`, `npm run test:sandbox` must pass.
- Out of scope: Forge deployment, links, Jira icons, kit components, report-level `<style>` in `report.html`.

## Decisions taken in this plan

1. **Renderer: our own, on `createRemoteConnection`** (the primitive both of Remote DOM's receivers are built on), not
   `DOMRemoteReceiver`. Why: `DOMRemoteReceiver` is an allowlist that _throws_ on a disallowed element (one bad node
   kills the whole batch), has no per-attribute value checks (`javascript:`, `img src`), sets arbitrary properties,
   and is deprecated. `RemoteReceiver` would add an in-memory tree we'd only re-diff. Our renderer is ~250 lines,
   drops with a warning, and keeps a placeholder comment for a dropped element so child indexes still line up.
2. **Shelved iframe path is kept, not deleted:** `mountReport`, `SandboxedReport`, `server/report-frame.js` and their
   tests stay (unreachable from the app: files with no declaration are refused). Only the worker branch leaves
   `server/report-frame.js`, and `mountWorkerReport`'s Chromium/WebRTC gate goes with it.
3. **Frame build:** a Vite plugin (`vite-plugin-report-frame.ts`) builds the SDK IIFE, then the frame IIFE with the
   SDK text inlined, and emits `report-frame.html` + `report-frame.<hash>.js` (content-hashed, so hosts can cache it
   forever). Dev server and the sandbox harness serve the same output.
4. **React 19 test report:** its own tiny package (`playwright/sandbox/reports/react19/package.json`), installed by
   the sandbox global setup, because the app is on React 18 and npm refuses both at the root (peer conflict).
5. **Events:** `pointerenter`/`pointerleave` are re-dispatched with their native `bubbles: false`. Added after
   review: `pointerover`/`pointerout`/`mouseover`/`mouseout` with `relatedTarget` (as a Remote DOM id), because React
   builds `onPointerEnter`/`onMouseEnter` from those.
6. **Form controls in the fake DOM:** the SDK adds `value`, `checked`, `selected`, `type`, `options`, `selectedIndex`,
   `defaultValue`, `defaultChecked`, `defaultSelected` to the polyfill's elements, mirrored to the frame as
   properties (frame allows only those three on `input`/`textarea`/`select`/`option`). Forwarded values are written
   underneath React's value tracker so `onChange` fires.

## File structure

| File                                                                                             | Responsibility                                                                   |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `src/report-sdk/frame/blocklist.ts` (+ test)                                                     | Pure checks: element names, attributes, properties. Exported lists for the docs. |
| `src/report-sdk/frame/renderer.ts` (+ test)                                                      | `createFrameRenderer(root, warn)`: Remote DOM records → real DOM, via blocklist. |
| `src/report-sdk/frame/events.ts`                                                                 | Forwarding: root listeners, summaries; submit/drag always prevented.             |
| `src/report-sdk/frame/size.ts` (+ test)                                                          | `createSizeReporter`: ResizeObserver → `size`, with the growth-loop guard.       |
| `src/report-sdk/frame/main.ts`                                                                   | Frame entry: origin check, app messages, worker start, thread, wiring.           |
| `src/report-sdk/frame/report-frame.html`                                                         | Template: meta CSP, base styles, `<script src="%SCRIPT%">`.                      |
| `src/report-sdk/frame/protocol.ts`                                                               | Message and thread types shared by frame, SDK and app.                           |
| `src/report-sdk/worker/index.ts`                                                                 | Injected SDK entry: polyfill, shims, `reportSdk.connectReport`, thread exports.  |
| `src/report-sdk/worker/form-controls.ts`                                                         | Form-control shim on the polyfill.                                               |
| `src/report-sdk/worker/events.ts`                                                                | Listener-type tracking + `dispatchForwarded(summary)`.                           |
| `src/report-sdk/worker/style-shim.ts`                                                            | Kept.                                                                            |
| `vite-plugin-report-frame.ts`                                                                    | Builds and serves/emits the frame.                                               |
| `src/report-sdk/host/worker-frame.ts` (+ test)                                                   | App side: `mountWorkerFrame(container, options)`.                                |
| `src/report-sdk/host/declaration.ts` (+ test)                                                    | New declaration rules.                                                           |
| `src/react/reports/CustomReport/WorkerReport.tsx`                                                | Mounts the frame; error and warnings UI.                                         |
| `src/react/reports/CustomReport/CustomReport.tsx` (+ test)                                       | Declaration → worker only; builds context; no `customReportWorker`.              |
| `src/react/reports/CustomReport/reportContext.ts` (+ test)                                       | `buildReportContext(...)` → `ReportContext & { version: 1 }`.                    |
| `playwright/sandbox/worker.spec.ts`, `harness/*`, `reports/*`                                    | Cross-browser proof.                                                             |
| `docs/custom-reports-worker.md`, `blocklist.docs.test.ts`                                        | Source of truth, checked against the blocklist.                                  |
| Deleted: `src/report-sdk/worker/kit.ts`, `index.tsx`, `remote/components*`, `hostile-worker.tsx` | App-page drawing and the kit go away.                                            |

## Interfaces (shared by all tasks)

```ts
// src/report-sdk/frame/protocol.ts
export type AppToFrame =
  | { type: 'mount'; code: string }
  | { type: 'issues'; issues: unknown[]; context: WorkerReportContext };
export type FrameToApp =
  | { type: 'ready' }
  | { type: 'size'; height: number }
  | { type: 'error'; message: string }
  | { type: 'warn'; message: string };
export const FORWARDED_EVENTS = ['click','dblclick','input','change','submit','keydown','keyup',
  'focusin','focusout','pointerenter','pointerleave'] as const;
export interface ForwardedEvent { id: string; type: ForwardedEventType; bubbles: boolean; key?: string; code?: string;
  value?: string; checked?: boolean; selectedIndex?: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean;
  shiftKey: boolean; button?: number }
/** Worker exports (frame → worker). */
export interface WorkerApi { render(connection: RemoteConnection): Promise<void>;
  setIssues(issues: unknown[], context: WorkerReportContext): Promise<void>; dispatch(event: ForwardedEvent): Promise<void> }
/** Frame exports (worker → frame). */
export interface FrameApi { listen(types: string[]): Promise<void> }

// src/report-sdk/types.ts
export const REPORT_CONTEXT_VERSION = 1;
export type WorkerReportContext = ReportContext & { version: typeof REPORT_CONTEXT_VERSION };

// worker global
reportSdk.connectReport(): { root: Element; onIssues(fn: (issues, context) => void): () => void }

// src/report-sdk/host/worker-frame.ts
export function mountWorkerFrame(container: HTMLElement, options: { code: string; frameUrl: string;
  onError?(e: Error): void; onWarn?(message: string): void; timeoutMs?: number }): {
  iframe: HTMLIFrameElement; sendIssues(issues: unknown[], context: WorkerReportContext): void; destroy(): void };
export const MAX_FRAME_HEIGHT = 50_000;
```

---

### Task 1: Blocklist and renderer (frame side, jsdom unit tests)

**Files:** Create `src/report-sdk/frame/blocklist.ts`, `blocklist.test.ts`, `renderer.ts`, `renderer.test.ts`.

- [ ] Write failing tests:
  - `checkElement('script' | 'iframe' | 'frame' | 'object' | 'embed' | 'portal' | 'fencedframe' | 'meta' | 'base' | 'link')` → dropped; `'div'`, `'style'`, `'form'`, `'dialog'` → allowed; `'x-kit'` (custom element) → dropped ("no kit yet"); `'bad name'` → dropped.
  - `checkAttribute(tag, name, value)`: `onclick` / `ONCLICK` → dropped; `srcdoc`, `href`, `action`, `formaction`, `xlink:href`, `srcset`, `ping`, `is` → dropped; any value matching `/^[\s\x00-\x20]*javascript:/i` (incl. `java\tscript:` after stripping tabs/newlines, as browsers do) → dropped; `img src="data:image/png;base64,…"` → kept; `img src="https://…"` / `blob:` → dropped; `src` on anything but `img` → dropped; `id`, `class`, `style`, `aria-label`, `data-x`, `role`, `type`, `value` → kept.
  - `checkProperty(tag, name)`: `value` on `input|textarea|select`, `checked` on `input`, `selected` on `option` → kept; `innerHTML`, `value` on `div` → dropped.
  - Renderer: insert a tree; dropped `<script>` leaves a comment placeholder so a following `insertChild` at index 2 lands after it; `removeChild` by index; `updateText`; attribute update through the blocklist; property `value` sets `input.value` only when it differs; event-listener records are ignored with a warning; malformed records (unknown parent id, duplicate id, `~` as a child id) warn instead of throwing; `nodeById` / `idOf` map both ways; `warn` is deduplicated per message.
- [ ] Run `npx vitest run src/report-sdk/frame` → fails (modules missing).
- [ ] Implement `blocklist.ts` (exports `BLOCKED_ELEMENTS`, `BLOCKED_ATTRIBUTES`, `checkElement`, `checkAttribute`, `checkProperty`) and `renderer.ts` (`createFrameRenderer(root: Element, warn: (m: string) => void): { connection: RemoteConnection; nodeById(id): Node | undefined; idOf(node): string | undefined }`).
- [ ] Run → pass. Commit `spec/045: frame renderer and blocklist`.

### Task 2: Injected worker SDK

**Files:** Rewrite `src/report-sdk/worker/index.ts` (delete `index.tsx`, `kit.ts`); create `form-controls.ts`, `events.ts`, `form-controls.test.ts`; keep `style-shim.ts`.

- [ ] Failing test (`form-controls.test.ts`, polyfill classes from `@remote-dom/polyfill` like `style-shim.test.ts`): setting `input.value` calls the mirror; `setControlValue(input, 'x')` (the forwarded path) changes `value` without calling the mirror; `select.options` lists descendant options; `selectedIndex` follows `selected`; `type` reflects the attribute and defaults to `text` for `input`.
- [ ] Implement:
  - `index.ts`: `import '@remote-dom/core/polyfill'`; `installStyleShim(Element)`, `installFormControls(HTMLElement-ish prototype, mirror)`; `customElements.define('remote-root', RemoteRootElement)`; `globalThis.reportSdk = { connectReport }`; on the single `{ type: 'connect', port }` message: `new Thread(target, { exports: workerApi })`; `render(connection)` → `root.connect(new BatchingRemoteConnection(connection))`; `setIssues(issues, context)` → store + call listeners; `dispatch(summary)` → `dispatchForwarded`.
  - `events.ts`: `hooks.addEventListener = (target, type) => …` collects types in `FORWARDED_EVENTS` and calls `frame.listen([...types])` (microtask-batched; also once on connect). `dispatchForwarded(root, summary)`: find node by remote id (tree walk with `remoteId`), set `value`/`checked`/`selectedIndex` with the unmirrored setter, `new Event(type, { bubbles: summary.bubbles, cancelable: true })` with `key`, `code`, modifiers, `button` as own properties, `node.dispatchEvent(event)`.
- [ ] Run test → pass. Commit `spec/045: injected worker SDK`.

### Task 3: Frame page, events, size, build plugin

**Files:** Create `src/report-sdk/frame/{protocol,events,size,main}.ts`, `report-frame.html`, `size.test.ts`, `vite-plugin-report-frame.ts`; modify `vite.config.ts` (add plugin), `src/report-sdk/types.ts`.

- [ ] Failing `size.test.ts`: reports content height; ignores unchanged heights; after 10 consecutive increases each within 250 ms of the last report, stops growing, warns once (`grows with the frame`), and turns on scrolling; a decrease resets the guard.
- [ ] Implement `size.ts` (`createSizeReporter({ measure, send, warn, now, onFreeze })` with `update()`), `events.ts` (`createEventForwarder(root, renderer, forward)` → `listen(types)`; submit and dragstart prevented always; summary built from the event and target), `main.ts`:
  ```ts
  if (self.origin !== 'null' || parent === self) {
    document.body.textContent = 'This page only runs inside a sandboxed custom report frame.';
  } else {
    addEventListener('message', onAppMessage);
    toApp({ type: 'ready' });
  }
  // onAppMessage: event.source === parent only; first 'mount' with string code starts:
  //   new Worker(URL.createObjectURL(new Blob([WORKER_SDK, '\n;\n', code], { type: 'text/javascript' })))
  //   channel = new MessageChannel(); worker.postMessage({ type: 'connect', port: channel.port2 }, [channel.port2])
  //   thread = new ThreadMessagePort(channel.port1, { exports: { listen } }); thread.imports.render(renderer.connection)
  // 'issues' → thread.imports.setIssues(issues, context) (latest wins until running)
  ```
- [ ] Plugin: `buildReportFrame()` → SDK IIFE (vite `build`, `write: false`), frame IIFE with virtual module `virtual:report-worker-sdk`, sha-256 hash; `reportFrame()` plugin: `configureServer` serves both (rebuilt per `report-frame.html` request), `generateBundle` emits both.
- [ ] `npm run build` → `dist/report-frame.html` and `dist/report-frame.<hash>.js` exist; record size. Commit `spec/045: report-frame.html, a static sandboxed page`.

### Task 4: Declaration, app side, context, flag

**Files:** Modify `declaration.ts` (+ test), create `worker-frame.ts` (+ test), rewrite `WorkerReport.tsx`, modify `CustomReport.tsx` (+ test), create `reportContext.ts` (+ test), modify `features.ts`, `host/index.ts`, `mount.ts` (drop `mountWorkerReport`), `server/report-frame.js` (+ test, drop worker branch), `scripts/custom-reports/build-worker-report.mjs`.

- [ ] Failing tests:
  - declaration: `{"bridge":"2","render":"worker"}` → `{ render: 'worker' }`; `remote-dom-worker` and bridge `1` → `/older preview; rebuild it/`; none → `/iframe reports aren't supported/`; bad JSON, unknown render, bridge `3` → errors.
  - `worker-frame.test.ts` (jsdom, stub `contentWindow.postMessage`): iframe has `sandbox="allow-scripts"` only; nothing posted before `ready`; `ready` → `mount { code }` then the latest pending issues; messages from other sources ignored; `size` sets height clamped to `[0, MAX_FRAME_HEIGHT]` and ignores non-numbers; `error` → `onError`; second `load` → stops; no `ready` in `timeoutMs` → error.
  - `reportContext.test.ts`: builds `{ version: 1, rollupLevels, baseUrl, compareTo (ISO), roundTo }`.
  - `CustomReport.test.tsx`: worker declaration renders `WorkerReport` (mocked); no declaration shows the iframe-not-supported message.
- [ ] Implement; `WorkerReport` = `mountWorkerFrame` in an effect keyed on `code`, `sendIssues` on change, `onWarn` → `console.warn('[custom report] …')`.
- [ ] `npm run test`, `npm run typecheck` → pass. Commit `spec/045: mount worker reports in report-frame.html`.

### Task 5: Cross-browser proof (Playwright sandbox)

**Files:** Create `playwright/sandbox/worker.spec.ts`, `reports/worker-hostile.js`, `reports/worker-plain.js`, `reports/worker-injection.js`, `reports/worker-size.js`, `reports/react19/{package.json,Report.tsx}`, `global-setup.ts`; rewrite `harness/worker-report.tsx`; modify `harness/harness.ts`, `vite.config.ts` (plugin, hit counter, no-CSP control page, cache headers), `sandbox.spec.ts` (drop the old worker describe), `playwright.sandbox.config.ts` (global setup, Chrome note).

Tests (every browser):

- [ ] no network: hostile worker tries `fetch`, XHR, `WebSocket`, `EventSource`, `importScripts` (cross-origin and same-origin), `new Worker(url)`, a nested `blob:` worker that fetches, CSS `url()` in `style` and in a drawn `<style>`; server-side hit counter = 0. **Control**: the same report in `report-frame-no-csp.html` → hits > 0 for fetch, XHR, EventSource, importScripts, nested worker, both CSS `url()`.
- [ ] injection: drawn `<script>`, `onclick`, `<a href="javascript:…">`, `<img src=x onerror>`, `<iframe srcdoc>` don't run when clicked; **control**: the same markup in a plain sandboxed `srcdoc` frame runs.
- [ ] framed without `sandbox` → no `ready`, refusal text; framed with it → `ready`.
- [ ] plain-JS and React 19 reports draw issues; click, typing, `<select>` round-trip; issue updates redraw.
- [ ] height matches content after an update; a `100vh` report stops growing.
- [ ] bundle size and hits on a second open (annotated, logged).
- [ ] Run `npm run test:sandbox` (all three projects). Commit `spec/045: cross-browser worker report tests`.

### Task 6: Docs

- [ ] Update `docs/custom-reports-worker.md` (🔜 → ✅ only where enforced and tested), new `docs-check` blocks verified by `src/report-sdk/frame/blocklist.docs.test.ts`; update spec § 0 "To prove" results; update `CONTRIBUTING`-level notes if any. Run `npm run test`. Commit `spec/045: docs for worker reports in report-frame.html`.
