# spec/045 — Next steps (as of 6 Dec 2026)

For the agent picking this up. Read in this order: this file → [handoff.md](./handoff.md) (decisions,
contracts, gotchas; §10 "First slice" describes what exists) → the
[building-custom-reports](../../.claude/skills/building-custom-reports/SKILL.md) skill (how to make and
check a custom report against a real Jira site).

> **Added 21 Dec 2026:** worker reports also get rolled-up data, theme colors and team settings. See
> [rolled-up-data.md](./rolled-up-data.md).

## 1. Where things stand

**Working end to end on the web app (bitovi-training), verified 6 Dec:** an agent using the Atlassian
MCP created a saved report in the site's Reports space (STARAPTEST-56, `queryParams:
"jql=issue+%3D+IMP-99&primaryReportType=custom"`), uploaded a `report.html`, and the local app rendered
it in a sandboxed frame ("IMP-99: Promotion"), confirmed from inside the frame.

What the first slice is:

- **Report type `custom`**, flag `customReport` (the flag only adds it to the Report type dropdown;
  `?report=<id>` renders without it).
- **One-way data:** the host posts `{ type: 'issues', bridge: '1', issues }` (raw Jira issues, fields keyed by
  display name, e.g. `fields.Summary`) after the frame loads and whenever the Sources change. The host
  never listens to the report.
- **File:** newest attachment named exactly `report.html` on the saved report's work item (Reports
  space only).
- **Sandbox:** the app frames the auth server's `/report-frame` (`Connection-Allowlist: ()` + report CSP);
  the report is a `srcdoc` + `sandbox="allow-scripts"` frame inside it, with the report CSP + prelude
  (defence in depth). It runs only in Chromium 158+ once a nested frame there is seen gathering no WebRTC
  candidates while the app page does; Firefox and Safari show "Open this report in Chrome or Edge".
  (6 Dec, PR #561 review; replaced the runtime `frame-src 'none'` on the app page.) **This Chrome-only limit is for
  iframe reports.** Worker reports (Remote DOM, 4.6) are meant to run in every modern browser: a worker has no WebRTC,
  so the inherited CSP is enough. Current rules: `docs/custom-reports-iframe.md`, `docs/custom-reports-worker.md`.
- **Chrome:** no controls bar for `custom`. The "Report ▾" menu offers only "Save changes" / "Reset
  changes" (Sources stay editable); no Copy or Detach.
- **Forge:** worker reports run since 18 Dec 2026 (manifest `content.scripts: 'blob:'`, no inline scripts); see
  `docs/custom-reports-worker.md` "In the Jira app (Forge)". The old "aren't available in the Jira app yet" guard is
  gone.

## 2. Branches

- **`045-custom-reports`** (off `origin/main` at #559, for the production PR): spec/045 docs, then (1) step 1 — the
  sandbox-safe pipeline + SDK source, (2) the first slice + the 6 Dec fixes, (3) tooling + docs.
- **`045-vibe-reports-spikes`**: the spec docs and the `spikes/` prototypes, on top of unrelated
  Auto-Scheduler commits. Not going to `main`; read spike code from there
  (`git show 045-vibe-reports-spikes:spikes/<path>`).

## Path to production (agreed 6 Dec)

Web first, Forge right after; basics only. Remaining before a web release: a security review of `src/report-sdk/host/` and the mount path, a
check on staging with a production build, a short user doc. **One release deploys web and Forge
together** (`.github/workflows/deploy-prod.yaml`), which is why Forge shows a "not available yet"
message. Forge then needs step 7 and decision 9.3 (the major version for `unsafe-inline`).

**Checks:** `npm run typecheck` clean; `npm run test` all green on `045-custom-reports`. (The spike
branch also carries unrelated Auto-Scheduler commits from `specs-rollup-settings-table-columns`,
including a known-failing `stats-analyzer.test.ts` — another reason not to build on it.)

## 3. Bugs and loose ends (fix first — small)

1. ✅ **Fixed 6 Dec** — `REPORT_TYPES_WITHOUT_ISSUE_TYPE` in `route-data.js` skips defaulting
   `selectedIssueType`/`toIssueType` for `custom` (and `report-of-reports`). Verified on STARAPTEST-56:
   URL stays `?report=<id>`, Home shows no dialog. Original note: **False "unsaved changes" on every
   custom report.** Opening a saved custom report adds
   `selectedIssueType=Initiative` to the URL (not in the saved `queryParams`), so Home asks "Leave this
   report? This report has unsaved changes." Cause: the `selectedIssueType` resolver in
   `src/canjs/routing/route-data/route-data.js` (~line 659) defaults the type for every report type
   except `report-of-reports` (early return ~line 712). Likely fix: return early for `custom` too —
   or, better, via a report-type capability (see 4.1). Check other defaulted params the same way
   (`primaryIssueType`, `compareTo`, …): open a custom report, click Home, no dialog. `isDirty` comes
   from `paramsAreDirty` in `src/react/SaveReports/hooks/useSelectedReports/useSelectedReport.ts`.
2. **Doubled slash in attachment URLs.** `fetchJiraIssueAttachments`/`fetchAttachmentContent` pass
   `/api/3/…`; the hosted helper builds `…/rest//api/3/…`. Jira accepts it (existing `fetchJiraIssue`
   does the same). Optional tidy-up: drop the leading slash.
3. ✅ **Decided and done 6 Dec: keep Sources editable, bring back the Report ▾ menu** with only "Save
   changes" / "Reset changes" (`canCopy`/`canDetach` on `SaveReports/components/ReportControls`; a
   clean custom report shows no menu). Copy is hidden because the new work item wouldn't carry
   `report.html` (later: copy the attachment); Detach because the report needs its id. Verified on
   STARAPTEST-56 that saving a JQL change keeps the attachment running. Original note: **Sources
   sidebar still edits a custom report.** The controls bar is gone, but Settings → Sources
   can still change the JQL, which makes the report dirty with no visible way to save (the Report ▾
   menu is hidden). Decide: hide Sources/Timing for `custom`, or keep the Report ▾ menu's "Save
   changes" only. (Agents set the JQL; users normally just open the report.)
4. **Stale Report-type flag text.** `featureSubtitle` in `reports.ts` says "Run the report.html attached
   to the saved report's work item" — fine, but the Features tab is the only place a user learns this
   exists. Consider whether `custom` should be in the dropdown at all (users can't do anything useful by
   picking it on an unsaved report).
5. **Throwaway test data on bitovi-training:** STARAPTEST-56 (keep as the demo, or tombstone per the
   skill). The 29 Nov spike app `vibe-reports-spike-045` and Jira `RT-5` still need cleaning up
   (handoff §11).

## 4. Design questions (need the user)

1. **Report-type capabilities instead of key checks.** `custom` is special-cased by key in six places
   (`ReportControls.tsx`, `SaveReports.tsx`, `TimelineReport.tsx`'s `REPORT_TYPES_IGNORING_PRIMARY_ISSUES`,
   `ChildReport.tsx`, `shellRegistry.ts`, `report-type-meta.ts`), following the existing pattern for
   `report-of-reports` (`SELF_MANAGED_REPORT_TYPES`, `REPORT_TYPES_FILLING_HEIGHT`,
   `PRINTABLE_REPORT_TYPES`, many `=== 'report-of-reports'`). Proposal: declare them on the report
   definition in `src/configuration/reports.ts`, e.g.
   `{ key: 'custom', …, controls: false, savedReportMenu: false, embeddable: false, readsAllIssues: true, usesIssueType: false }`,
   and have each site read the definition. Ask whether to migrate the existing types in the same change.
2. ✅ **`frame-src 'none'` page-wide or per custom report?** Moot since 6 Dec: the app page gets no
   policy; the report frame page carries it (handoff §3.6).
3. **Where the npm SDK package lives** (handoff §9.4, now in [npm-package.md](./npm-package.md)) — blocks step 5.3.
4. **Should a report request data (two-way bridge) or keep receiving it (push)?** The handoff's protocol
   is pull (`getData`/`getContext`/`getIssues`); the slice is push. Keep push as the default even after
   the bridge exists? A report needs `getContext` to run roll-ups either way.
5. **Embedding custom reports in a Report of Reports** — wanted? Needs per-child saved-report ids and one
   frame per child.
6. **Render reports in the app page with Remote DOM?** Report code stays in the sandbox; its output is
   rendered by the host as real Atlaskit and sanitized HTML. Idea: [remote-dom-rendering.md](./remote-dom-rendering.md).
   **Spiked 7 Dec, go recommended** (branch `045-remote-dom-spike`): design, plan and Findings in
   [remote-dom-worker/spike.md](./remote-dom-worker/spike.md). Decided there: two report types, `custom-iframe`
   (today's, needs COOP and the app's COOP check) and `custom-remote-dom-worker` (worker started directly by
   `/report-frame`, no second iframe, no COOP needed), each behind its own feature flag. Next: the sanitizer attack
   suite listed under Findings → "Next", then a production design.
   **13 Dec:** Arthur's branch `045-remote-dom-spike-testing` brought it into the app. Review decisions (every
   browser for worker mode, an injected framework-neutral SDK with `connectReport`, plain HTML first, links, images,
   CSS) and the proposal to draw in a sandboxed render frame instead of the app page:
   [remote-dom-worker/render-frame-and-sdk.md](./remote-dom-worker/render-frame-and-sdk.md).
   **13 Dec, later — direction changed:** worker reports only, Forge first; iframe reports shelved. Output is drawn in
   one static sandboxed `report-frame.html` from the app's own build (Forge adds `content.scripts: blob:`). This
   replaces "web first" above and the two-report-type plan in `spike.md`. All 17 decisions, what's still open and the
   spike checks: [render-frame-and-sdk.md § 0](./remote-dom-worker/render-frame-and-sdk.md#0-decisions-second-review-13-dec-2026).

## 5. Next steps (in order)

Each ends with a check that proves it.

1. ✅ **Fix 3.1 (unsaved changes)** and 3.3 (Report ▾ menu) — done 6 Dec.
2. ✅ **Sandbox regression test — done 6 Dec.** `npm run test:sandbox` (`playwright.sandbox.config.ts`,
   `playwright/sandbox/`): a built harness page imports `src/report-sdk/host`, plants fake secrets and
   mounts the attack suite (`reports/attack.html`) and five self-navigation reports; every request is
   recorded, and any from the report frame, to another host, or carrying a secret fails. Two control
   tests weaken the sandbox and must see escapes. Passes in Chromium, Firefox and WebKit; CI runs
   Chromium (unit-test job). Checked it catches `allow-same-origin`, a missing prelude and a loosened
   report CSP. Gotchas: don't use `routeWebSocket` (it patches `WebSocket` inside the frame under
   test); the harness is served built (`vite preview`) because the dev client opens its own socket.
   Add an attack there whenever the host gains a capability. Since 6 Dec it mounts through the real
   `/report-frame` handler, counts WebRTC packets with local UDP/TCP listeners (and a control that must
   see them), and runs in stable Chrome (`--project=chrome`; Playwright's Chrome for Testing 156 crashes
   on WebRTC under `Connection-Allowlist`); Firefox/WebKit only check that reports are refused.
3. **Two-way bridge** (handoff §10 step 2): host answers `getData { name: 'work' }`, `getContext`,
   `getIssues { jql, fields?, limit? }` with validation (port `validateRequest` from
   `spikes/vibe-reports-forge/static/src/sandbox.js`; reject unknown types/extra props with an error
   reply and no Jira call); identify callers by `event.source === iframe.contentWindow`; stop answering
   after navigation. `ReportContext` shape is in `src/report-sdk/types.ts`. Keep the `issues` push for
   simple reports (or decide 4.4). Check: `src/report-sdk/runtime.ts`'s `loadRolledUp('work')` works in a
   real frame.
4. **File declaration** (`<script type="application/json" id="report-manifest">{ "bridge": "1",
"sdk": "bundled" | "host" }</script>`): parse it, refuse unknown bridge versions, inject
   `dist-report-sdk/report-sdk-runtime.v1.js` only for `"sdk": "host"`.
5. **`customReport.fields`** on `Report` (`src/jira/reports/fetcher.ts`): extra fields unioned into the
   load (`allFieldsToRequest`); keep it through app saves.
6. **SDK npm package + template** (after 4.3; _outdated, see [npm-package.md](./npm-package.md)_): from `spikes/report-template/`; Vite single-file build,
   plugin writes the file declaration and prints the `customReport` value. Update the skill to use it.
7. **Forge:** add `permissions.content.scripts: [unsafe-inline]` to `manifest.yml` (major version —
   handoff §9.3), deploy to prodcheck, verify the same flow. Forge's request helper already supports
   `responseType: 'text'`; check `fetchAttachmentContent` there.
8. Later: admin approval (Forge KVS hash), bundle/data caching, embedding (4.5).

## 6. How to work on it

- App: `npm run dev` (Vite :5173, auth server :3000 — which also serves `/report-frame`, so custom
  reports need it running). Use Chrome or Edge 158+. Unit tests colocated; `npm run test`,
  `npm run typecheck`.
- Real site: follow the skill. Chrome: `scripts/custom-reports/launch-chrome.sh` (CDP 9333; the user logs
  in once). Check a report: `node scripts/custom-reports/inspect-report.mjs --report <id> --eval '<expr>'`.
- Atlassian MCP: `cloudId: bitovi-training.atlassian.net`. Settings issue is **"Jira Auto Scheduler
  Configuration"** (IMP-146); its JSON block's `reports-storage-config` says the Reports space is
  `STARAPTEST` / `Story`. Uploads work from Copilot and Claude Code (two-phase `uploadAttachmentToJiraIssue`).
- Repo rules: new UI in React, never CanJS; Prettier (single quotes, 120 cols); never add
  `allow-same-origin`, loosen `/report-frame`'s `Connection-Allowlist`, or mount a report outside that
  page; keep the security comments in `src/report-sdk/host/` and `server/report-frame.js`.
