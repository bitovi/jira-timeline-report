# Custom reports: worker mode

**Source of truth** for what a worker custom report can and can't do. For the shelved iframe reports, and the parts
both modes share (Reports space, `report.html`, newest file wins), see [custom-reports-iframe.md](./custom-reports-iframe.md).
Supported browsers are **not** shared: see [Where it runs](#where-it-runs).
Writing one? Start with [custom-reports-authoring.md](./custom-reports-authoring.md).

> Changing any behavior below? Update this page in the same change. Agents: use the
> `keeping-custom-report-docs-current` skill. The tables marked "checked" are compared with the code by
> [blocklist.docs.test.ts](../src/report-sdk/frame/blocklist.docs.test.ts).

Status key: ✅ works today · 🔜 decided, not built · ❓ not decided

**Experimental.** Behind the `customReport` feature flag, which adds "Custom" to the Report type dropdown (opening
`?report=<id>` runs a saved custom report either way). Worker reports are the only custom reports: iframe reports are
shelved. Decisions and reasoning:
[render-frame-and-sdk.md § 0](../spec/045-vibe-coded-reports/remote-dom-worker/render-frame-and-sdk.md#0-decisions-second-review-13-dec-2026).

## What it is

The report's **code** runs in a worker with no network. What it **draws** is shown by the **report frame**, a static
page from the app's own build that runs only our code. Neither the code nor what it draws reaches the app page.

```
App page (has the user's Jira tokens)
└─ iframe: report-frame.html     sandbox="allow-scripts" (opaque origin), <meta> CSP: no network, our scripts only
   │                             runs our code: starts the worker, draws its output (blocklist), forwards events
   └─ blob: worker               the injected SDK + your report code, on a fake DOM (Remote DOM); inherits the CSP
          ▲ one MessageChannel, owned by the frame: drawing out, issues and events in
```

The app and the frame exchange only plain messages: the app sends `mount { code }` and `issues { issues, context, data }`;
the frame sends `ready`, `size { height }`, `error`, `warn` and `open { url }` (a clicked work-item link). The app accepts them only from the frame's window, and
the frame only from its parent.

**Why a worker:** it runs in **every modern browser**. A page can always reach WebRTC, which ignores CSP; a worker has
no WebRTC, so the CSP it inherits from the frame blocks all of its network use. Iframe reports needed
`Connection-Allowlist` (Chrome 158+) for that.

## Making one

| Step                                                                                                                                                                                                                                                                             | Status |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Plain JavaScript, no build: copy [examples/worker-report/report.html](../spec/045-vibe-coded-reports/examples/worker-report/report.html) (the sandbox tests run this exact file)                                                                                                 | ✅     |
| With a framework (React 19, Preact, …): bundle your entry into one `report.html` with `node scripts/custom-reports/build-worker-report.mjs <entry> <out.html>`. Example: [react19/Report.tsx](../playwright/sandbox/reports/react19/Report.tsx)                                  | ✅     |
| Attach it the same way as any custom report: a file named `report.html` on the saved report's work item (see the iframe page). `report-sdk publish` adds its source, `report.zip`, which the app ignores                                                                         | ✅     |
| Locally, with live Jira data and the same frame as the app: the author harness, `report-sdk new <dir>` then `npm run dev`, `check`, `publish` ([packages/report-sdk](../packages/report-sdk/README.md)). Its static check catches mistakes early; it isn't the security boundary | ✅     |
| A published npm package for the harness                                                                                                                                                                                                                                          | 🔜     |

### Drafts: a local file with live data

`/?draft=1&primaryReportType=custom` in the web app runs a report that isn't published yet. The user opens it from a
local `report.html` ([packages/report-kit](../packages/report-kit/README.md)), and it follows that file as it changes.

| Rule                                                                                                                                                                                             | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| The app takes a draft only from the page that opened the tab. **Any page can do that**, so a draft gets no more trust than a published report: same frame, sandbox and CSP, and it can't publish | ✅     |
| Publishing takes a click in the app, outside the report frame. It writes as the signed-in user, and says first if it would replace a published report                                            | ✅     |
| Issues, tokens and errors are never sent back to the file. The file sends its code only to the app's origin                                                                                      | ✅     |
| The local preview runs the same frame, inlined in a `blob:` document; its CSP names the frame's script by hash instead of `'self'`. Sample data only                                             | ✅     |
| In the Jira app (Forge)                                                                                                                                                                          | ❌     |
| The kit (`/report-kit/`) in the production build; today only the dev server has it                                                                                                               | ❓     |

### The file declaration

A `report.html` says which mode it was built for, and carries its code as text the app page never runs:

```html
<script type="application/json" id="report-manifest">
  { "bridge": "2", "render": "worker" }
</script>
<script type="text/plain" id="report-worker">
  const { root, onIssues } = reportSdk.connectReport();
  …
</script>
```

| Declaration                                       | Result                                                                                       | Status |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------ |
| `{ "bridge": "2", "render": "worker" }`           | Runs as a worker report                                                                      | ✅     |
| `"render": "remote-dom-worker"`, or bridge `"1"`  | Refused: "This report was built for an older preview; rebuild it with the current template." | ✅     |
| None, or `"render": "iframe"`                     | Refused: "Iframe reports aren't supported; rebuild it as a worker report"                    | ✅     |
| Unknown `render`, other `bridge`, bad JSON        | Refused with an error explaining why                                                         | ✅     |
| Worker declaration but no `#report-worker` script | Refused                                                                                      | ✅     |

Bridge `"2"` names the SDK's API below (`reportSdk.connectReport`, `root`, `onIssues`, forwarded events, what the fake
DOM supports). There is no `"sdk"` field: the SDK is always injected.

## What the report receives

```js
const { root, onIssues } = reportSdk.connectReport();
root.textContent = 'Loading issues…';
onIssues((issues, context) => {
  root.textContent = `${issues.length} issues`;
});
```

| Value                       | Meaning                                                                                                                                                                                            | Status |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `reportSdk.connectReport()` | A global from the injected SDK. Returns `{ root, onIssues }`; call it any time, as often as you like (same `root`).                                                                                | ✅     |
| `root`                      | An element; everything inside it is drawn in the frame. Drawing before the issues arrive is fine.                                                                                                  | ✅     |
| `onIssues(listener)`        | Calls `listener(issues, context, data)` on every update, and at once if issues have arrived. Returns an unsubscribe function. Push only: there are no calls to ask for data.                       | ✅     |
| `issues`                    | Raw Jira issues from the report's Sources, fields keyed by **display name** (`fields.Summary`, `fields.Status`). Sent again whenever the Sources change.                                           | ✅     |
| `context`                   | `{ version: 1, rollupLevels, roundTo, compareTo (ISO date), baseUrl, teamData, theme }`, plain JSON. `version` goes up on any change an older report would misread. Sent with every issues update. | ✅     |
| `context.rollupLevels`      | The Timing setting of every hierarchy level, top first. A "Report on" level left in the saved report doesn't trim it.                                                                              | ✅     |
| `context.teamData`          | Team settings in effect: team → hierarchy level (or `defaults`) → settings, with inherited values filled in. `__GLOBAL__` is for teams with none of their own.                                     | ✅     |
| `context.theme`             | The site's status colors: status → `{ background, text }`, by the names in `rolledUp[].status`. None for `unknown`.                                                                                | ✅     |
| `data.rolledUp`             | The same issues rolled up by the app, like the built-in reports; see below.                                                                                                                        | ✅     |

Everything arrives in one message, once the issues and settings have all loaded, and again when any of them changes. So
`issues` and `data.rolledUp` always describe the same issues.

#### Rolled-up issues

`data.rolledUp` has one entry per issue whose level is in `rollupLevels`; match it to the raw issue by `key`. It uses the
site's timing and team settings, so the numbers match the built-in reports. Releases aren't included.

| Field                                      | Meaning                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `key`, `type`, `summary`, `hierarchyLevel` | The issue                                                                                                                      |
| `parentKey`, `childKeys`                   | Its parent (or `null`) and the loaded issues directly under it                                                                 |
| `team`                                     | Its team's name                                                                                                                |
| `start`, `due`                             | Rolled-up dates, `YYYY-MM-DD` or `null`                                                                                        |
| `lastPeriod`                               | `{ start, due }` as of `context.compareTo`; `null` if the issue didn't exist then                                              |
| `status`, `statusReason`                   | `complete`, `blocked`, `warning`, `behind`, `ahead`, `new`, `notstarted`, `ontrack` or `unknown` (no dates), and why, in words |
| `completedWorkingDays`, `totalWorkingDays` | % complete is the first divided by the second; the total can be 0                                                              |

This is a public contract: fields may be added, never renamed or removed. 🔜 Roll-up helpers, for reports that need
different rules, will be published later as npm libraries.

### The channel

The frame creates one `MessageChannel` and hands one end to the worker in a `{ type: 'connect', port }` message.
Everything on it uses [`@quilted/threads`](https://github.com/lemonmade/quilt/tree/main/packages/threads); the app
page never sees this traffic. Both ends come from the same app build (the SDK is injected), so library upgrades don't
break old reports.

| Over the port                                           | Direction      | Status |
| ------------------------------------------------------- | -------------- | ------ |
| `render(connection)`: start drawing into Remote DOM     | frame → worker | ✅     |
| `setIssues(issues, context, data)`                      | frame → worker | ✅     |
| `dispatch(event)`: a forwarded event                    | frame → worker | ✅     |
| `connection.mutate(records)`: drawing changes           | worker → frame | ✅     |
| `listen(types)`: the event types the report listens for | worker → frame | ✅     |

## What report code can do

The app injects a **framework-neutral** SDK in front of the report's code: Remote DOM's fake DOM, `@quilted/threads`,
shims for `style` and form controls, event re-dispatch and `connectReport`. It never injects React or any other UI
framework; a report bundles its own or uses plain DOM calls.

| Capability                                                                                                                                 | Status                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Plain DOM calls: `createElement`, `append`, `textContent`, `setAttribute`, `replaceChildren`, `querySelector`, an `innerHTML` setter       | ✅                                                                                                         |
| React 19, bundled into the report (`createRoot(root)`): state, effects, events, controlled inputs                                          | ✅                                                                                                         |
| Preact and other frameworks                                                                                                                | ❓ Expected to work like React; untested                                                                   |
| Data and math libraries (lodash, date-fns, `d3-scale`, `d3-shape`), bundled in                                                             | ✅                                                                                                         |
| Form controls: `value`, `checked`, `<select>` `options`/`selectedIndex`/`value`, `type`, `defaultValue`                                    | ✅ Kept in the worker and mirrored to the real control                                                     |
| Libraries that need a real DOM or `window` (most charting libraries, `@atlaskit/*`)                                                        | ❌ Don't run in a worker                                                                                   |
| Layout reads (`getBoundingClientRect`, real sizes), `focus()`                                                                              | ❌ (`focus()` does nothing)                                                                                |
| Any network: `fetch`, XHR, `WebSocket`, `EventSource`, `importScripts` from another origin, nested workers, `sendBeacon`-style `keepalive` | ❌ Blocked by the inherited CSP; see [Known gaps](#known-gaps) for `importScripts` on the app's own origin |
| WebRTC                                                                                                                                     | ❌ Doesn't exist in workers                                                                                |
| Workers of its own (`Worker`, `SharedWorker`)                                                                                              | ❌ The SDK removes them before the report runs (and the CSP keeps any worker off the network)              |
| Storage of the app (`localStorage`, cookies, IndexedDB)                                                                                    | ❌ Opaque origin                                                                                           |

## What it may draw

Plain HTML, as much of it as possible: the frame is the report's own document, so everything **not** blocked below is
drawn as is, including `id`, `class`, `aria-*`, `role`, `data-*`, forms, tables, `<style>`, `<dialog>` and
`popover`. Each dropped item is logged once as a console warning in the app, such as
`[custom report] dropped element <script>`. A dropped element leaves an empty placeholder, so the rest still draws.

There is **no kit** yet: no Atlaskit components and no custom elements (`atlaskit-*`, `report-*` are dropped). Hover
text is the `title` attribute. 🔜 When a kit comes, its elements are named `atlaskit-<package>` with a subset of
Atlaskit's props, and `report-*` for our own; first candidates: `atlaskit-button`, `-lozenge`, `-badge`, `-tooltip`,
`report-issue-link`.

### Dropped elements (checked)

<!-- docs-check:blocked-elements -->

| They run code, load other documents or change how URLs resolve                         |
| -------------------------------------------------------------------------------------- |
| `script` `iframe` `frame` `object` `embed` `portal` `fencedframe` `meta` `base` `link` |

<!-- /docs-check:blocked-elements -->

Also dropped: any custom element (a name with `-`), and anything that isn't an element name.

### Dropped attributes (checked)

<!-- docs-check:blocked-attributes -->

| Attribute                                        | Why                                                                                                      |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `on*` (every event handler attribute)            | Runs code                                                                                                |
| `srcdoc`                                         | Loads a document                                                                                         |
| `href` `xlink:href` `action` `formaction` `ping` | Navigate or send requests; `<a href>` to a work item on the viewer's Jira site is kept ([links](#links)) |
| `src` `srcset` `poster` `background`             | Load content; `img` `src` is allowed as a `data:image/…` URL                                             |
| `is`                                             | Customized built-in elements                                                                             |

<!-- /docs-check:blocked-attributes -->

Also dropped: any attribute whose value is a `javascript:` URL (after the spaces, tabs and control characters
browsers ignore), and any name that isn't an attribute name. Only the form-control properties `value` (`input`,
`textarea`, `select`), `checked` (`input`), `selected` (`option`) and the SDK's own `noSelection` (`select`: no option
selected, as after `select.value = 'unknown'` or `selectedIndex = -1`) may be set as properties.

Every element is created in the HTML namespace (Remote DOM sends only a tag name), so an `<svg>` is an inert HTML
element: it doesn't render as SVG, and SVG's own ways to load or run code don't exist. 🔜 [SVG](#svg) needs namespace
support.

Both the blocklist and the CSP stop the same attacks: a `<script>`, `onclick` or `javascript:` link that got past the
blocklist still couldn't run (`script-src 'self'`, no `unsafe-inline`), and nothing can load.

### Events

| Event                                                                                                   | Status |
| ------------------------------------------------------------------------------------------------------- | ------ |
| Listeners on plain elements, with `addEventListener` or a framework's root listener (React's `onClick`) | ✅     |

<!-- docs-check:forwarded-events -->

Forwarded types: `click` `dblclick` `input` `change` `submit` `keydown` `keyup` `focusin` `focusout` `pointerenter` `pointerleave` `pointerover` `pointerout` `mouseover` `mouseout`

<!-- /docs-check:forwarded-events -->

1. The frame listens on the report's output for the types above, only those the report has listeners for, and numbers
   each event it forwards.
2. It sends the worker a plain summary: the target element, `type`, and `key`, `code`, `value`, `checked`,
   `selectedIndex`, `button`, modifier keys and, for pointer and mouse events, the `relatedTarget` element (or `null`
   when it is outside the report). Never the event object.
3. The SDK sets the fake control's `value`/`checked`/selection, then dispatches the event on the fake element, bubbling
   as the real one did, so plain listeners and React's root listener both see it.

Events arrive after the real one is over, so `preventDefault()` does nothing. The frame itself blocks the defaults
that matter: a **form never submits** (also `form-action 'none'`) and nothing can be dragged out. React's `onPointerEnter`/`onMouseEnter` work: React builds them from the forwarded over/out events and their
`relatedTarget`. Controlled inputs work: every forwarded event is numbered, every
`value`/`checked`/`selected`/`noSelection` the worker sends back carries the number of the last event it had seen, and the frame
ignores one older than the user's latest input on that control, so fast typing never loses a keystroke.

### Styles

The report is drawn in the frame's own document, so its CSS applies only there and browser defaults apply (`<h2>` is
bold and large, `<ul>` has bullets). The frame sets only `body { margin: 0 }`.

| Rule                                                                                                                   | Status |
| ---------------------------------------------------------------------------------------------------------------------- | ------ |
| `style` attributes, React `style={{ … }}` objects and `<style>` elements drawn into `root` apply as written            | ✅     |
| Any `url()` they name (images, fonts, `@import`) doesn't load: the CSP has `default-src 'none'`, `img-src data: blob:` | ✅     |
| `<style>` in `report.html` itself, outside `#report-worker`                                                            | 🔜     |
| Web fonts as `data:` URLs                                                                                              | ❓     |

### Size and containment

| Rule                                                                                                                                                                          | Status |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| The frame fits its content's height (no inner scrollbar), after every update                                                                                                  | ✅     |
| Content sized from the frame (`height: 100vh`) grows with it; after 20 quick growths in a row the frame stops growing, scrolls instead, and warns                             | ✅     |
| Everything the report draws, `position: fixed`, `<dialog>` and popovers included, stays inside the frame                                                                      | ✅     |
| A report's error text shows in the app capped at 200 characters and labelled as the report's own, so it can't pose as the app; at most 50 distinct drawing warnings per frame | ✅     |
| The frame doesn't scroll sideways: content wider than the frame is cut off. Put wide tables in a box with `overflow-x: auto` (checked in Forge, 18 Dec 2026)                  | ✅     |
| 🔜 Modals over the page: an app-owned modal holding a second frame the report draws into                                                                                      | 🔜     |

### Links

| Rule                                                                                                                                                                                                                                                                          | Status |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `<a href>` to a work item on the viewer's own Jira site, exactly `<site>/browse/PROJ-123` over https (the site from the app's context, never from the report), is kept and looks like a link                                                                                  | ✅     |
| Clicking it (or a middle click, or Enter) opens the work item: the frame asks the app with an `open` message, and the app checks the URL again and opens it in a new tab (`openExternal`: `window.open` on the web, `router.open` in Forge). The frame itself never navigates | ✅     |
| Any other `href` (another site, a query or fragment, credentials, another path, `http:`, a key longer than 20 characters or a number longer than 10 digits) is dropped with a warning, so the `<a>` is plain text. `target` doesn't matter                                    | ✅     |
| 🔜 `?report=<id>` links that move to another saved report                                                                                                                                                                                                                     | 🔜     |

No external links, not even after a confirm: a URL carrying data is the last way a report could send data out. The
only data a kept link can carry is a work-item key on a site the viewer already uses. Rule:
[links.ts](../src/report-sdk/frame/links.ts).

### Images

| Image                                                                                                                            | Status     |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `img src` as a `data:image/…` URL                                                                                                | ✅         |
| Any other `src` (Jira, `https:`, `blob:`)                                                                                        | ✅ Dropped |
| Issue-type and priority icons: `img src` exactly matching an icon URL in the report's data, fetched by the app, shown as `blob:` | 🔜         |
| Avatars (Gravatar, Atlassian's avatar CDN aren't reachable through `requestJira`)                                                | 🔜 later   |

### SVG

🔜 Decided to allow, not built: needs elements created in the SVG namespace, then an allowlist (`svg` `g` `path` `rect`
`circle` `ellipse` `line` `polyline` `polygon` `text` `tspan` `title`, gradients; geometry, `fill`, `stroke`, `opacity`,
`transform`, `viewBox`; `url(#id)` only). `use`, `image`, `a`, `foreignObject`, `animate`, `set` stay dropped.

## Where it runs

What keeps a worker report off the network, in any browser:

- **The CSP.** The frame's `<meta>` policy is
  `default-src 'none'; script-src 'self'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'`.
  It narrows whatever the host sends, and the `blob:` worker inherits it.
- **No WebRTC** in workers.
- **Opaque origin.** The app frames the page with `sandbox="allow-scripts"` only. The page refuses to start unless its
  origin is opaque (`self.origin === 'null'`), so nobody can use it unsandboxed.
- **Only our code runs in a window.** The frame's code is one classic script from the app's own build (module scripts
  and `import()` would be fetched with CORS, which the opaque origin fails). Report code only ever runs in the worker:
  `worker-src blob:` starts it, while `script-src 'self'` refuses any `blob:` or inline script in the page.

| Browser                                   | Status                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Chrome, Firefox, Safari (WebKit), web app | ✅ All sandbox tests pass in all three engines. No browser or WebRTC check.                                   |
| Jira app (Forge)                          | ✅ Runs (checked by hand in Chrome on 18 Dec 2026, see below). Safari and Firefox inside Jira not checked yet |

The frame is `report-frame.html` plus `report-frame.<hash>.js` (76 KB, 26 KB gzipped, of which the injected SDK is
62 KB), built by [vite-plugin-report-frame.ts](../vite-plugin-report-frame.ts) into the web build and the Forge build
(`dist-forge/`, beside `index.html`) and served by the dev server. The script's name carries a content hash, so a
host can cache it forever. Measured across two opens in one tab and after a reload: Firefox and WebKit download it
once; **Chrome downloads it on every open** (the opaque-origin frame doesn't share the HTTP cache).

### In the Jira app (Forge)

Forge serves the frame from the app's own CDN origin, with Forge's own CSP header. The browser applies **both** that
header and the frame's `<meta>` policy, so a request must pass both: the `<meta>` policy still blocks everything, even
hosts Forge's header allows (the Jira site, `api.atlassian.com`, Forge's CDN). What the app needs from Forge:

- `permissions.content.scripts: ['blob:']` in `manifest.yml`. Forge's header sets no `worker-src`, so the worker falls
  back to `script-src`, which has no `blob:` without it. Not `unsafe-inline`: no inline script runs anywhere.
- Forge's header allows `frame-src 'self'`, so the app can frame `report-frame.html` from its own bundle.
- No new scope. Icons (🔜) will come through `requestJira`, which `read:jira-work` already covers (spec/040); add
  `read:avatar:jira` only if that turns out not to be enough.
- The CSP change makes a **major version** of the app: each site's admin has to accept the upgrade.

Checked by hand on 18 Dec 2026, Chrome, a development install on bitovi-training: the example report renders, clicks
and typing round-trip, the frame fits its content, and its origin is `null`.
[The hostile example](../spec/045-vibe-coded-reports/examples/hostile-worker-report/report.html) makes 36 attempts:
fetch, keepalive, `no-cors`, XHR, WebSocket, EventSource, `importScripts`, `new Worker(url)` and a nested `blob:`
worker, each against the Jira site, `api.atlassian.com`, Forge's CDN and an unknown host. There were no leaks. 32 were
blocked with a CSP violation for exactly that URL (`connect-src` or `script-src-elem`), and devtools showed each
request fail as `csp`. The 4 cross-origin `new Worker(url)` were refused by the browser before CSP applied. Its CSS
`url()` loads were blocked too. Known gap 1 holds in Forge as well: `importScripts` to the frame's own origin reached
Forge's CDN (HTTP 422). Re-run on 19 Dec, after the SDK stopped giving report code workers: 28 blocked by CSP, and all
8 worker attempts fail because there is no `Worker`.

## Known gaps

1. **`importScripts` on the app's own origin.** The worker inherits `script-src 'self'`, so in Chrome and Firefox it can
   `importScripts('https://<app origin>/anything?data=…')`: a request carrying data, but only to our own static host
   (S3 on the web, Forge's CDN in Forge, where it was seen to arrive), never to a server the report's author controls.
   WebKit refuses it. Other origins are refused everywhere. Tested, and accepted for now.
2. **Chrome re-downloads the frame bundle** on every open (above). Small enough today; matters when a kit adds
   ~480 KB.
3. **A committed, already-built report** run by the sandbox tests on every change, to catch a bridge break. The plain
   example and the React 19 report are built from source on each run.
4. **DevTools fetches source maps outside the CSP.** With DevTools open, a `sourceMappingURL` comment could make the
   browser request a URL that carries data. A drawn `<style>` loses those comments, even split over several text
   nodes, and report code can't start workers, so data can't reach one. The report's own code can still name a source
   map, but it is fixed before any issues arrive. Accepted.
5. **Forge is checked by hand only.** CI can't log in to Jira, so the Forge checks above aren't automated; the unit test
   only proves the frame is in the Forge build where the app looks for it. Repeat them with the hostile example after a
   change to the frame, its CSP or the manifest. Safari and Firefox inside Jira are not checked yet.

## Enforced by / tested by

| Rule                                             | Enforced in                                                                                                                                                                                                      | Tested in                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dropped elements, attributes, properties         | [blocklist.ts](../src/report-sdk/frame/blocklist.ts), [renderer.ts](../src/report-sdk/frame/renderer.ts)                                                                                                         | [blocklist.test.ts](../src/report-sdk/frame/blocklist.test.ts), [renderer.test.ts](../src/report-sdk/frame/renderer.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts); this page by [blocklist.docs.test.ts](../src/report-sdk/frame/blocklist.docs.test.ts)                                                     |
| Frame CSP, sandbox check, worker start, one port | [report-frame.html](../src/report-sdk/frame/report-frame.html), [main.ts](../src/report-sdk/frame/main.ts)                                                                                                       | [worker.spec.ts](../playwright/sandbox/worker.spec.ts) (no network, injection, unsandboxed refusal, each with a control run)                                                                                                                                                                                                    |
| Event forwarding, form submit blocked            | [frame/events.ts](../src/report-sdk/frame/events.ts), [worker/events.ts](../src/report-sdk/worker/events.ts), [form-controls.ts](../src/report-sdk/worker/form-controls.ts)                                      | [form-controls.test.ts](../src/report-sdk/worker/form-controls.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts) (plain JS and React 19)                                                                                                                                                                         |
| Size and the 100vh guard                         | [size.ts](../src/report-sdk/frame/size.ts), [worker-frame.ts](../src/report-sdk/host/worker-frame.ts)                                                                                                            | [size.test.ts](../src/report-sdk/frame/size.test.ts), [worker-frame.test.ts](../src/report-sdk/host/worker-frame.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts)                                                                                                                                               |
| App ⇄ frame messages, errors                     | [worker-frame.ts](../src/report-sdk/host/worker-frame.ts), [WorkerReport.tsx](../src/react/reports/CustomReport/WorkerReport.tsx)                                                                                | [worker-frame.test.ts](../src/report-sdk/host/worker-frame.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts) (another window's `issues`, `mount` and `open` are ignored, each with a control from the right window)                                                                                              |
| File declaration                                 | [declaration.ts](../src/report-sdk/host/declaration.ts)                                                                                                                                                          | [declaration.test.ts](../src/report-sdk/host/declaration.test.ts), [CustomReport.test.tsx](../src/react/reports/CustomReport/CustomReport.test.tsx)                                                                                                                                                                             |
| Context                                          | [reportContext.ts](../src/react/reports/CustomReport/reportContext.ts), [CustomReport.tsx](../src/react/reports/CustomReport/CustomReport.tsx)                                                                   | [reportContext.test.ts](../src/react/reports/CustomReport/reportContext.test.ts), [CustomReport.test.tsx](../src/react/reports/CustomReport/CustomReport.test.tsx)                                                                                                                                                              |
| Rolled-up issues, theme and team settings        | [rolledUp.ts](../src/react/reports/CustomReport/rolledUp.ts), [reportTheme.ts](../src/react/reports/CustomReport/reportTheme.ts), [useReportSettings.ts](../src/react/reports/CustomReport/useReportSettings.ts) | [rolledUp.test.ts](../src/react/reports/CustomReport/rolledUp.test.ts), [CustomReport.test.tsx](../src/react/reports/CustomReport/CustomReport.test.tsx), [worker.spec.ts](../playwright/sandbox/worker.spec.ts)                                                                                                                |
| Injected SDK (fake DOM, shims, `connectReport`)  | [src/report-sdk/worker/](../src/report-sdk/worker/)                                                                                                                                                              | [style-shim.test.ts](../src/report-sdk/worker/style-shim.test.ts), [form-controls.test.ts](../src/report-sdk/worker/form-controls.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts)                                                                                                                              |
| Forge build and manifest                         | [vite.forge.config.ts](../vite.forge.config.ts), [manifest.yml](../manifest.yml) (`content.scripts: 'blob:'`)                                                                                                    | [vite.forge.config.test.ts](../vite.forge.config.test.ts); by hand with [the hostile example](../spec/045-vibe-coded-reports/examples/hostile-worker-report/report.html)                                                                                                                                                        |
| Links                                            | [links.ts](../src/report-sdk/frame/links.ts), [blocklist.ts](../src/report-sdk/frame/blocklist.ts), [main.ts](../src/report-sdk/frame/main.ts), [worker-frame.ts](../src/report-sdk/host/worker-frame.ts)        | [links.test.ts](../src/report-sdk/frame/links.test.ts), [renderer.test.ts](../src/report-sdk/frame/renderer.test.ts), [worker-frame.test.ts](../src/report-sdk/host/worker-frame.test.ts), [worker.spec.ts](../playwright/sandbox/worker.spec.ts) (clicks open through the app, other links dropped, the frame never navigates) |
| Drafts: opener only, publish on click            | [draft/](../src/report-sdk/draft/), [CustomReport/draft/](../src/react/reports/CustomReport/draft/), [vite-plugin-report-kit.ts](../vite-plugin-report-kit.ts)                                                   | [file.test.ts](../src/report-sdk/draft/file.test.ts), [publish.test.ts](../src/report-sdk/draft/publish.test.ts), [draft-connection.test.ts](../src/react/reports/CustomReport/draft/draft-connection.test.ts), [DraftReportBar.test.tsx](../src/react/reports/CustomReport/draft/DraftReportBar.test.tsx)                      |
| Feature flag                                     | [reports.ts](../src/configuration/reports.ts)                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                               |

Run the sandbox tests with `npm run test:sandbox` (Chromium, Firefox and WebKit; no Jira needed). CI runs
`--project=chrome`.
