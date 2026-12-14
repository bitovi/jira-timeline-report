# Custom reports: worker mode

**Source of truth** for what a worker custom report can and can't do. For iframe reports, and the parts both modes
share (Reports space, `report.html`, newest file wins), see [custom-reports-iframe.md](./custom-reports-iframe.md).
Supported browsers are **not** shared: see [Where it runs](#where-it-runs).

> Changing any behavior below? Update this page in the same change. Agents: use the
> `keeping-custom-report-docs-current` skill. The tables marked "checked" are compared with the code by
> [components.docs.test.ts](../src/react/reports/CustomReport/remote/components.docs.test.ts).

Status key: ✅ works today · 🔜 decided, not built · ❓ not decided

**Experimental.** Behind the `customReportWorker` feature flag ("Custom reports: worker mode"). With the flag off, a
worker report shows "Worker reports are turned off". Not ready for production until the attack tests under
[Known gaps](#known-gaps) exist.

## What it is

The report's **code** runs in a worker inside the locked-down report frame page, with no network and no access to the
app. What it **draws** is sent to the app page and drawn there, as real Atlaskit components and plain HTML. The app
draws only what this page allows; everything else is dropped.

🔜 **Decided 13 Dec 2026, not built:** the output moves out of the app page into a sandboxed frame. One static page,
`report-frame.html`, served from the app's own build (web and Forge), starts the worker **and** draws what it sends;
it runs only our code. Worker reports are the only custom reports in the first release, and Forge comes first; iframe
reports are shelved. The rest of this page describes today's code, with the planned changes marked 🔜. Reasoning and
the full list: [render-frame-and-sdk.md § 0](../spec/045-vibe-coded-reports/remote-dom-worker/render-frame-and-sdk.md#0-decisions-second-review-13-dec-2026).

```
App page (has the user's Jira tokens)
├─ <div data-report-output>      the report's output, drawn by the app from an allowlist
└─ hidden iframe: /report-frame  sandboxed (opaque origin); the report CSP (+ Connection-Allowlist in Chrome)
   └─ blob: worker               your report code on a fake DOM (Remote DOM); inherits the CSP
          ▲ one MessageChannel to the app: drawing updates out, clicks and issues in
```

Because the report's output lives in the app page, **this page's allowlist is a security control**, alongside the
sandbox. A rule missing here is a hole.

**Why a worker:** it is meant to run in **every modern browser**, not just Chrome. Iframe reports need
`Connection-Allowlist` (Chrome 158+ only) because a page can always reach WebRTC, which ignores CSP. A worker has no
WebRTC, so the CSP it inherits from the frame page can block all of its network use in any browser. See
[Where it runs](#where-it-runs) for what is built.

## Making one

| Step                                                                                                                                                                 | Status |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Write a React component and call `startWorkerReport(Report)` from `src/report-sdk/worker`. Example: `spec/045-vibe-coded-reports/examples/worker-report/Report.tsx`. | ✅     |
| Build it into one `report.html`: `node scripts/custom-reports/build-worker-report.mjs [entry.tsx] [out.html]`                                                        | ✅     |
| Attach it the same way as an iframe report (see the iframe page)                                                                                                     | ✅     |
| A published SDK package and template                                                                                                                                 | 🔜     |
| React reports import kit wrappers from our own npm package (React 19; types list only the supported props). The app never injects React.                             | 🔜     |

### The file declaration

A `report.html` says which mode it was built for. The build script writes both parts:

```html
<script type="application/json" id="report-manifest">
  { "bridge": "1", "render": "remote-dom-worker" }
</script>
<script type="text/plain" id="report-worker">
  …bundled report code, never run by the app page…
</script>
```

| Declaration                                           | Result                                                                      | Status |
| ----------------------------------------------------- | --------------------------------------------------------------------------- | ------ |
| None, or `"render": "iframe"`                         | Runs as an iframe report                                                    | ✅     |
| `"render": "remote-dom-worker"`                       | Runs as a worker report (if the flag is on)                                 | ✅     |
| Unknown `render`, `bridge` other than `"1"`, bad JSON | Refused with an error explaining why                                        | ✅     |
| Worker declaration but no `#report-worker` script     | Refused                                                                     | ✅     |
| `"sdk": "bundled" \| "host"` (inject the SDK runtime) | Dropped: the SDK will always be injected                                    | —      |
| `{ "bridge": "2", "render": "worker" }`               | Runs as a worker report                                                     | 🔜     |
| `"render": "remote-dom-worker"` or bridge `"1"`       | Refused: "built for an older preview; rebuild it with the current template" | 🔜     |
| No declaration                                        | Refused: iframe reports are shelved                                         | 🔜     |

## What the report receives

```tsx
startWorkerReport(({ issues }) => (issues ? <p>{issues.length} issues</p> : <p>Loading…</p>));
```

| Prop      | Value                                                                                                                                                                                                                                | Status |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| `issues`  | Raw Jira issues from the report's Sources, fields keyed by **display name** (`fields.Summary`, `fields.Status`). `undefined` while loading; updates whenever the Sources change.                                                     | ✅     |
| `context` | The report's settings as plain JSON (`ReportContext`: rollup levels, team settings, compare-to, rounding) with a `version`, bumped whenever a change would make an older reader misread it. Sent again whenever the settings change. | 🔜     |

No roll-ups (rolled-up dates, % complete, status versus compare-to) come from the app or the SDK. 🔜 Roll-up helpers
will be published later as npm libraries that read `issues` and `context`.

### The channel (decided 13 Dec 2026)

The app and the worker talk over one `MessageChannel` port, which the app sends to the frame page and the frame page
hands to the worker in a `{ type: 'connect', port }` message. Everything on that port uses
[`@quilted/threads`](https://github.com/lemonmade/quilt/tree/main/packages/threads) (calls and results as numbered
arrays, functions passed as handles), because Remote DOM's drawing traffic needs it. There are no plain messages on
the port.

| Over the port                                       | Direction    | Status |
| --------------------------------------------------- | ------------ | ------ |
| `render(connection)`: start drawing into Remote DOM | app → worker | ✅     |
| `setIssues(issues)`: new raw issues                 | app → worker | ✅     |
| `connection.mutate(records)`: drawing changes       | worker → app | ✅     |
| Kit events (a `Button` click)                       | app → worker | ✅     |

Bridge `"1"` means `@quilted/threads` 4.x, Remote DOM 1.x and the calls above. A major upgrade of either library, or a
change to the calls, needs a new bridge version: reports bundle their own copy of the worker side, so an older
`report.html` must keep working. 🔜 Bridge `"2"`: the app injects the worker side, so both ends of the port always come
from one app build and library upgrades don't break reports. Bridge 2 then names the SDK's API (`connectReport`,
issues and context, kit element names and props, forwarded events). ❓ A committed, already-built report that the
sandbox test runs on every change, to catch a break.

## What report code can do

**Any framework (decided 13 Dec 2026).** The app will inject a framework-neutral SDK into the worker: Remote DOM's fake
DOM, `@quilted/threads`, the kit's custom elements and `connectReport`. It will **never inject React** or any other UI
framework; a report bundles its own (React, Preact, …) or uses plain DOM calls. 🔜 Not built: today each report
bundles the SDK and React through `startWorkerReport`.

| Capability                                                                                            | Status                                                                                        |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| React components, hooks, state, effects                                                               | ✅                                                                                            |
| Plain DOM calls, Preact (Remote DOM publishes `@remote-dom/preact`), other frameworks                 | 🔜                                                                                            |
| Data and math libraries (lodash, date-fns, `d3-scale`, `d3-shape`), bundled in                        | ✅                                                                                            |
| Inline `style={{ … }}` objects (sent as a `style` attribute, then filtered: see [Styles](#styles))    | ✅                                                                                            |
| Libraries that need a real DOM or `window` (most charting libraries, `@atlaskit/*` imported directly) | ❌ Don't run in a worker                                                                      |
| Layout reads (`getBoundingClientRect`, refs to real elements)                                         | ❌                                                                                            |
| Any network: `fetch`, `WebSocket`, `importScripts`                                                    | ❌ Blocked by the inherited CSP (`default-src 'none'`); also `Connection-Allowlist` in Chrome |
| WebRTC                                                                                                | ❌ Doesn't exist in workers                                                                   |

## What it may draw

Anything not listed in the allowed tables is **dropped**, and the app logs a console warning once per message, for
example `[custom report] dropped element <img>`.

### HTML elements (checked)

<!-- docs-check:html-tags -->

| Group  | Allowed elements                                                             |
| ------ | ---------------------------------------------------------------------------- |
| Layout | `div` `span` `section` `header` `footer` `br` `hr`                           |
| Text   | `p` `h1` `h2` `h3` `h4` `h5` `h6` `strong` `em` `b` `i` `small` `code` `pre` |
| Lists  | `ul` `ol` `li`                                                               |
| Tables | `table` `caption` `thead` `tbody` `tfoot` `tr` `th` `td`                     |

<!-- /docs-check:html-tags -->

| Element                                                  | Status                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `a`                                                      | Dropped today. 🔜 Allowed for Jira links only: see [Links](#links)                                                 |
| `img`                                                    | Dropped today. 🔜 Allowed for Jira icon URLs in the report's data: see [Images](#images)                           |
| `svg` and its shapes                                     | Dropped today. 🔜 Allowed from an allowlist: see [SVG](#svg)                                                       |
| `input`, `select`, `textarea`, `button`, `form`, `label` | Dropped today. 🔜 Allowed in the sandboxed frame, usable through [forwarded events](#events); a form never submits |
| `script`, `style`, `link`, `meta`, `base`                | Dropped: they run code, restyle the whole app or change how URLs resolve                                           |
| `iframe`, `object`, `embed`, `video`, `audio`            | Dropped: they load content                                                                                         |
| `dialog`, anything with `popover`                        | Dropped: they draw above the page, outside the report's box. 🔜 In the sandboxed frame they stay inside the frame  |

### Attributes (checked)

Plain HTML elements keep only these attributes:

<!-- docs-check:html-attributes -->

| Attribute           | Rule                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| `class`             | Passed through today (see [Known gaps](#known-gaps): the app's own CSS classes apply). 🔜 Prefixed per report |
| `style`             | Filtered: see [Styles](#styles)                                                                               |
| `title`             | Text only                                                                                                     |
| `colspan` `rowspan` | Numbers up to 3 digits                                                                                        |

<!-- /docs-check:html-attributes -->

Everything else is dropped, including `id`, `name`, `data-*`, `aria-*`, `role`, `tabindex` and every `on*` attribute.
🔜 In the sandboxed frame this becomes a blocklist: attributes are kept unless they run code or load or navigate
(`on*`, `srcdoc`, `javascript:` values, `href`/`action`/`formaction` outside the link rule), so `id`, `aria-*`,
`role` and `data-*` work.

### Events

| Event                                             | Status                                                          |
| ------------------------------------------------- | --------------------------------------------------------------- |
| Kit `Button`'s `onClick`                          | ✅ Called with **no arguments** (the event can't cross threads) |
| Handlers on plain HTML elements (`<div onClick>`) | ❌ Never fire today. 🔜 Forwarded and re-dispatched (below)     |

Why plain elements can't listen today: in the worker only Remote DOM's own element classes (the kit) report their
`addEventListener` calls across the channel. A plain `div` created by the fake DOM keeps its listener to itself.
Reporting each element's listeners wouldn't help React or Preact anyway: they put one listener per event type on the
root, not on each element.

🔜 Decided 13 Dec 2026, not built: **forward and re-dispatch.**

1. The frame listens on the report's output for an allowlist of event types: `click`, `dblclick`, `input`, `change`,
   `submit`, `keydown`/`keyup`, `focusin`/`focusout`, `pointerenter`/`pointerleave`. It forwards only the types the
   report listens for.
2. It sends the worker a plain summary: the element, `type`, and safe details (`key`, `value`, `checked`,
   `selectedIndex`, modifier keys, pointer position relative to the target), never the event object.
3. The SDK sets the fake element's `value`/`checked`, then dispatches a matching event on it that bubbles, so React's
   and Preact's root listeners and plain `addEventListener` all see an ordinary event.

Events arrive asynchronously, so `preventDefault()` has no effect. The frame itself blocks default actions that
matter (form submit, navigation, drag and drop). Prefer uncontrolled inputs or `change` over a value updated on every
keystroke: the round trip can move the cursor.

### Kit components (checked)

The **kit** is our name for the custom elements a worker report can draw that the app turns into real Atlaskit
components. Today: `ui-button` → Atlaskit `Button`, `ui-lozenge` → Atlaskit `Lozenge`. They're defined in
`src/report-sdk/worker/kit.ts` (the report side) and `remote/components.tsx` (the app side). React reports import the
wrappers below from `src/report-sdk/worker`; plain JS creates the elements by name.

<!-- docs-check:kit -->

| Component | Element      | Props                                                                                          |
| --------- | ------------ | ---------------------------------------------------------------------------------------------- |
| `Button`  | `ui-button`  | `appearance`: `default` `primary` `subtle` `warning` `danger` `discovery`; `onClick`; children |
| `Lozenge` | `ui-lozenge` | `appearance`: `default` `inprogress` `moved` `new` `removed` `success`; children               |

<!-- /docs-check:kit -->

An unknown `appearance` falls back to `default`.

🔜 Decided 13 Dec 2026, not built: kit elements are renamed `atlaskit-<package>` and take a subset of Atlaskit's own
props (anything unsupported is dropped with a warning); `report-*` names are for our own components with no Atlaskit
equivalent. The first catalog:

| Element             | Draws                                                                |
| ------------------- | -------------------------------------------------------------------- |
| `atlaskit-button`   | Atlaskit `Button`                                                    |
| `atlaskit-lozenge`  | Atlaskit `Lozenge`                                                   |
| `atlaskit-badge`    | Atlaskit `Badge`                                                     |
| `atlaskit-tooltip`  | Atlaskit `Tooltip` (stays inside the report's frame)                 |
| `report-issue-link` | `key="PROJ-12"` → a link to that issue on the viewer's own Jira site |

Other components are added when a real report needs one. The frame loads the whole catalog as one bundle; a report
doesn't list the components it uses.

### What styles a report's elements today

Checked in the running app, 13 Dec 2026. A worker report's elements sit inside the app page, so the app's own CSS
applies to them:

| Source                                                                                                                                                    | Effect on report elements                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The app's Tailwind build (`dist/production.css`), incl. its reset (`@tailwind base`)                                                                      | Plain HTML loses browser defaults: `<h2>` is 16px, normal weight, no margin; `<ul>` has no bullets or indent. `class` can use any Tailwind class the app happens to use. |
| Atlaskit's CSS: Compiled `.compiled.css` files bundled with the app (`._1e0c1txw` style classes), plus Emotion styles injected at runtime (`.css-iizffw`) | Styles the kit components. Their class names are generated and change between Atlaskit versions.                                                                         |
| Inherited from the app                                                                                                                                    | Font family (system font stack), colour, line height                                                                                                                     |
| Atlaskit design tokens (`var(--ds-text)` …)                                                                                                               | Not defined on the page (the app doesn't load an Atlaskit theme), so reports can't use them                                                                              |
| The report's `style` attributes                                                                                                                           | Applied after the filter below                                                                                                                                           |
| The report's own stylesheets                                                                                                                              | None: `<style>` is dropped ([Stylesheets](#stylesheets) is 🔜)                                                                                                           |

### Styles

The `style` attribute is split into declarations, and each one is kept or dropped:

| Rule                                                                                                                                                 | Status |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Ordinary properties and values are kept (`color`, `display: flex`, `gap`, `width`, custom properties like `--gap`)                                   | ✅     |
| Any value that can load a URL is dropped: `url(`, `image-set(`, `image(`, `src(`, `element(`, `paint(`, `cross-fade(`, `expression(`, `-moz-binding` | ✅     |
| Any value with a backslash (CSS escapes can spell `url(`) or a comment (`/* */`) is dropped                                                          | ✅     |
| `position` must be exactly `static`, `relative`, `absolute` or `sticky`; `fixed` and `var(...)` are dropped                                          | ✅     |
| Names that aren't CSS properties (`css-text`, `set-property`, `length`, `has-own-property`, …) are dropped                                           | ✅     |
| 🔜 `background-image: url(...)` allowed when the URL is one of the report's [image URLs](#images)                                                    | 🔜     |
| ❓ An allowlist of CSS property names instead of the current checks                                                                                  | ❓     |

### Stylesheets

🔜 Decided 13 Dec 2026, not built. Today a report can only use `style` attributes; `<style>` is dropped.

| Where the CSS is                                     | When to use                                                                                   | Status   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------- |
| `<style>` in `report.html`, outside `#report-worker` | Most reports: fixed styles. Read and checked once, when the file loads; no JavaScript needed. | 🔜 first |
| `<style>` the report draws into `root`               | Styles built at runtime, and frameworks or CSS-in-JS libraries that write `<style>` elements  | 🔜 later |

🔜 In the sandboxed frame (decided 13 Dec 2026) the report's CSS applies in the frame's own document: the CSP blocks
`url()` loads and the frame is the report's box, so a report's own Tailwind build works as is, and steps 4 and 5 below
aren't needed. The steps describe drawing in the app page.

Either way the app applies the stylesheet only after making it safe:

1. Parse it with `new CSSStyleSheet().replaceSync(css)`, which builds rules without applying them (and ignores
   `@import`).
2. Keep style rules, `@media`, `@supports`, `@container` and `@keyframes`; drop every other at-rule (`@font-face`,
   `@import`, `@namespace`, …).
3. Check every declaration with the [Styles](#styles) rules (no `url()`, no `position: fixed`, …). The browser has
   already resolved escapes and comments by then.
4. Limit it to the report's box with `@scope ([data-report-output]) { … }`, so `body { display: none }` matches
   nothing. `@scope` is in Chrome 118, Safari 17.4 and Firefox 146.
5. Prefix every class the report uses, in the CSS and on its elements (`done` → `r7-done`), so report classes never
   meet the app's CSS. This also closes [Known gaps](#known-gaps) item 2.

Not Shadow DOM: Atlaskit puts its styles in the page's `<head>`, which wouldn't reach kit components inside a shadow
root.

### Containment

| Rule                                                                                                                                                                            | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| The output box has `contain: paint; overflow: clip; isolation: isolate`, so even fixed-position content stays inside and is clipped to it                                       | ✅     |
| In the sandboxed frame, the frame fits its content's height (no inner scrollbar), with a guard against `100vh` content growing forever. Popups and modals stay inside the frame | 🔜     |

### Links

🔜 Decided 13 Dec 2026, not built. `<a>` is allowed; `href` is parsed with `new URL()` and checked by the app. The
frame never navigates.

| `href`                                                              | On click                                                         |
| ------------------------------------------------------------------- | ---------------------------------------------------------------- |
| The viewer's own Jira site, on known paths (e.g. `…/browse/PROJ-1`) | Opens through `openExternal` (so it works in Forge)              |
| `?report=<id>`                                                      | Moves within the app to that saved report                        |
| Anything else, including other `https:` sites                       | Not a link: the text shows, the `href` is dropped with a warning |

No external links, not even after a confirm: a link carrying data in its URL is the last way a report could send
data out, and users click through confirms. ❓ Later, if asked for: domains an admin allows.

The app sets `rel="noopener noreferrer"` and `target` itself, and drops `ping`, `download`, `referrerpolicy`, and the
report's own `target` and `rel`.

### Images

🔜 Decided 13 Dec 2026, not built. Until then, Jira icons can't be shown.

- **Issue-type and priority icons** only. `img src` must **exactly** match an icon URL the app put into the report's
  data. Exact matching, not a domain allowlist, because some image hosts fetch whatever a URL parameter says (Gravatar's
  `d=`).
- The frame can only show `data:` and `blob:` images, so it asks the app for each URL. The app fetches the bytes with
  `requestJira` (Forge) or the user's token (web) and hands them to the frame, which shows them as `blob:`. Same
  approach as `bitovi/jira-measure-of-success`.
- **Avatars later:** they come from Gravatar and Atlassian's avatar CDN, which `requestJira` can't reach.
- A report's own images as `data:` URLs or inline SVG are fine.

### SVG

🔜 Decided to allow, not built. Planned rules (spec/045 `remote-dom-rendering.md`):

- Allowed: `svg` `g` `path` `rect` `circle` `ellipse` `line` `polyline` `polygon` `text` `tspan` `title`, gradients.
- Attributes: geometry, `fill`, `stroke`, `opacity`, `transform`, `viewBox`. `url(...)` only as `url(#id)` inside the
  report; ids get a per-report prefix.
- Dropped: `use`, `image`, `a`, `foreignObject`, `animate`, `set`, `script`, `style`.

## Where it runs

**Goal: every modern browser** (decided before the spike; restated 13 Dec 2026). This is the main reason worker mode
exists. Iframe reports are limited to Chrome and Edge 158+ because only `Connection-Allowlist` blocks WebRTC from a
page; worker mode doesn't depend on that header.

What keeps a worker report off the network in any browser:

- **The CSP.** A `blob:` worker inherits the CSP of the page that started it (the frame page's `default-src 'none'`),
  which blocks `fetch`, XHR, `WebSocket`, `EventSource`, `WebTransport` and `importScripts`.
- **No WebRTC.** `RTCPeerConnection` doesn't exist in workers.
- **Opaque origin.** The frame page is a sandboxed iframe without `allow-same-origin`, so the worker can't read the
  app's storage, cookies or IndexedDB.
- **Only our code runs in a window.** The frame page runs our bootstrap; report code never runs in a page.
- `Connection-Allowlist` still applies in Chrome, as an extra layer.

🔜 Decided 13 Dec 2026, not built: the frame page becomes a static `report-frame.html` in the app's own build, served
the same way on the web and in Forge, so worker reports no longer need the auth server, `Connection-Allowlist`, the
WebRTC check or Chrome 158. Its `<meta>` CSP (`script-src 'self'; worker-src blob:`, `connect-src 'none'`,
`img-src data: blob:`) narrows whatever policy the host sends, and the worker inherits both. It refuses to start unless
its origin is opaque (`self.origin === 'null'`), so another site can't frame it without the sandbox. In Forge the
manifest adds `content.scripts: blob:`: Forge sets no `worker-src`, so workers fall back to `script-src`, which has no
`blob:` today.

| Browser                       | Status                                                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome or Edge 158+           | ✅                                                                                                                                                                                                                                                |
| Firefox, Safari, older Chrome | ❌ Refused today: the worker path reuses the iframe path's browser and WebRTC check (`openReportFrame` in `mount.ts`). 🔜 Remove that check for worker mode, and run the worker sandbox tests in Firefox and WebKit to prove the CSP holds there. |
| Jira app (Forge)              | ✅ Refused with "not available yet" (same message as iframe reports). 🔜 Forge is the first target for worker reports: they don't need COOP, which Forge can't have.                                                                              |

## Known gaps

Not yet covered by tests (see spec/045 `remote-dom-worker/spike.md` § Findings → Next). Items 1 to 3 are about drawing
in the app page; 🔜 once output moves into the sandboxed frame, a miss there stays inside an isolated frame instead,
and the frame needs its own attack tests.

1. **Messages that skip React.** A hostile worker can send raw drawing messages. Known cases: a child with
   `slot="onClick"` replaces the button's click handler; malformed nodes make the app's renderer throw (caught by the
   custom report's error boundary, so only the report goes down).
2. **`class` with the app's CSS.** The app's built Tailwind only contains classes the app uses, but those include
   `fixed`, `inset-0`, `z-50`, `w-screen` and `h-screen`, and Atlaskit adds its own generated classes at runtime.
   `class="fixed inset-0"` isn't checked by the style filter; `contain: paint` should still hold it in the box.
   🔜 Fixed by prefixing report classes ([Stylesheets](#stylesheets) step 5).
3. **The open-tab attack, in this arrangement.** The frame page ignores messages not from the app, so it should be
   safe; no test covers it.
4. **Other network APIs from the worker:** `EventSource`, `WebTransport`, nested workers, `fetch` with `keepalive`.
5. **Other browsers.** No test has run a worker report in Firefox or WebKit; the CSP inheritance that blocks the
   network there is specified (CSP 3, MDN) but unverified here.

## Enforced by / tested by

| Rule                                               | Enforced in                                                                                                             | Tested in                                                                                                                                                                                                                                      |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Elements, attributes, kit, events                  | [components.tsx](../src/react/reports/CustomReport/remote/components.tsx)                                               | [sandbox.spec.ts](../playwright/sandbox/sandbox.spec.ts) with [hostile-worker.tsx](../playwright/sandbox/reports/hostile-worker.tsx); this page by [components.docs.test.ts](../src/react/reports/CustomReport/remote/components.docs.test.ts) |
| Styles                                             | [sanitize-style.ts](../src/report-sdk/host/sanitize-style.ts)                                                           | [sanitize-style.test.ts](../src/report-sdk/host/sanitize-style.test.ts)                                                                                                                                                                        |
| Containment box, error display                     | [WorkerReport.tsx](../src/react/reports/CustomReport/WorkerReport.tsx)                                                  | [sandbox.spec.ts](../playwright/sandbox/sandbox.spec.ts)                                                                                                                                                                                       |
| File declaration                                   | [declaration.ts](../src/report-sdk/host/declaration.ts)                                                                 | [declaration.test.ts](../src/report-sdk/host/declaration.test.ts)                                                                                                                                                                              |
| Worker start, one port, frame page CSP             | [report-frame.js](../server/report-frame.js), [mount.ts](../src/report-sdk/host/mount.ts)                               | [report-frame.test.js](../server/report-frame.test.js), [sandbox.spec.ts](../playwright/sandbox/sandbox.spec.ts)                                                                                                                               |
| Worker side (React on Remote DOM, kit, style shim) | [src/report-sdk/worker/](../src/report-sdk/worker/)                                                                     | [style-shim.test.ts](../src/report-sdk/worker/style-shim.test.ts)                                                                                                                                                                              |
| Feature flag, mode choice                          | [CustomReport.tsx](../src/react/reports/CustomReport/CustomReport.tsx), [features.ts](../src/configuration/features.ts) | —                                                                                                                                                                                                                                              |

Run the sandbox tests with `npm run test:sandbox -- --project=chrome` (no Jira needed).
