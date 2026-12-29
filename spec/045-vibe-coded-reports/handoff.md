# spec/045 — Vibe-coded reports: handoff for implementation

Read this first. It summarises what the feasibility spikes proved, what was decided, and where to
start building the real feature. **Picking up the work? Start with [next-steps.md](./next-steps.md)**
(current state, known bugs, open questions, ordered next steps). Details and evidence: [spec.md](./spec.md) (plan, trust model, results
log, open decisions) and [findings/README.md](../../spikes/vibe-reports-forge/findings/README.md)
(measurements, attack lists, gotchas). Background idea: [original-idea.md](./original-idea.md).

> **`spikes/` is not on `main`.** The spike prototypes (and every `spikes/…` path in these docs) live
> on branch `045-vibe-reports-spikes`: `git show 045-vibe-reports-spikes:spikes/<path>`. Port what
> you need into `src/` with tests rather than bringing the folder back.

## 1. The feature in one paragraph

Someone builds a status report locally with an AI agent — typically from our npm template, importing
our SDK package — and the build produces one self-contained `report.html`. The agent attaches that file
to the report's work item in Jira, and our app runs it — in Forge and in the hosted web app — inside a
locked-down sandbox. The report's saved settings on the work item say what data to load (its Sources
plus any extra fields), so the host starts loading straight away. The report gets Jira data only through a read-only
bridge that queries Jira **as the viewer**, and runs our roll-up code itself, bundled from the SDK.
Nothing is stored outside Jira, and report code can never act as the user, write to Jira, or send data
off the page.

## 2. What is proven

| Area                                        | Result                                                                                                                                             | Evidence                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Nested sandbox in Forge Custom UI (S1)      | ✅ `<iframe sandbox="allow-scripts" srcdoc>` works; all escape attempts blocked (33/33 deployed, 35/35 in the later local replay); origin `"null"` | Deployed spike app on `bitovi-training` + local replay of the real Forge CSP |
| Read-only bridge (S2)                       | ✅ allowlist, schema validation, source checks; malformed JQL handled. 1,000 issues ≈ 4 s, all Jira paging; `postMessage` < 4 ms                   | Deployed spike app                                                           |
| Bundle in a Jira attachment + hash pin (S4) | ✅ `requestJira` reads attachment content; 100 MB fetched + hashed + rendered in 13 s; site limit 1 GiB                                            | Deployed spike app, `RT-5`                                                   |
| Agent publishing via Atlassian's MCP (S5a)  | ✅ in **Claude Code**; ✅ in **GitHub Copilot** (VS Code) since 6 Dec — earlier it masked the upload token (atlassian/atlassian-mcp-server#233)    | `findings/s5a-claude-code.md`                                                |
| npm + TypeScript authoring (S8)             | ✅ Vite + TS + React + Recharts → one 645 KB `report.html`, 0 CSP violations, roll-ups run inside the frame using a host-injected SDK              | `spikes/report-template/`                                                    |
| Web app sandbox origin (S9)                 | ✅ app → loader on a different site → `srcdoc` report; 35/35 blocked incl. reading the app's token; WebRTC bypass closed                           | `spikes/web-sandbox/` (local; Chromium, Firefox, WebKit)                     |
| Web without a loader (S9b)                  | ✅ `srcdoc` report directly in the token-holding app with only `frame-src 'none'` on the app page; 35/35 blocked; WebRTC bypass closed             | `spikes/web-sandbox/run-direct.mjs` (local; Chromium, Firefox, WebKit)       |
| `Connection-Allowlist` frame page (S10)     | ✅ Chrome 158: nothing leaves, incl. WebRTC from a nested `srcdoc` hidden in a closed shadow root (the prelude misses it); Firefox/WebKit refused  | `spikes/connection-allowlist/` (local) + `npm run test:sandbox`              |

**Not yet verified** — do not assume:

- S2 restricted-user check (a second user who can't browse a project gets fewer issues). Expected, untested.
- Shipping Safari and Firefox against the **deployed** app. Local replays (S1/S2/S4 under the Forge CSP, and
  S9) pass in Playwright's Firefox and WebKit as well as Chromium (28 Nov); those are patched builds.
- S6/S7: the sandbox and load-spec data loading inside **this repo's** Forge app (needs the manifest change, §6).
- Stable Chrome/Edge 152–157. Chrome for Testing 156 enforces the header but not on WebRTC, and crashes the
  tab when WebRTC runs in a `srcdoc` frame under it, so reports require Chromium 158+ (`MIN_CHROMIUM_VERSION`).
- The auth server's `/report-frame` keeping its `Connection-Allowlist` header through the production ELB.
- Roll-up time inside the frame for 1,000–5,000 issues.
- A report that **bundles** the SDK (the main path, §3.4) running in the sandbox end to end. S8 used the
  host-injected runtime; the code is the same, but the bundled path hasn't been run in a frame.

## 3. Decisions made

1. **The sandbox is the security control; approval is optional.** Who may publish = Jira permissions
   on the Reports project. Optional, Forge-only **admin approval** records an approved hash in Forge
   KVS (which users can't edit). **The newest `report.html` runs; no pin, no publish click** (decided
   5 Dec, §9.1). See spec "Trust model".
2. **Host does I/O, report does compute.** The host (trusted) loads data through the existing
   `getRawIssues` loader with the report's saved Sources settings and sends **raw issues** (plain JSON)
   plus context. The report runs `normalizeIssue` → `deriveIssue` → `rollupAndRollback` itself (or not).
3. **The work item says what to load; the file says how to run it** (29 Nov). Anything the host
   needs _before_ the bundle downloads lives in the report's **saved settings** — the one JSON code
   block our app already keeps in the work item's description: the Sources (`queryParams`: `jql`,
   children, blockers) plus a new `customReport.fields` list of extra fields (§5). No second block, no
   issue property: it is one more field on `Report`, so app saves keep it like `queryParams`, and anyone
   can see it in Jira. The agent sets it at upload by editing that JSON. Anything needed only to build
   the page around the downloaded file stays in the file (the _file declaration_: bridge version, SDK
   mode).
4. **Reports bundle the SDK; the host-injected runtime is the exception** (29 Nov). _Outdated for worker
   reports: the app injects `reportSdk` and sends `data.rolledUp`. See [npm-package.md](./npm-package.md)._ The main way to
   make a report is a local npm build that imports our SDK package (bridge client, roll-up pipeline,
   types) and bundles it. The host injects its runtime only when a file declares `"sdk": "host"` —
   kept for hand-written reports with no build step.
5. **The bridge protocol is the versioned contract, not the SDK.** A report freezes the roll-up code
   it was built with: a report built today keeps today's roll-up logic until its author rebuilds and
   re-uploads it. What must stay backward compatible is the message format (`getData`, `getContext`,
   `getIssues`, the reply and `ReportContext` shapes). The file declares the bridge version it speaks;
   the host refuses versions it doesn't support. Additive changes (new optional fields, new request
   types) don't bump it.
6. **Web runs reports inside a report frame page sent with `Connection-Allowlist: ()`** (6 Dec,
   replaces option F's `frame-src 'none'` on the app page). The PR #561 review showed the prelude's
   nested-frame stripping can be beaten (closed shadow roots, patched `forEach`/`remove`), giving a
   child frame fresh WebRTC, which CSP and sandboxing ignore. `Connection-Allowlist` blocks every
   connection, WebRTC included, and `srcdoc` frames inherit it, but it only works as a response header,
   and the app is static files on S3. So the auth server serves `/report-frame`
   ([server/report-frame.js](../../server/report-frame.js)) with that header and the report CSP; the app
   frames it sandboxed and the report is a `srcdoc` frame inside it. Reports run **only where the header
   is enforced**: Chromium 158+ and a check that a nested frame there gathers no WebRTC candidates while
   the app page does (S10). Firefox and Safari get "Open this report in Chrome or Edge". The prelude
   stays as defence in depth. Never relax the header or add `allow-same-origin`.
7. **Part of the core app** (not a separate add-on Forge app). The core [manifest.yml](../../manifest.yml)
   gains `permissions.content.scripts: [unsafe-inline]` — a **major version** that every customer admin
   must accept; plan to ship it with the next planned major. It also allows inline scripts in the main
   app UI; acceptable because `src/` renders no raw HTML from Jira (checked 27 Nov: no
   `dangerouslySetInnerHTML`, `innerHTML =`, `insertAdjacentHTML` or `{{{`). Keep it that way.
8. **Custom reports require a work item per report** (the `space` reports backend). The bundle is an
   attachment on the report's work item, and `customReport` is part of that report's saved settings. Sites still on the
   legacy single-blob backend don't get custom reports until they move to a Reports space.

## 4. Architecture

```
FORGE
Jira page
 └ Forge Custom UI iframe          ← our host code
   (*.cdn.prod.atlassian-dev.net, Atlassian's CSP)
    └ <iframe sandbox="allow-scripts" srcdoc=…>
                                   ← report (opaque origin)

WEB
statusreports.bitovi.com           ← host code; holds Jira tokens
 └ <iframe sandbox="allow-scripts" src="<auth server>/report-frame">
   (Connection-Allowlist: (), report CSP; checks WebRTC is blocked, relays issues)
    └ <iframe sandbox="allow-scripts" srcdoc=…>
                                   ← report (opaque origin, inherits the header)
```

Host steps for one report view:

1. Read the saved report from its work item: `queryParams` (Sources) and `customReport.fields`.
2. In parallel: start the data loads (`getRawIssues` with the Sources settings, extra fields unioned
   with `CORE_FIELDS`), and find + fetch the bundle (`/rest/api/3/attachment/content/{id}`; the newest
   attachment named `report.html`, §9.1; cache by `attachmentId`).
3. If admin approval is on, SHA-256 the bytes (`crypto.subtle`) and refuse on mismatch with the approved
   hash. Read the file declaration; refuse an unsupported bridge version.
4. Build the document: `injectCsp()` (CSP `<meta>` + prelude) + SDK runtime **only if** the file says
   `"sdk": "host"` + report HTML. Mount as `srcdoc` (same code on Forge and web).
5. Answer bridge messages whose `event.source` is that report's window. Stop answering if the frame
   navigates (second `load`, Chromium only — see §8).

## 5. Contracts to implement

### `customReport` (in the report's saved settings)

A new optional field on `Report` ([fetcher.ts](../../src/jira/reports/fetcher.ts)), next to
`queryParams`, stored in the same JSON code block in the work item's description:

```json
{
  "id": "…",
  "name": "Q3 delivery",
  "queryParams": { "jql": "…", "loadChildren": "true" },
  "customReport": {
    "fields": ["Customer impact", "Team"]
  }
}
```

- **What gets loaded:** the report's Sources (`queryParams`: `jql`, `loadChildren` + `childJQL`,
  `loadBlockers` + `blockerJQL`), with `customReport.fields` unioned with `CORE_FIELDS` and the fields
  the team configuration already uses. One data set per report for now; the bridge calls it `"work"`.
- **Who writes it:** our Vite plugin knows which fields the report reads and prints the
  `customReport` value at build time; the agent puts it into the saved settings when it uploads
  (fetch the description, change `customReport`, write it back). Our settings UI can show it.
- **App saves keep it:** it is part of `Report`, so it round-trips like `queryParams`. A save from a
  copy loaded _before_ the agent's edit would write the old value back; the save path should re-read
  the report (or merge `customReport` from the latest copy) before writing. That stale-copy problem
  already exists for any two people editing one report.
- **Later, if needed:** several named data sets would add `customReport.data`; `fields` stays the
  single-set shorthand.

### File declaration (inside `report.html`)

```html
<script type="application/json" id="report-manifest">
  { "bridge": "1", "sdk": "bundled" }
</script>
```

Written by the Vite plugin. `sdk` defaults to `"bundled"`; `"host"` asks the host to inject its runtime.
**A file with no declaration speaks bridge `"1"`** — the `{ type: 'issues', bridge: '1', issues }` push
the first slice shipped — and must keep working once declarations exist. Every host message carries
`bridge` (`BRIDGE_VERSION` in [types.ts](../../src/report-sdk/types.ts)).
The plugin may also copy the field list here, so the host can warn when the saved
`customReport.fields` is missing fields the report reads.

### Bridge (report ⇄ host), all via `postMessage`

| Request `{ id, type, … }`            | Reply data                                                                  | Notes                                                                                                                                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getData { name }`                   | `{ issues: RawIssue[] }`                                                    | `name` must be `"work"` (one data set per report for now)                                                                                                                                                                           |
| `getContext {}`                      | `ReportContext`: `{ rollupLevels, teamData?, baseUrl, compareTo, roundTo }` | Plain JSON. **Not** the app's `normalizeConfiguration`: it is getter functions, which `postMessage` can't clone. The SDK rebuilds it in the frame (`normalizeConfigFromContext`). Type in [types.ts](../../src/report-sdk/types.ts) |
| `getIssues { jql, fields?, limit? }` | `{ issues }`                                                                | Follow-up loads (drill-down). Bounded JQL required in Forge                                                                                                                                                                         |

Replies are `{ id, ok: true, data }` or `{ id, ok: false, error: { message, status? } }`. Reject unknown
`type`, extra properties, wrong types, oversized values — **with an error reply and no Jira call**.
Reference implementation: `validateRequest` / `getIssues` in
[sandbox.js](../../spikes/vibe-reports-forge/static/src/sandbox.js).

### Which attachment runs (decided 5 Dec)

No pin. The host runs the newest attachment on the report's work item named exactly `report.html`
(by Jira's `created`; ties broken by highest `id`). Other names (e.g. `report.draft.html`) never run.
Show "Uploaded by X on date" from the attachment's `author` and `created`.

## 6. Where it plugs into this repo

| Need                                                          | Existing code                                                                                                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data loading (children, blockers, progress, shared cache)     | `getRawIssues` in [jira-data-requests.js](../../src/stateful-data/jira-data-requests.js); key in [raw-issues-cache-key.ts](../../src/stateful-data/raw-issues-cache-key.ts) |
| Pipeline for the SDK                                          | [rollup-and-rollback.ts](../../src/jira/rolledup-and-rolledback/rollup-and-rollback.ts), `normalizeIssue`, `deriveIssue`                                                    |
| SDK source (frame side of the bridge)                         | [src/report-sdk/](../../src/report-sdk/) — becomes the npm package's source (step 3)                                                                                        |
| Saved reports / one work item per report                      | [backend/space.ts](../../src/jira/reports/backend/space.ts), interface in [backend/types.ts](../../src/jira/reports/backend/types.ts)                                       |
| New report type + feature flag                                | [configuration/reports.ts](../../src/configuration/reports.ts), [features.ts](../../src/configuration/features.ts)                                                          |
| Sources UI to reuse for report settings                       | [SettingsSidebar/components/IssueSource](../../src/react/SettingsSidebar/components/IssueSource/)                                                                           |
| Forge KVS (optional admin approval)                           | [src/forge-resolver/](../../src/forge-resolver/)                                                                                                                            |
| Forge permissions                                             | [manifest.yml](../../manifest.yml) — needs `permissions.content.scripts: [unsafe-inline]` (§8)                                                                              |
| Token storage on web (why reports never get the app's origin) | [jira-oidc-helpers/storage.ts](../../src/jira-oidc-helpers/storage.ts)                                                                                                      |

Repo rules apply: new UI is React (no new CanJS components); services follow
`src/react/services/{domain}/` with injected providers; tests colocated; Prettier.

## 7. Spike code: what to reuse

All under `spikes/` (not built, tested or typechecked by the repo; throwaway).

| Path                                                                                                                                    | Reuse?                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vibe-reports-forge/static/src/sandbox.js` — `REPORT_CSP`, `REPORT_PRELUDE`, `injectCsp`, `validateRequest`, `getIssues`, `mountReport` | **Port** (to TypeScript, with tests). Security-critical; keep the comments.                                                                                                       |
| `vibe-reports-forge/reports/attack*.html`, `bridge-tests.html`                                                                          | **Port as tests.** The attack suite is the regression test for the sandbox; run it under Playwright for Forge and web.                                                            |
| `vibe-reports-forge/local/run-sandbox-tests.mjs` + `findings/forge-csp-header.txt`                                                      | Pattern for a local Playwright test that replays the real Forge CSP.                                                                                                              |
| `vibe-reports-forge/src/index.js` (resolver approve/getApproved)                                                                        | Reference for optional admin approval.                                                                                                                                            |
| `report-template/` (incl. `sdk/*`)                                                                                                      | **Starting point for the npm package and template** (the main authoring path): dev mock, Vite single-file build, Vite plugin. Its runtime and types are now in `src/report-sdk/`. |
| `web-sandbox/sandbox-domain/loader.*`, `run.mjs` (`LOADER_CSP`)                                                                         | Not needed (option F). Reference only if a separate origin is wanted later.                                                                                                       |
| `web-sandbox/run-direct.mjs`, `app/app-direct.js` (`APP_CSP`)                                                                           | **Port as the web test** (includes a no-CSP control run).                                                                                                                         |
| `vibe-reports-forge/static/src/host.js`, `mock-jira.js`                                                                                 | Spike UI only; don't port.                                                                                                                                                        |

## 8. Gotchas found (each cost time)

- ~~`feature-flag.js` reads `localStorage` at import; work-status reads `routeData.roundTo`~~ — fixed in
  step 1: flags read lazily and treat throwing storage as unset; `calculateReportStatuses(issues, when,
roundTo)` takes rounding as a parameter. `src/report-sdk/host-bundle.test.ts` builds the runtime and
  runs it in a bare `vm` context, so a new storage/DOM/routing dependency in the pipeline fails CI.
- **Normalize config can't cross `postMessage`** (it's functions). Send team settings + `baseUrl`; the
  runtime rebuilds the config with `createNormalizeConfiguration` + `withServerDefaults` (the latter
  moved to `src/jira/normalized/with-server-defaults.ts` for this).
- **`blob:` frames don't load in Forge** (no `blob:` in `frame-src`): use `srcdoc` only.
- **Inline report scripts need `content.scripts: unsafe-inline`** in Forge (srcdoc inherits the host
  CSP). Decided: add it to the core app (§3.7). It was inferred, not tested without it — a quick check
  (spike app deployed without the line) is cheap if anyone doubts it.
- **WebRTC ignores CSP and sandboxing.** The prelude removes `RTC*` APIs and strips nested frames, but a
  report can get fresh globals by navigating itself to a `blob:` document (closed by a `frame-src`
  without `blob:`) or by a nested frame the stripping misses (a closed shadow root, or patching
  `forEach`/`remove`). Only `Connection-Allowlist` closes the second (S10); on web, never mount a report
  outside the report frame page. Forge still relies on the prelude (step 7).
- **Identify bridge callers by `event.source === iframe.contentWindow`**, never by origin (every
  sandboxed frame is `"null"`). Close the bridge when the frame navigates — but a blocked self-navigation
  fires a second `load` only in Chromium; Firefox/WebKit keep the original document.
- **WebKit no-ops `document.cookie`** in an opaque-origin frame instead of throwing. Tests must check the
  value, not whether it threw.
- **Don't splice report/runtime text with `String.replace(re, string)`** — `$'`, `` $` ``, `$&` in
  minified code are replacement patterns. Use a replacer function.
- **Forge rejects unbounded JQL** (`order by created`); require a restriction.
- **Playwright `waitForFunction` uses `eval`** and fails under our CSP; poll with `page.evaluate`.
- **esbuild (so Vite builds) won't start under Vitest's jsdom** (`TextEncoder` invariant), and
  `vitest.setup.ts` assumes `window`, so `@vitest-environment node` doesn't work either. Run builds in a
  child process, as `src/report-sdk/host-bundle.test.ts` does.
- **Atlassian MCP upload** is two-phase: `uploadAttachmentToJiraIssue` (via `executeWrite`) returns a `curl` for
  `api.media.atlassian.com`; run it, then call again with the returned `fileId`. Worked in Copilot (VS Code) on
  6 Dec, after failing earlier with a masked token. Claude Code works; Claude Desktop can't (no shell).
- **Mock data** from `src/examples/bitovi-training.json` must be date-shifted like
  `bitoviTrainingData` does, or everything looks complete.

## 9. Open decisions (need a human)

1. ~~**Which attachment runs, and is there a publish click?**~~ **Decided 5 Dec: newest, no pin.** Run
   the newest `report.html` on the work item (§5); every upload is live at once; publishing is gated by
   Create Attachments; other filenames give drafts. Considered and dropped: the agent writing a pin at
   upload, and an app "Publish this version" button. Optional admin approval (Forge KVS hash) still fits
   on top.
2. ~~**Web sandbox host**~~ **Decided 5 Dec: option F**, no loader (§3.6). Options A–E (a loader on a
   separate host) are recorded in spec "Open decisions → Web sandbox host".
3. **When to ship the major version** carrying `scripts: unsafe-inline` (bundle with the next planned
   major?).
4. **Where the npm package lives** (now in [npm-package.md](./npm-package.md)): a workspace package in this repo (shares `src/` directly) or its own
   repo (cleaner publishing, copies or depends on app code).
5. **What-if capacity override**: `ReportContext.teamData` is the saved team settings, so a custom
   report never sees an unsaved Auto-Scheduler what-if. Probably right for a published report; confirm.
6. Multiple data sources per report (start with one); `expand: ['changelog']` opt-in; whether to cache
   data (stale-while-refresh) and bundles (IndexedDB by `attachmentId`).
7. Admin approval policy (who approves) — product decision, only if the optional mode ships.

## 10. Suggested build order

**First slice — web, the simplest report that runs (5 Dec).** Built ahead of steps 2–7 so something
works end to end; the steps below build on it. A normal saved report in a Reports space (the usual
`{ id, name, queryParams }` block, e.g. `queryParams: "jql=issue%3DIMP-99&primaryReportType=custom"`)
with a `report.html` attached to its work item. Example file:
[examples/report.html](./examples/report.html).

- **Report type** `custom`, flag `customReport` (off by default). Shell only — not embeddable in a
  Report of Reports yet. Renders whenever the Sources load, even with zero "Report on" primaries
  (`ReportArea`'s `ignoresPrimaryIssues`).
- **Data:** the raw issues the shell already loads (`routeData.rawIssuesRequestData`; fields keyed by
  display name, e.g. `fields.Summary`). No `customReport.fields`, no file declaration, no SDK yet.
- **Protocol, one way:** the host posts `{ type: 'issues', bridge: '1', issues }` after the frame loads and again
  when the Sources change. It never listens to the report, so there is no request surface yet; the
  `getData`/`getContext`/`getIssues` bridge (§5) replaces this in step 2.
- **File:** `ReportsBackend.workItemKey` (space only) → `fetchJiraIssueAttachments` → newest
  `report.html` (§5) → `fetchAttachmentContent` (`/attachment/content/{id}?redirect=false`, as text; the
  request helpers gained `responseType: 'text'`).
- **Sandbox:** [src/report-sdk/host/](../../src/report-sdk/host/) — `buildReportDocument` (CSP + prelude,
  ported from the spike), `mountReport` (`srcdoc`, `allow-scripts`, stops sending on a second `load`),
  and `pickReportAttachment`. **Replaced 6 Dec:** `ensurePageBlocksFrames` (runtime `frame-src 'none'` on
  the app page) is gone; `mountReport` now frames the auth server's `/report-frame` page and sends the
  report only after the isolation check (decision 6).
- **Verified locally** (Vite-served host modules, Playwright 1.51 Chromium/Firefox/WebKit): runtime CSP
  enforced; issues delivered; parent DOM, storage and cookies blocked; RTC removed; nested frames
  stripped; `fetch`/images blocked; `blob:` and `https:` self-navigation blocked. Chromium and WebKit
  replace or reload the frame on a blocked navigation, which closes the channel — the report stops, with
  an error shown.
- **Verified end to end on bitovi-training (6 Dec):** an agent (Copilot + Atlassian MCP) created the saved report
  STARAPTEST-56 (`queryParams: "jql=issue+%3D+IMP-99&primaryReportType=custom"`) and attached `report.html`; opening
  it in the local web app downloaded the attachment through the OAuth gateway (`?redirect=false`) and the frame
  rendered "IMP-99: Promotion". A Markdown ` ```json ` fence in the MCP's `createJiraIssue` description becomes
  the ADF code block the space backend reads.
- **No controls bar** for `custom` (`ReportControls` returns nothing): the report draws its own page and
  is opened as a saved report, not configured in the app.
- **Agent workflow:** the `building-custom-reports` skill (`.claude/skills/`) — find the Reports space,
  create the saved report, write and upload `report.html`, verify inside the frame — with
  `scripts/custom-reports/launch-chrome.sh` (Chrome on CDP port 9333, log in once) and
  `scripts/custom-reports/inspect-report.mjs` (opens `?report=<id>`, evaluates inside the opaque frame
  over CDP: the report is a child frame of this page's `/report-frame` target, not a target of its own;
  `iframe.contentDocument` is null and Playwright's `connectOverCDP` doesn't see the frame).
- **Known bug:** opening a saved custom report adds `selectedIssueType=Initiative` to the URL, which isn't
  in the saved `queryParams`, so leaving shows "This report has unsaved changes". Params a report type
  ignores shouldn't count as changes (or shouldn't be added for `custom`).

1. ✅ **Make the pipeline sandbox-safe** and write the SDK source (29 Nov). Code in
   [src/report-sdk/](../../src/report-sdk/): `types.ts` (public types, `ReportContext`, bridge
   messages), `bridge-client.ts`, `runtime.ts` (`createReportRuntime`: `getData`, `getContext`,
   `getIssues`, the pipeline functions, `calculateReportStatuses`, `loadRolledUp`). These become the npm
   package's source. Also `host-entry.ts` + `npm run build:report-sdk` →
   `dist-report-sdk/report-sdk-runtime.v1.js` (108 KB) for the rare `"sdk": "host"` path; not wired
   into the web/Forge builds.
2. **Sandbox core (host side)** in `src/report-sdk/host/` (document builder, mount and newest-file
   selection exist from the first slice): request validation (`getData` names, bounded JQL),
   file-declaration parsing, the bridge host with injected data loading. Unit tests, plus a Playwright test running the attack suite under the
   replayed Forge CSP in Chromium, Firefox and WebKit.
3. **SDK npm package + template** (after §9.4; _outdated, see [npm-package.md](./npm-package.md)_): package `src/report-sdk/` (bridge client, pipeline,
   types); mock dev host with date-shifted sample data; Vite plugin that writes the file declaration
   and prints the `customReport` value; template from `spikes/report-template/`. This is the main way reports get
   made, so it comes before the app side.
4. **Custom report type** behind a feature flag (`configuration/reports.ts`): a React component that
   reads `queryParams` + `customReport` from the saved report, finds and fetches the bundle, loads data via
   `getRawIssues`, mounts the sandbox and answers the bridge. Forge mount first. Test it with a bundle
   built from step 3's template.
5. **Publishing**: newest-`report.html` selection (§5); the agent's edit of `customReport` at upload
   (check the MCP's Markdown→ADF round trip leaves our JSON block intact); the save path re-reading
   before writing (§5); a Claude skill for build + upload via Atlassian's MCP; "Uploaded/Published by X on date".
   Space backend only; hide or explain for legacy sites.
6. **Forge verification on prodcheck** (S6/S7 pass criteria): add `scripts: unsafe-inline` to the core
   manifest and `forge deploy -e prodcheck`; record that it reports a major version.
7. ✅ **Web mount** (6 Dec) — the report frame page with `Connection-Allowlist` (decision 6), covered by
   `npm run test:sandbox`. Still to do: check `/report-frame` on staging (headers through the ELB).
8. Later: optional admin approval (KVS), bundle/data caching, progress streaming to the report.

## 11. Test environment and artifacts

- Spike Forge app `vibe-reports-spike-045` (`ari:cloud:ecosystem::app/aa079544-7567-46dc-94ac-1f35e7b3f280`),
  `development` environment, installed on `bitovi-training.atlassian.net`; Forge variable
  `APPROVER_ACCOUNT_IDS`. Forge CLI needs Node ≥ 22.23.4 (`nvm use 22.23.4`).
- Jira `RT-5` "Vibe report spike 045 (throwaway)" in project RT: report attachments 10269–10275
  (10272 is the MCP-published one).
- Branch `045-vibe-reports-spikes`. Clean up the spike app and `RT-5` when done.
