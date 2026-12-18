# spec/045 — Worker reports: SDK, drawing and the render-frame proposal

Status: **decided, 13 Dec 2026; see [§0](#0-decisions-second-review-13-dec-2026), which overrides later sections.** Starting point: Arthur's branch
`045-remote-dom-spike-testing` (one commit, `d1c70032`), which moved the [Remote DOM spike](./spike.md) into the app
behind the `customReportWorker` flag. Rules that are already decided or built are in
[docs/custom-reports-worker.md](../../../docs/custom-reports-worker.md), the source of truth; this page records the
reasoning, the open proposal and what still needs proving.

Status key: **Decided** · **Proposed** (needs a spike or a yes) · **Open**

## 0. Decisions, second review (13 Dec 2026)

These supersede the sections below where they differ; the sections are kept for the reasoning.

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Replaces                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | **Worker reports only; Forge first.** Iframe reports are shelved (kept for later, not shipped): they need COOP, which can't be set in Forge (Jira serves the top-level page), plus Chrome 158+. A secure custom report in Forge is the first goal.                                                                                                                                                                                                                                                                   | next-steps "web first"         |
| 2   | **One `custom` report type;** the file declaration picks the mode. With iframe shelved, one flag: `customReport` gates worker reports (`customReportWorker` goes).                                                                                                                                                                                                                                                                                                                                                   | §9                             |
| 3   | **Draw in a sandboxed frame, not the app page. One page:** a static `report-frame.html` in the app's own build (web and `dist-forge/`), framed with `sandbox="allow-scripts"`, starts the `blob:` worker **and** draws its output. Its `<meta>` CSP narrows whatever the host sends; it refuses to start unless `self.origin === 'null'`.                                                                                                                                                                            | §6 (two pages, auth server)    |
| 4   | **Frame CSP:** `script-src 'self'; worker-src blob:`, `img-src data: blob:`, `connect-src 'none'`. `worker-src` lets the worker start while a `<script src="blob:…">` slipped past the blocklist is still refused, so report code only ever runs in the worker.                                                                                                                                                                                                                                                      | §6                             |
| 5   | **Forge manifest:** `content.scripts: blob:` (Forge sets no `worker-src`, so workers fall back to `script-src`) and `read:avatar:jira` (icons), in one major version. **18 Dec: scope dropped** (spec/040: `read:jira-work` covers icons through `requestJira`; spec/041 says not to add it); only if icons need it. No `unsafe-inline` for scripts. The alternatives all need `unsafe-eval` or a window.                                                                                                            | handoff §9.3 (`unsafe-inline`) |
| 6   | **No auth server, `Connection-Allowlist`, WebRTC check or Chrome 158 gate on the worker path.** Every modern browser.                                                                                                                                                                                                                                                                                                                                                                                                | §1 "Not done"                  |
| 7   | **Data:** raw issues + `ReportContext`, pushed on every change. The context carries a `version`, bumped on any change an older reader would misread. No roll-ups from the app or the injected SDK; roll-up helpers come later as npm libraries.                                                                                                                                                                                                                                                                      | handoff §5 pull bridge         |
| 8   | **Links:** only the viewer's Jira site (known paths such as `/browse/KEY`) and `?report=<id>`; any other `href` renders as text with a warning. No "Open external link?" confirm: it was the last way data could leave. An admin domain allowlist is the extension path.                                                                                                                                                                                                                                             | §4 Links                       |
| 9   | **Kit naming (for later):** `atlaskit-<package>` with a subset of Atlaskit's own props (unsupported props dropped with a warning); `report-*` for our components with no Atlaskit equivalent.                                                                                                                                                                                                                                                                                                                        | §4 Kit                         |
| 10  | **v1 has no kit: plain HTML only** (changed 14 Dec, replacing a 5-component catalog). No Atlaskit, no `report-*` elements. Jira links are plain `<a href>` (row 8), hover text is `title`. First kit candidates when a real report needs them: `atlaskit-button`, `-lozenge`, `-badge`, `-tooltip`, `report-issue-link`.                                                                                                                                                                                             | §6 catalog of 14               |
| 11  | **React reports (when the kit exists)** import wrappers from our own npm package (React 19, `createRemoteComponent`; types list only supported props). No `@atlaskit/*` import alias. Never injected. Not needed in v1: React 19 renders plain elements in the fake DOM directly.                                                                                                                                                                                                                                    | `startWorkerReport` bundling   |
| 12  | **Frame code:** our own small classic-script (IIFE) bundle: Remote DOM's receiver and a DOM renderer that applies the blocklist, event forwarding, sizing and the image and link checks. No React, no Atlaskit. Classic script because module scripts and `import()` are fetched with CORS, and the opaque-origin frame is cross-origin even to our own files. When the kit comes: one bundle of the catalog, no `components` list in the file.                                                                      | §4 component manifest          |
| 13  | **Plain-element events:** the frame forwards an allowlist (`click`, `dblclick`, `input`, `change`, `submit` (always prevented), `keydown`/`keyup`, `focusin`/`focusout`, `pointerenter`/`pointerleave`, and `pointerover`/`pointerout`/`mouseover`/`mouseout` with `relatedTarget`, added 14 Dec for React's enter/leave handlers) as plain summaries; the SDK re-dispatches them, bubbling, in the fake DOM, so React's and Preact's root listeners work. `preventDefault` does nothing; the frame blocks defaults. | §4 per-element listeners       |
| 14  | **Images:** issue-type and priority icons only. The app collects the icon URLs it put in the data; the frame asks for a URL; the app checks it's in that set, fetches the bytes with `requestJira` (path from `/rest/` for gateway URLs, the site path for `/images/…`, as `bitovi/jira-measure-of-success` does), and transfers them; the frame shows a `blob:`. Avatars later (Gravatar and the avatar CDN aren't reachable through `requestJira`).                                                                | §4 Images                      |
| 15  | **Height:** the frame fits its content (ResizeObserver → `size` message), with a guard against `100vh` growth loops. Fill mode later, as opt-in.                                                                                                                                                                                                                                                                                                                                                                     | §6 messages                    |
| 16  | **Modals and popups stay inside the frame** for now. Later: an app-owned Atlaskit modal holding a second frame that the report draws into (a second Remote DOM root), so report content never covers the page.                                                                                                                                                                                                                                                                                                       | §6 overlay mode                |
| 17  | **Declaration:** `{ "bridge": "2", "render": "worker" }`. Files declaring `remote-dom-worker` or bridge `1` get "built for an older preview; rebuild it"; files with no declaration get "iframe reports aren't supported". No `"sdk"` field: the SDK is always injected.                                                                                                                                                                                                                                             | `declaration.ts`               |

**Still open:** web fonts as `data:` URLs; how the web app gets
site-hosted icons (`/images/icons/…`; Jira sends no CORS header, so try the gateway path, then the auth server limited
to the user's site); a committed, already-built report run by the sandbox tests on every change.

Later, with the kit: Atlaskit renders in the opaque-origin frame with no `localStorage` or cookie errors; the ~480 KB
catalog bundle is cached across opens; Atlaskit design tokens and dark mode in the frame.

**To prove in the spike** (Chrome, Firefox, WebKit; and Forge on prodcheck). Results of the first slice (14 Dec 2026,
plan: `docs/superpowers/plans/2026-12-14-worker-report-frame.md`, tests: `playwright/sandbox/worker.spec.ts`):

1. ✅ A `blob:` worker started by the sandboxed page inherits the `<meta>` CSP and has no network, in all three engines
   (fetch, keepalive, XHR, WebSocket, EventSource, cross-origin `importScripts`, nested `blob:` worker, CSS `url()`;
   control run without the CSP sees each). **Gap, accepted:** `script-src 'self'` lets Chrome and Firefox
   `importScripts` from the frame's own origin (our static host only); WebKit refuses.
2. ✅ On the web, a sandboxed page loads `'self'` classic scripts in all three engines. ✅ **Forge (18 Dec 2026,
   Chrome, a development install on bitovi-training):** `report-frame.html` from `dist-forge/` frames inside the Custom
   UI iframe (Forge's header allows `frame-src 'self'`), loads its `'self'` script from Forge's CDN, has origin `null`,
   and starts the `blob:` worker with `content.scripts: 'blob:'` in the manifest (Forge's header sets no `worker-src`,
   so `script-src` decides; not tried without it). The browser applies Forge's header CSP and the frame's `<meta>` CSP
   together, so the worker's network stays blocked even to hosts Forge allows: of the 36 attempts in
   `examples/hostile-worker-report/report.html`, 32 had a CSP violation for exactly that URL and 4 (cross-origin
   `new Worker(url)`) were refused by the browser first. Gap 1 holds: `importScripts` to the frame's own origin reached
   Forge's CDN. The example report renders 51 issues, events round-trip
   and the frame fits. Not yet: Safari and Firefox inside Jira. Details: docs/custom-reports-worker.md "In the Jira
   app (Forge)".
3. ✅ Our own renderer on `createRemoteConnection`, not `DOMRemoteReceiver` (throws on the first disallowed element,
   no attribute-value checks, deprecated) or `RemoteReceiver` (an extra tree to diff).
4. ✅ 76 KB (26 KB gzipped; SDK 62 KB of it). Firefox and WebKit cache it across opens; Chrome downloads it on every
   open, even `immutable` (opaque-origin frames don't share the HTTP cache).
5. ✅ React 19's root listener gets re-dispatched events: clicks, typing, `keydown`, a controlled `<select>` and a
   checkbox round-trip, and `onPointerEnter`/`onMouseEnter`/`onPointerLeave` fire. A controlled input lost keystrokes until control state sent back carried the sequence number of the last forwarded event (the frame drops older ones). Needed a form-control shim in the SDK and the DOM gaps `@remote-dom/react/polyfill` fills.
6. 🔜 Not tried (next slices).
7. ✅ Fit-to-content after updates; `100vh` content stops after 20 quick growths and scrolls.

## 1. Browsers — Decided

Worker mode is meant to run in **every modern browser**, not only Chrome. That is the main reason it exists.

- Iframe reports need `Connection-Allowlist` (Chrome/Edge 158+) because report code in a page can always reach WebRTC,
  which ignores CSP.
- A worker has no WebRTC, and a `blob:` worker inherits the CSP of the page that starts it (CSP 3; MDN). The frame
  page's `default-src 'none'` then blocks `fetch`, XHR, `WebSocket`, `EventSource`, `WebTransport` and
  `importScripts` in any browser. The sandboxed frame page gives the worker an opaque origin (no app storage).
- `Connection-Allowlist` stays as an extra layer where Chrome supports it.

**Not done:** `mountWorkerReport` reuses the iframe path's Chromium and WebRTC check (`openReportFrame` in
`src/report-sdk/host/mount.ts`), so worker reports are refused outside Chrome today, and no test has run one in Firefox
or WebKit.

## 2. Protocol — Decided

One `MessageChannel` port between the app side and the worker; everything on it is
[`@quilted/threads`](https://github.com/lemonmade/quilt/tree/main/packages/threads). Remote DOM needs it (functions
such as `connection.mutate` and click handlers cross as handles), so issues use it too: no plain messages on the port.

How the channel is set up: the app makes a `MessageChannel`, sends `port2` to `/report-frame` in the `mount` message,
and the frame page passes it to the worker in `{ type: 'connect', port }`. After that the frame page is out of the loop.

Calls: `render(connection)` and `setIssues(issues)` into the worker; `connection.mutate(records)` and kit events back.

## 3. The worker SDK — Decided: inject it, framework-neutral

The app ships the worker-side SDK and the frame page puts it in front of the report's code
(`new Blob([sdk, '\n', code])`). Reports no longer bundle it.

- **Contents:** Remote DOM's polyfills (the fake `document`), `@quilted/threads`, Remote DOM core, the `style`
  shim, the kit's custom elements, and `connectReport`, exposed as the global `reportSdk`. Measured: 62 KB, 20 KB
  gzipped.
- **Never React** or any other UI framework: reports may use React, Preact (Remote DOM publishes `@remote-dom/preact`),
  other frameworks or plain DOM calls, and bundle their own. React itself is 139 KB, 45 KB gzipped.
- **Why inject:** both ends of the channel come from the same app build, so upgrading threads or Remote DOM can't
  break old reports. The contract to reports becomes our JS API (`reportSdk.connectReport`, `root`, `onIssues`, kit
  element names and props, what the fake DOM supports), versioned by `bridge`. Without injection, each `report.html`
  freezes its own library versions, and a major upgrade of either library would need a new bridge version.
- In worker mode the SDK is always injected; no `"sdk": "bundled"` option (a second polyfill would clash).

### `connectReport` and `onIssues`

```js
const { root, onIssues } = reportSdk.connectReport();
root.textContent = 'Loading issues…';

onIssues((issues) => {
  const list = document.createElement('ul');
  for (const issue of issues) {
    const item = document.createElement('li');
    item.textContent = `${issue.key}: ${issue.fields.Summary}`;
    list.append(item);
  }
  root.replaceChildren(list);
});
```

- `root` is a `remote-root` element created at once; anything in it is mirrored. Drawing before the app connects is
  fine: `RemoteRootElement.connect` sends the existing tree.
- `onIssues(fn)` adds `fn` to the listeners that `setIssues` already calls (today only React's
  `useSyncExternalStore` in `startWorkerReport`); it calls `fn` at once if issues have already arrived.
- `startWorkerReport(Report)` becomes an optional React layer built on `connectReport`.
- Checked in the installed fake DOM: `createElement`, `append`, `textContent`, `setAttribute`, `replaceChildren`,
  `querySelector`, and an `innerHTML` **setter** that parses into elements (safe: the app only ever receives
  elements). An `appearance` attribute sets the kit's `appearance` property.

The bare-bones `report.html` is the manifest plus that script as `<script type="text/plain" id="report-worker">`, with
no build step.

## 4. What reports may draw — Decided direction: as much plain HTML as possible

Prefer allowing plain HTML with checks over replacing tags with kit components.

- **Links:** `<a>` allowed; `href` parsed with `new URL()`. The site's own Jira (`https:`) and `?report=<id>` open
  directly (through `openExternal`, so Forge works); any other `https:` URL shows an app-drawn "Open external link?"
  dialog with the full URL; `javascript:`, `data:`, `http:`, `blob:` and unparsable values are dropped. The app sets
  `rel` and `target`, and drops `ping`, `download`, `referrerpolicy`.
- **Images:** `img src` and `background-image: url()` only for URLs that exactly match image URLs the app put into the
  report's data (issue-type and priority icons, avatars), loaded through `resolveJiraImageSrc`. Exact matching because
  Gravatar avatar URLs fetch whatever `d=` says.
- **SVG:** allowed, from an allowlist of shapes and attributes.
- **Events on plain elements** (Proposed): today only kit elements' listeners reach the app, because only Remote DOM's
  element classes report `addEventListener` across the channel; the wire format and the receiver already carry
  `eventListeners` for any element. The injected SDK can report them for plain elements too (it would use a Remote DOM
  internal that isn't exported, acceptable with a pinned SDK), and the app attaches handlers for a list of event types,
  sending a plain summary (`type`, `key`, `value`). Plain `<button>` then works without the kit.
- **Kit:** the custom elements the app draws as real Atlaskit. Proposed names: `atlaskit-<package>` for Atlaskit
  (`@atlaskit/tooltip` → `<atlaskit-tooltip>`), since props are Atlaskit's and agents know that API; `report-*` for
  components we invent. Today: `ui-button`, `ui-lozenge`.
- **Component manifest** (Proposed): `"components": ["@atlaskit/button", "@atlaskit/tooltip"]` in `#report-manifest`;
  unknown names are refused, unlisted kit elements dropped with a warning. Each component needs a small adapter:
  props, events (as plain data), content props via slots (`slot="content"`), dropping props that navigate (`href` on
  Button, Avatar, Tag), and declarative stand-ins for callbacks that must return values synchronously (Select's
  `filterOption`).

## 5. CSS — Decided: report stylesheets, `report.html` first

What styles a worker report today (checked in the running app): only its `style` attributes, after the filter.
`<style>` is dropped; `class` matches only CSS already on the page (the app's Tailwind build, which includes `fixed`,
`inset-0`, `z-50`, `w-screen`, `h-screen`; Atlaskit's Compiled classes, bundled at build time; and Emotion classes
injected at runtime). The app's Tailwind reset removes browser defaults (`<h2>` 16px, normal weight; `<ul>` no
bullets). Atlaskit design tokens (`--ds-*`) aren't defined on the page.

Decided: `<style>` in `report.html` (outside the worker script) first — read and checked once, plain CSS, any
framework; `<style>` drawn into `root` later, for styles built at runtime and libraries that write `<style>` (many
write into `document.head`, which the SDK would have to forward).

How CSS is made safe depends on where reports are drawn (section 6):

| Step                                                       | Drawn in the app page                                                        | Drawn in a render frame       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------- |
| Parse without applying (`new CSSStyleSheet().replaceSync`) | Yes                                                                          | Not needed                    |
| Drop unsafe at-rules, check declarations                   | Yes; allow `@layer`; `@property` only with renamed variables                 | CSP blocks loads; little else |
| Keep it inside the report                                  | `@scope ([data-report-output])` (Chrome 118, Safari 17.4, Firefox 146)       | Free: own document            |
| Map `:root`, `html`, `body`, `:host` to the report's box   | Yes (Tailwind v4 puts its variables on `:root`)                              | Free                          |
| Keep the app's classes off report elements                 | Prefix report classes (`done` → `r7-done`), including escaped Tailwind names | Free                          |
| Browser defaults                                           | Undo the app's reset inside the box with `revert`, skipping kit components   | Free                          |
| A report's own Tailwind build                              | Works with the steps above; test with a Tailwind v4 report                   | Works as is                   |

## 6. Where to draw the output — Decided: a sandboxed frame (one page, not two: see §0)

Today (Arthur's branch) the worker's output is drawn **in the app page**. Proposed: draw it in a sandboxed iframe
served by us, `/report-render`, that runs only our code. The report's code stays in the worker in `/report-frame`.

```
App page (tokens)
├─ iframe /report-render   sandbox="allow-scripts", opaque origin; CSP script-src 'self' (no inline),
│     our bundle: React + Remote DOM receiver + Atlaskit       connect-src 'none', img-src data: blob:
│     draws the report; sizes itself; asks for space
└─ hidden iframe /report-frame   report CSP; starts the worker
      └─ blob: worker   report code + injected SDK
             ▲ threads port ──────────────► /report-render (render, setIssues)
```

Why the worker stays: report code must not run in a window (WebRTC, COOP). Why the render frame needs no
`Connection-Allowlist`: it never runs report code, and `script-src 'self'` without `'unsafe-inline'` stops even an
injected `onclick` or `javascript:` URL from running.

### Trade-offs

| Goal                               | Draw in the app page                  | Draw in a render frame                                                  |
| ---------------------------------- | ------------------------------------- | ----------------------------------------------------------------------- |
| As much plain HTML as possible     | Allowlist; every element needs checks | Blocklist of things that run code or navigate                           |
| Report CSS, own Tailwind           | Section 5's app-page column           | Free                                                                    |
| SVG                                | `id` prefixing, `url(#id)` rules      | Mostly free                                                             |
| `<dialog>`, `popover`, forms, `id` | Blocked                               | Allowed (top layer stays in the frame; no autofill in an opaque origin) |
| Atlaskit                           | The app's own copy                    | Our bundle, same version, one copy per frame                            |
| Popups and modals                  | Page-wide                             | Clipped to the frame unless it grows or overlays (below)                |
| Sizing                             | Natural                               | Auto-height messages                                                    |
| A missed check                     | Next to the user's tokens: fails open | Inside an isolated frame: fails safe                                    |
| Browsers / COOP                    | Every modern browser, no COOP         | Same                                                                    |

### Render frame blocklist

Allowed by default; dropped: `script`, `iframe`, `frame`, `object`, `embed`, `portal`, `fencedframe`, `meta`, `base`,
`on*` attributes, `srcdoc`, any `javascript:` value. Links (`<a href>`, `action`, `formaction`, SVG `href` to another
document) are intercepted and sent to the app's link check; the frame never navigates. Images only as `data:`/`blob:`
(Jira images resolved by the app). Kit elements not in the manifest are dropped with a warning.

### Messages: sizing and asking for more space

The render frame runs our code, so the app can trust what it says about size, but its content is the report's, so it
must decide space from what Atlaskit actually opened, not from requests the report makes.

| Direction   | Message                                          | Meaning                                                                                                                                                                                                        |
| ----------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| app → frame | `mount { components, port }`                     | Load these components; `port` is the threads port to the worker                                                                                                                                                |
| app → frame | `issues { issues }`                              | Forwarded to the worker with `setIssues`                                                                                                                                                                       |
| app → frame | `viewport { top, left, width, height }`          | Where the frame sits on screen and how much room the page has, so popups can place themselves                                                                                                                  |
| frame → app | `ready`, `error { message }`, `warn { message }` | Lifecycle and author warnings                                                                                                                                                                                  |
| frame → app | `size { height }`                                | Content height (ResizeObserver); the app sets the iframe's height, so there's no inner scrollbar                                                                                                               |
| frame → app | `space { mode: 'grow', height }`                 | A popup near the bottom needs more room: the frame grows while it is open                                                                                                                                      |
| frame → app | `space { mode: 'overlay', open }`                | A modal (or a popup that can't fit) opened: the app makes the iframe a transparent, fixed, full-viewport layer while it is open, and the frame offsets its content so nothing moves; `open: false` restores it |
| frame → app | `link { href }`, `report { id }`                 | A link was clicked: the app checks it, confirms external ones, opens via `openExternal`, or moves to the report                                                                                                |

The app only accepts these from the render frame's window. Open: overlay mode lets report content cover the page while
a modal is open (a fake login prompt, say); decide whether that's acceptable for Atlaskit modals, or whether overlays
get a visible "Custom report" frame.

### Atlaskit in the frame: sizes

Measured with the installed packages, gzipped, on top of a 54 KB base (React + Remote DOM receiver): button 25,
lozenge 18, tooltip 31, dynamic-table 72, select 109, tabs 3, dropdown-menu 68, modal-dialog 42, avatar 55 (+3 CSS),
badge 19, progress-bar 47, section-message 24, spinner 10, tag 84 (+9 CSS). **All 14 together: 482 KB JS + 11 KB CSS**
(they share a lot). Start with one bundle of the whole catalog and keep the manifest, so splitting per component later
changes no report.

## 7. The render-frame spike — to plan (checks updated in §0)

Must show, in Chrome, Firefox and WebKit:

1. Atlaskit renders in an opaque-origin frame under `script-src 'self'`, with no errors from `localStorage` or
   cookies (Button, Lozenge, Tooltip, DropdownMenu, Modal).
2. Arthur's example report draws through a `components` manifest with `atlaskit-*` names; a click round-trips.
3. Auto-height: the iframe matches the content, on load and after filtering; no inner scrollbar.
4. Space: a Tooltip and a DropdownMenu near the bottom are fully visible (grow), and a Modal covers the viewport
   (overlay) with the report not moving and the page restored on close.
5. Plain HTML gets browser defaults; a `<style>` and `class` in the report apply; a Tailwind v4 build works.
6. The blocklist drops each blocked item, and an injected inline handler doesn't run (CSP), with a control that shows
   the check can fail.
7. No network from the worker or the render frame, including CSS `url()` in a report `<style>`.
8. The bundle is cached for the sandboxed frame across two opens (count server hits).
9. Measurements: bundle size, time to first draw, memory for one and for five frames.

If 1 or 4 fails badly, draw in the app page and use section 5's app-page column.

## 8. Open (as of the first review; see §0 for what is still open)

1. Overlay mode and page-covering modals (section 6).
2. Forge: the render page and bundle as Forge resources (also open for iframe reports).
3. Atlaskit design tokens and dark mode: the app doesn't load an Atlaskit theme today.
4. Web fonts as `@font-face` with `data:` URLs.
5. A committed, already-built report run by the sandbox tests on every change, to catch compatibility breaks.
6. Accessibility attributes (`aria-*`, `role`) in the app-page allowlist, if we stay there.

## 9. Also found in review of Arthur's branch

- One report type `custom` with the file choosing its mode, instead of the spike's `custom-iframe` and
  `custom-remote-dom-worker` types with a flag each. Simpler, but the per-type flags let a site allow worker reports
  while blocking iframe reports until COOP exists (and in Forge, where COOP can't be set). To settle with Arthur.
- Small: adapters without `forwardRef` (React warning), the 210 KB file parsed twice per issues update,
  `inspect-report.mjs` can't see worker reports (it reports a working one as failed).
- Remaining attack tests for the app-page design: raw Remote DOM messages that skip React (`slot` overriding a prop,
  malformed nodes), the open-tab attack against Arthur's arrangement, other worker network APIs.
