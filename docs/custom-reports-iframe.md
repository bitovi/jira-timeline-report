# Custom reports: iframe mode

**Source of truth** for what an iframe custom report can and can't do. The other mode, where report code
runs in a worker and draws in a sandboxed frame, is in [custom-reports-worker.md](./custom-reports-worker.md).

> Changing any behavior below? Update this page in the same change. Agents: use the
> `keeping-custom-report-docs-current` skill.

Status key: ✅ works today · 🔜 decided, not built · ❓ not decided

**Shelved (decided 13 Dec 2026; ✅ enforced 14 Dec 2026):** iframe reports don't run. They need
`Cross-Origin-Opener-Policy` on the app's top-level page, which can't be set in Forge (Jira serves that page), and
Chrome or Edge 158+. The app refuses a file with no worker declaration ("Iframe reports aren't supported"; see
[the file declaration](./custom-reports-worker.md#the-file-declaration)). The code (`mountReport`,
`SandboxedReport`, `server/report-frame.js`) and its sandbox tests are kept, unreachable from the app; this page stays
as the record of what iframe mode does, for when it comes back.

## What it is

A custom report is a saved report whose report type is `custom` (`primaryReportType=custom`), plus a file named
`report.html` attached to the saved report's work item. In iframe mode the whole file runs as a web page inside a
locked-down frame, and **draws inside that frame**. Nothing it draws reaches the app page.

```
App page (has the user's Jira tokens)
└─ iframe: /report-frame        served by our auth server with Connection-Allowlist: () and the report CSP
   └─ iframe: srcdoc report     sandbox="allow-scripts", opaque origin, report CSP + prelude
        your report.html runs here
```

While shelved, no file runs in this mode: a file with no [file declaration](./custom-reports-worker.md#the-file-declaration),
or one that declares `"render": "iframe"`, is refused.

## Making one

| Step                                                                                                                                                              | Status |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Saved reports must be stored in a Reports space (Settings → Storage). Otherwise: "Custom reports need a Reports space".                                           | ✅     |
| Attach a file named exactly `report.html` to the saved report's work item. Other names (`report.draft.html`) never run.                                           | ✅     |
| The **newest** `report.html` runs (by upload time, ties by highest attachment id). To update a report, upload a new file.                                         | ✅     |
| Opening `?report=<id>` runs it. The `customReport` feature flag only adds "Custom" to the Report type dropdown.                                                   | ✅     |
| Agents can do all of this through the Atlassian MCP: see the `building-custom-reports` skill. Starting point: `spec/045-vibe-coded-reports/examples/report.html`. | ✅     |

## What the report receives

The app posts one message type into the frame, after the frame loads and again **every time the Sources change**:

```js
addEventListener('message', (event) => {
  if (event.source !== parent || event.data?.type !== 'issues') return;
  render(event.data.issues); // can arrive more than once: re-render each time
});
```

| Message field | Value                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`        | `'issues'`                                                                                                                                                                           |
| `bridge`      | `'1'`                                                                                                                                                                                |
| `issues`      | Raw Jira issues from the report's Sources. Fields are keyed by **display name**: `issue.fields.Summary`, `issue.fields.Status`, `issue.fields['Issue Type']`, `issue.fields.Parent`. |

The report can't send anything back to the app. Requesting data (a two-way bridge) is 🔜 planned
(spec/045 next-steps §5.3).

## What a report can do

| Capability                                                                               | Status |
| ---------------------------------------------------------------------------------------- | ------ |
| Any HTML, CSS and JavaScript, as long as it is inline in the file                        | ✅     |
| `<canvas>`, `<svg>`, DOM-based charting libraries (bundled inline)                       | ✅     |
| Images and fonts as `data:` or `blob:` URLs                                              | ✅     |
| Its own state, timers, layout reads (`getBoundingClientRect`)                            | ✅     |
| Draw in a frame 75% of the window's height, full width, white background; scrolls inside | ✅     |

## What is blocked

| Blocked                                                                                                                                 | How                                                                                                | Status |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------ |
| All network: `fetch`, XHR, `WebSocket`, `EventSource`, `sendBeacon`, `<script src>`, `import()`, external images, fonts and CSS `url()` | `Connection-Allowlist: ()` on the frame page, plus the report CSP                                  | ✅     |
| **Jira images**, such as issue-type icons and avatars (they are external URLs)                                                          | Same                                                                                               | ✅     |
| WebRTC (it ignores CSP and the iframe sandbox)                                                                                          | `Connection-Allowlist`, plus the prelude removes the APIs                                          | ✅     |
| Reading the app page, its storage, cookies or tokens                                                                                    | `sandbox` without `allow-same-origin` (opaque origin)                                              | ✅     |
| Storage of its own (`localStorage`, cookies, Cache Storage)                                                                             | Opaque origin                                                                                      | ✅     |
| `eval()` and `new Function`                                                                                                             | CSP has no `unsafe-eval`                                                                           | ✅     |
| Starting workers                                                                                                                        | Report CSP has no `worker-src`                                                                     | ✅     |
| Nested frames (`iframe`, `object`, `embed`, …)                                                                                          | The prelude removes them as they are added                                                         | ✅     |
| `alert`, `confirm`, popups, `window.open`, form submission, downloads                                                                   | Missing `allow-*` sandbox flags; `form-action 'none'`                                              | ✅     |
| **Links**: `target="_blank"` does nothing; a link that navigates the frame stops the report                                             | No `allow-popups`; the frame page stops a report whose frame navigates ("tried to leave its page") | ✅     |
| Changing the app's URL or navigating the tab                                                                                            | No `allow-top-navigation`                                                                          | ✅     |

## Where it runs

The Chrome requirement below is **iframe mode only**. Worker mode is meant to run in every modern browser (see
[custom-reports-worker.md § Where it runs](./custom-reports-worker.md#where-it-runs)).

| Where                                                                                                       | Status                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome or Edge 158+, web app                                                                                | ✅                                                                                                                                          |
| Firefox, Safari, older Chromium                                                                             | ✅ Refused with "Open this report in Chrome or Edge, version 158 or later" (they can't enforce `Connection-Allowlist`)                      |
| Jira app (Forge)                                                                                            | ✅ Refused like everywhere else ("Iframe reports aren't supported"): Forge can't set the COOP header they need. Worker reports run in Forge |
| Before every run, the frame page checks that WebRTC is really cut off, and refuses to run the report if not | ✅                                                                                                                                          |

## Known gap

❓ **Open-tab attack.** A page that opened the app with `window.open` keeps a handle to its tab, can reach the report's
window through `frames[0].frames[0]`, and can hand it a message channel. The report could then send the viewer's
issues back with no network use. The fix is a `Cross-Origin-Opener-Policy: same-origin` header on the app, plus an app
check that refuses iframe reports without it; neither is built (spec/045 `cdn-response-headers.md`). Worker mode
doesn't have this gap.

## Enforced by / tested by

| Rule                                   | Enforced in                                                                                                                                          | Tested in                                                                                                                                                                |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Report CSP and prelude                 | [document.ts](../src/report-sdk/host/document.ts)                                                                                                    | [document.test.ts](../src/report-sdk/host/document.test.ts), [attack.html](../playwright/sandbox/reports/attack.html)                                                    |
| Frame page headers, stop on navigation | [report-frame.js](../server/report-frame.js)                                                                                                         | [report-frame.test.js](../server/report-frame.test.js), [sandbox.spec.ts](../playwright/sandbox/sandbox.spec.ts)                                                         |
| Browser check, WebRTC check, mount     | [mount.ts](../src/report-sdk/host/mount.ts)                                                                                                          | [mount.test.ts](../src/report-sdk/host/mount.test.ts), [sandbox.spec.ts](../playwright/sandbox/sandbox.spec.ts)                                                          |
| Which attachment runs                  | [attachments.ts](../src/report-sdk/host/attachments.ts)                                                                                              | [attachments.test.ts](../src/report-sdk/host/attachments.test.ts)                                                                                                        |
| Messages, errors                       | [CustomReport.tsx](../src/react/reports/CustomReport/CustomReport.tsx), [SandboxedReport.tsx](../src/react/reports/CustomReport/SandboxedReport.tsx) | [CustomReport.test.tsx](../src/react/reports/CustomReport/CustomReport.test.tsx), [SandboxedReport.test.tsx](../src/react/reports/CustomReport/SandboxedReport.test.tsx) |

Run the sandbox tests with `npm run test:sandbox -- --project=chrome` (no Jira needed).
