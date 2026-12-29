# spec/045 — Remote DOM worker reports: spike design

> What worker reports can do **now** is in [docs/custom-reports-worker.md](../../../docs/custom-reports-worker.md);
> this page is the spike's design and history. The spike ran only in Chrome 158+, but worker reports are meant to run
> in **every modern browser** (the inherited CSP blocks the worker's network; workers have no WebRTC). Only iframe
> reports require Chrome.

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

## Findings (7 Dec 2026, Chrome 158.0.8127.108)

**Recommendation:** go, gated on the sanitizer attack suite. All 37 checks pass in Chrome 158. Question 1 holds for
both transports. Question 2 held in every variant run: the port transport ran only `protected`; `allowlist-only` and
the control ran on relay, and the control shows the network check can fail. Question 3 holds per mount; the two modes
were never run at the same time. The cost is small: 67 kB gzipped, about 2–3 ms per click, roughly 28–30 lines per
adapter. Review found bypasses of the style filter twice, and the checks didn't cover several attacks (see "Not
shown"), so the sanitizer attack suite must pass before production.

1. **Bridge.** Relay: works. The host needed a 13-line `ThreadMessageTarget` that wraps Remote DOM's messages as
   `{ type: 'rd', data }`; the frame page forwards them both ways. Each message makes two hops. Port: works. The host's
   `MessageChannel` port passes through the sandboxed, opaque-origin frame page into its `blob:` worker. It needed one
   extra line: the host must call `port1.start()`, because `ThreadMessagePort` never does. Both carry Remote DOM's
   function calls (the button's `click`) with no custom serialization. Preferred transport: **port**. After setup the
   frame page never sees the report's traffic, and each message makes one hop. Its speed edge (2.0 ms vs 2.7 ms) is
   within noise.
2. **No network without the second iframe.** The worker tried `fetch`, a `WebSocket` and `RTCPeerConnection` against
   local listeners. `protected`: `fetch` blocked (TypeError), 0 HTTP requests and 0 TCP connections, for relay and
   port. `allowlist-only`: the same, 0 and 0. `unprotected` (control): `fetch` sent, 1 HTTP request, 1 TCP connection.
   Only `Connection-Allowlist` differs between `allowlist-only` and `unprotected`, so the frame page's header alone
   blocks `fetch` and `WebSocket` from a `blob:` worker it starts. No second iframe is needed for those. Not probed:
   `WebTransport`, `EventSource`, `importScripts`, nested workers, and `fetch` with `keepalive`. WebRTC:
   `RTCPeerConnection` is undefined in Chrome's dedicated workers in every variant, the control included. That result
   comes from the API being absent in workers, not from the header. The frame page's own WebRTC probe checks that the
   header is enforced; it doesn't block anything itself. If Chrome adds `RTCPeerConnection` to workers, re-check.
   WebSocket: the probe reports `error` in every variant, because the listener is plain TCP and the handshake never
   finishes. The TCP connection count is the signal.
3. **Both modes side by side.** iframe mode from the same frame page: works. `mode: 'iframe'` renders the example
   `report.html` in iframe #2 (`srcdoc`), as today, after the same WebRTC probe. The only header change for worker mode
   is `worker-src blob:` in the CSP, which iframe mode gets too; the frame script also gains the worker-start branch,
   the relay and the port hand-off. iframe-mode reports still can't start `blob:` workers: the meta CSP from
   `buildReportDocument` (`src/report-sdk/host/document.ts`) has no `worker-src`, so it falls back to
   `script-src 'unsafe-inline'`, which doesn't allow `blob:`. The mode is picked per mount; the spike didn't run both
   modes in one frame page at the same time.
4. **Cost.** Worker bundle 205.3 kB (66.9 kB gzipped); Vite reports 210.2 kB / 68.6 kB in 1000-byte units. It holds
   React, the Remote DOM polyfill, the kit and the report, and is inlined in the `mount` message. Click-to-render
   median, from the host click to the full re-render (all lozenges and the new label), over 20 clicks: relay 2.7 ms,
   port 2.0 ms. First DOM change: relay 2.0 ms, port 1.3 ms. Slowest click: relay 4.1 ms, port 7.5 ms. Load average
   during the run: 3.1–3.4 (1 min), 12–13 (5 min), about 26 (15 min). Lines: kit 27 (both remote elements, React
   wrappers and `defineKitElements`), Button 15, Lozenge 14, Div 16 + sanitizer 53. Each adapter also takes one line
   in the host's component map. An adapter is the remote element plus its host mapping, so Button and Lozenge come to
   roughly 28–30 lines each (about half the kit, plus the host adapter and its map line); `div` needs no kit code but
   uses the sanitizer. Shared plumbing, paid once: style shim 66, worker entry 76, host mount 82, frame page 114.
   Remote DOM's mutations are applied on the app's main thread, so a report that floods them can slow the app, a
   denial-of-service risk that iframe reports mostly avoid. Not measured.

**Surprises and workarounds:**

- Remote DOM's polyfill has no `element.style`, and plain elements are `Element`, not `HTMLElement`. A 66-line shim on
  `Element` writes React's inline styles to the `style` attribute.
- The host renderer throws on an element it has no renderer for. An allowlist map returns a renderer that drops the
  element and warns.
- Adapters call the report's callbacks with no arguments, because React's event object can't cross the thread.
- React 18 clears its root container on the first commit. Rendering into `#report` removed the hidden frame iframe,
  so the probe reply never came and the mount hung. React now renders into a child `div` of `#report`, so
  `contain: paint` still applies.
- `ThreadMessagePort` listens with `addEventListener` and never calls `port.start()`, so the worker's replies sat
  queued. The host starts `port1` itself; the worker already started its port.
- Review found three ways around the style filter: `position: var(--x, fixed)`, comments (`r/**/ed`), and names that
  are style-object members, not CSS properties (`css-text`, `set-property`, and `Object.prototype` names like
  `has-own-property`, which React calls). Fixes: `position` accepts only `static`, `relative`, `absolute` and
  `sticky`; any value with a comment is dropped; and member names are rejected. The member check is a denylist, so an
  allowlist of CSS property names would be stricter.
- `contain: paint` on `#report` works as the main defense: a `position: fixed; inset: 0` element planted in it took
  `#report`'s 1230×200 box, not the 1280×720 viewport. Caveats: the check measured the layout box of that one element
  only; it didn't show clipping of overflow (for example `position: absolute; width: 200vw`, or transforms). Atlaskit
  components that portal to `document.body` (Tooltip, Popup, Dropdown, Modal) escape `#report`, as the top layer does.
  `class` is passed through unfiltered (`host/adapters/Div.tsx`), so in the real app Tailwind classes like
  `fixed inset-0` would get around the filter's `position` rule; the spike's host page has no app CSS, so it couldn't
  show this.
- Remote DOM's updates reach the host in pieces: a 10 → 3 update can show 9 lozenges first. The planned latency code
  stopped at the first change and clicked again mid-update, which gave 0.5–0.6 ms and hung in one probe run.
  `check.mjs` now waits for the full re-render and lets each update settle before the next click.
- Type-only: the kit lacks an `HTMLElementTagNameMap` entry for `ui-button` and `ui-lozenge`, so
  `createRemoteComponent` and `onClick` don't type-check under strict `tsc`. The build strips types and the code runs.
  Fix it if the kit becomes a package.

**Not shown:** check 3's hostile output went through React and the polyfill only. A hostile worker can send raw Remote
DOM mutations instead. For example, a child with `slot="onClick"` overrides the event prop with rendered content
(slots are assigned after `eventProps`), and malformed nodes make `renderRemoteNode` throw, which takes down the host
root because there is no ErrorBoundary around it.

**Next:** sanitizer attack suite (remote-dom-rendering.md § Proving it, step 2), then a production design covering
the follow-ups above. The suite must drive a hostile worker that sends raw mutations, not just an iframe
`attack.html`, and cover:

- bad node types, `slot` names that override props, and non-string values;
- portal and top-layer escapes;
- `class` with the app's utility classes;
- worker network APIs beyond `fetch` and `WebSocket`;
- main-thread flooding;
- a window-handle check: a page holding a handle to the app's tab posts a port to `frames[0]` and gets nothing.

For production: an allowlist of CSS property names; drop `class` or limit it to report-owned classes; an
ErrorBoundary around the receiver; a source check on the frame's `error` messages; a probe timeout.
