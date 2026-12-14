---
name: keeping-custom-report-docs-current
description: Use when changing what a custom report (report.html, iframe or worker mode, spec/045) can do, draw or receive - the report frame page, sandbox flags, report CSP or prelude, Remote DOM allowlist, style sanitizer, kit components, file declaration, issues message, or browser/Forge support - or when building a custom-report rule that was planned.
---

# Keeping custom report docs current

## Overview

Two pages are the source of truth for what a custom report may do:

- `docs/custom-reports-iframe.md`: iframe mode (and what both modes share)
- `docs/custom-reports-worker.md`: worker mode

A behavior change that leaves these pages stale is not done. Reviewers and report authors read the page, not the code.

## Which page and section

| You changed                                                                                     | Update                                                                                   |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/react/reports/CustomReport/remote/components.tsx` (tags, attributes, events, kit adapters) | worker: Elements, Attributes, Events, Kit components                                     |
| `src/report-sdk/worker/` (kit elements, props, `startWorkerReport`)                             | worker: Kit components, What the report receives, What report code can do                |
| `src/report-sdk/host/sanitize-style.ts`                                                         | worker: Styles                                                                           |
| `WorkerReport.tsx` (container styles, errors)                                                   | worker: Containment                                                                      |
| `src/report-sdk/host/declaration.ts`                                                            | worker: The file declaration                                                             |
| `src/report-sdk/host/document.ts` (report CSP, prelude)                                         | iframe: What is blocked / What a report can do                                           |
| `server/report-frame.js` (headers, CSP, sandbox, worker start, navigation stop)                 | **both**: iframe What is blocked; worker What report code can do                         |
| `src/report-sdk/host/mount.ts` (outer frame sandbox, browser and WebRTC checks)                 | **both**: Where it runs, What is blocked                                                 |
| `CustomReport.tsx`, `SandboxedReport.tsx`, `attachments.ts`, `features.ts`, `reports.ts`        | iframe: Making one, What the report receives, Where it runs; worker: flag and Making one |
| `playwright/sandbox/` (new attack or test)                                                      | The page's **Enforced by / tested by** and **Known gaps**                                |

Not sure? Search both pages for the behavior's name and every file name you touched.

## Every change updates

Done means each of these is handled; when you report the change, say what you did for each.

1. **The rule's row**: what is allowed or blocked, in words a report author understands.
2. **Its status marker**: ✅ works today · 🔜 decided, not built · ❓ not decided. Building a 🔜 rule makes it ✅;
   move it from "dropped today" text into the allowed table.
3. **Attack tests**: search `playwright/sandbox/reports/attack.html` (iframe) and
   `playwright/sandbox/reports/hostile-worker.tsx` (worker) for the API, element, flag or property you touched
   (`grep -n "alert" playwright/sandbox/reports/attack.html`). They assert what is blocked: update any assertion your
   change flips, and add one for what must still be blocked.
4. **Enforced by / tested by**: add any new enforcing file or test.
5. **Known gaps**: remove a gap your test now covers; add one your change opens.
6. **The other page** when the file is shared by both modes (table above).

Then run both checks. The first compares the worker page's `docs-check:*` tables (tags, attributes, kit) with the code;
the second fails if an attack assertion no longer matches what the sandbox does. Everything else is on you.

```sh
npx vitest run src/react/reports/CustomReport/remote/components.docs.test.ts
npm run test:sandbox -- --project=chrome
```

## Common mistakes

| Mistake                                                              | Fix                                                                                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Updated a code comment, not the page                                 | Comments are for maintainers; the page is the contract. Update both.                                                                       |
| Wrote that worker reports need Chrome 158+ or `Connection-Allowlist` | Only iframe reports do. Worker mode is meant for every modern browser: its network block is the inherited CSP, and workers have no WebRTC. |
| Marked a planned rule ✅ because the design doc describes it         | ✅ only when code enforces it and a test proves it.                                                                                        |
| Changed `report-frame.js` or `mount.ts`, updated one page            | Both modes run through these files.                                                                                                        |
| Wrote the page from spec/045 design docs                             | Those are history. Read the code; the page describes what it does now.                                                                     |
