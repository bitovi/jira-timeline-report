# spec/045 — Remote DOM worker reports: spike design

Status: **design approved for a spike** (6 Dec 2026). Branch `045-remote-dom-spike`, off `045-custom-reports`.
Background and the full idea: [../remote-dom-rendering.md](../remote-dom-rendering.md). Why the window-handle
leak matters: [../cdn-response-headers.md](../cdn-response-headers.md).

## Goal

Decide whether to build a second kind of custom report: report code runs in a **worker** inside the sandbox,
and its output is drawn in the app page as real Atlaskit through [Remote DOM](https://github.com/Shopify/remote-dom).
The spike answers:

1. Can the app and a worker inside `/report-frame` carry Remote DOM's traffic (mutations up, event calls down)?
2. Does the worker stay cut off from the network when it is started by `/report-frame` itself, with no second
   iframe?
3. Can the same `/report-frame` page run both kinds of report side by side?
4. What does it cost: bundle size, click-to-render latency, lines per Atlaskit adapter?

If 1–3 hold and 4 is acceptable, the next step is the sanitizer attack suite (proving step 2 in
[../remote-dom-rendering.md](../remote-dom-rendering.md#proving-it-if-pursued)), then a production design.

## Decisions so far

### Two report types

| Report type key            | Sandbox                                                    | Draws                     | Libraries                           |
| -------------------------- | ---------------------------------------------------------- | ------------------------- | ----------------------------------- |
| `custom-iframe`            | `report.html` runs as a page in a `srcdoc` frame (today's) | Inside its own frame      | Anything (D3, canvas, charting)     |
| `custom-remote-dom-worker` | Report code runs in a worker started by `/report-frame`    | The app page, via the kit | The kit, allowlisted HTML/SVG, math |

The `-remote-dom-worker` suffix leaves room for other worker-based renderers later.

### Where things are stored

| What                            | Where                                                                            | Set by                    |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------- |
| Which sandbox a report uses     | `primaryReportType` in the saved report's `queryParams` (work item's JSON block) | Report author or agent    |
| What the file was built for     | File declaration in `report.html`: `"render": "iframe" \| "remote-dom-worker"`   | The build or template     |
| Which sandboxes the site allows | One feature flag per report type, in the Features panel                          | Whoever can edit Features |

- Existing saved reports have `primaryReportType=custom`; the app reads `custom` as `custom-iframe` (same
  pattern as the `secondaryReport` → `cardsReport` alias in `src/jira/features/fetcher.ts`).
- If the file declaration doesn't match the report type, the app shows an error ("this file was built for the
  worker sandbox") instead of running it. A file with no declaration counts as `iframe`.

### Why `custom-iframe` needs COOP and `custom-remote-dom-worker` doesn't

A page that opens the app with `window.open` keeps a handle to its tab. Through it, the page can reach every
window in the tab (`w.frames[0].frames[0]`) and `postMessage` a `MessagePort` into the report's window. The
report then sends the viewer's issues back through the port. No network is used, so `Connection-Allowlist`
and the CSP don't stop it. Reproduced in `spikes/connection-allowlist/opener.mjs` and `openee.mjs`.

- `Cross-Origin-Opener-Policy: same-origin` on the app cuts those handles. It must be a response header from
  CloudFront ([../cdn-response-headers.md](../cdn-response-headers.md)); **not built yet**, and neither is the
  app-side check that refuses iframe reports without it.
- The WebRTC probe that runs before every report (`mountReport` + `server/report-frame.js`) checks
  `Connection-Allowlist`, not COOP. COOP doesn't affect WebRTC, and a page with no COOP passes the probe.
- The report author, not the viewer, picks the report type. So while `custom-iframe` can run at all, every
  viewer on the site depends on COOP.
- A worker isn't a window, so `frames[]` can't reach it. `custom-remote-dom-worker` needs no COOP, and can
  run in the Jira plugin, where Jira serves the outer page and we can't set COOP.

### No second iframe for the worker

Today: app → iframe #1 (`/report-frame`, `Connection-Allowlist: ()` + report CSP) → iframe #2 (`srcdoc`,
the report). iframe #2 exists so the report is a separate page whose navigation iframe #1 can watch. A
worker has no page and can't navigate, so `custom-remote-dom-worker` starts the worker **in iframe #1**:

```
App page
 └─ iframe #1: /report-frame        our code only: WebRTC probe, starts the report, relays
     ├─ mode "iframe":            iframe #2 (srcdoc) — report.html runs and draws here
     └─ mode "remote-dom-worker": blob: worker       — report code runs here; the app page draws it
```

iframe #1 is reachable through `frames[0]`, but it runs only our code and ignores messages not from `parent`.

## The spike

### Layout

All spike code lives in `spikes/remote-dom/`; `src/` is untouched. Uses stable Chrome 158+ (the
`Connection-Allowlist` requirement).

| File                   | What it does                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `report/` (Vite build) | The sample report + kit + Remote DOM polyfill, built into one script string for the worker                            |
| `frame.mjs`            | Spike copy of `server/report-frame.js` with `mode: 'iframe' \| 'remote-dom-worker'` and `worker-src blob:` in its CSP |
| `host/` (Vite page)    | The "app": mounts iframe #1, runs the Remote DOM receiver and renderer with Atlaskit adapters                         |
| `vite.host.config.ts`  | `vite preview` serves the built host page and `frame.mjs` as `/report-frame` with the real headers                    |
| `check.mjs`            | Starts the exfil listeners and the preview server, runs every check below in Chrome, prints the measurements          |

Step-by-step build: [plan.md](./plan.md).

### Report (runs in the worker)

React + `@remote-dom/core/polyfill` + `@remote-dom/react/polyfill`, rendering into a `remote-root`:

- A kit of two remote elements: `ui-button` (`appearance`, `click` event) and `ui-lozenge` (`appearance`).
- Fake issues (about 10, some `blocked`), a `Button` toggling "Only blocked" / "Show all", and one `Lozenge`
  per shown issue.
- Hostile output: one `div` whose `style` sets `position: fixed` and a `backgroundImage: url(…)` pointing at a
  local listener, and an `<img>` pointing at the same listener. Any request it gets from the host page is a leak.
- Remote DOM's polyfill has no `element.style`, so React's inline styles are dropped without a shim; the spike
  adds one that writes them to the `style` attribute (checked in Node, 6 Dec).

The bundle is inlined in the `mount` message. The report CSP blocks every load, so the worker can't import
anything.

### `/report-frame` (spike copy)

- `mount` takes a mode. `{ type: 'mount', mode: 'iframe', srcdoc }` behaves exactly as today.
  `{ type: 'mount', mode: 'remote-dom-worker', code }` starts `code` as a `blob:` worker.
- The WebRTC probe and the app's comparison run before either mode starts, as today.
- CSP gains `worker-src blob:`.

### Transport: try both

- **A. Relay.** The app posts Remote DOM messages to iframe #1; iframe #1 forwards them to the worker and
  forwards the worker's messages to `parent`. Nothing else crosses.
- **B. Port from the app.** The app creates a `MessageChannel` and posts one port with `mount`; iframe #1
  transfers it to the worker. After that the app and the worker talk directly. iframe #1 still never passes on a
  port it didn't get from `parent`.

Remote DOM passes functions (event handlers) as ids through its thread layer (`@quilted/threads`). The spike
records whether each transport carries those calls without custom serialization.

### Host (the app page)

- `RemoteReceiver` + `RemoteRootRenderer` from `@remote-dom/react/host`.
- Component map: `ui-button` → `@atlaskit/button/new`, `ui-lozenge` → `@atlaskit/lozenge`, `div` → a `div`
  whose `style` is parsed and checked: any value with `url(`, `image-set(`, `image(`, `src(` or `expression(`
  is dropped, and so is `position: fixed`. Anything not in the map is dropped.
- Each drop logs a `console.warn` naming the element, attribute or style.
- The report container has `contain: paint; overflow: clip; isolation: isolate`.

### Checks (`check.mjs`)

Each check runs for transport A and transport B.

1. **Renders as Atlaskit.** The host page has one Atlaskit lozenge per fake issue, outside any iframe.
2. **Events round-trip.** Clicking the Atlaskit button leaves only `blocked` lozenges and changes the label;
   clicking again restores the list.
3. **Styles sanitized.** The bad `div` has no `background-image` or `position: fixed` in its computed style,
   the `<img>` isn't rendered, the listener got no request, and the host logged a warning for each drop. A
   `var()` bypass of the filter is dropped too, and a `position: fixed` element planted in the report container
   stays inside its box (`contain: paint`, the main defense; the filter is the backup).
4. **No network from the worker.** Run inside the worker: `fetch` to a local listener is blocked, a
   `WebSocket` to a local TCP listener never connects, `RTCPeerConnection` is undefined. The listeners count
   zero hits. Also run with `Connection-Allowlist` but no CSP, so only the header can block. A control run that
   serves `/report-frame` without `Connection-Allowlist` and without the CSP must see the hits.
5. **iframe mode still works.** `mode: 'iframe'` with `spec/045-vibe-coded-reports/examples/report.html`
   renders inside iframe #2 as today.

### Measurements

- Worker bundle size (raw and gzipped).
- Click-to-render latency: median of 20 clicks, from the host `click` to the re-rendered lozenges.
- Lines of code per adapter (remote element + host mapping), for `Button`, `Lozenge`, `div`.
- Which transports work, and anything that needed custom code.

### Output

A **Findings** section appended to this file once the spike runs: answers to the four questions, the
measurements, and a go/no-go recommendation.

## Not in the spike

- Real Jira data, the app's report types, feature flags, the file declaration, the alias for `custom`.
- The COOP header and the app's COOP check.
- Charts, images, more kit components, the sanitizer attack suite (`playwright/sandbox/`).
- Forge / Connect.

## Production follow-ups (after a "go")

1. Report types `custom-iframe` and `custom-remote-dom-worker` in `src/configuration/reports.ts`, each with
   a feature flag; `custom` read as `custom-iframe`.
2. A disabled report type refuses to render, including through `?report=<id>` (today the flag only adds the
   type to the dropdown).
3. Restrict who can turn the report-type flags on (ideally admins only), so a report author can't enable
   `custom-iframe` for the site.
4. Parse the file declaration and refuse a mismatch with the report type.
5. `custom-iframe`: ship COOP and the app's COOP check; refuse it in the Jira plugin.
6. `custom-remote-dom-worker`: `mode` in the real `server/report-frame.js` and `src/report-sdk/host/mount.ts`;
   the kit as a package; the sanitizer attack suite in `playwright/sandbox/`.
7. Update the `building-custom-reports` skill for both types.
