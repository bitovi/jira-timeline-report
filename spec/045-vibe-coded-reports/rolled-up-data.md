# spec/045: Send rolled-up data, team settings and theme to custom reports

> **Built 21 Dec 2026**, as an addition to the original worker-report design. What reports receive is documented in
> [docs/custom-reports-worker.md](../../docs/custom-reports-worker.md#what-the-report-receives); this page keeps the
> reasoning.
>
> It replaces the "no roll-ups from the app" part of
> [decision 7](./remote-dom-worker/render-frame-and-sdk.md#0-decisions-second-review-13-dec-2026). Raw issues are still
> sent, and data is still pushed: a report still can't ask for anything.

## Why

A report that shows rolled-up dates, % complete or status has to calculate them itself from raw issues. That means:

- Each author's agent rewrites our roll-up rules, and its numbers drift from the built-in reports.
- It can't match them on a site with customized team settings, because `teamData` isn't sent. The type has a slot for
  it (`ReportContext.teamData`), but `buildReportContext` never fills it.
- A report bundles its own copy of the rules, so our fixes don't reach it until its author rebuilds.

The app already does this calculation, with the right settings. It should do it once and send the result.

## What changes

| Data                  | Before | Now                                                                   |
| --------------------- | ------ | --------------------------------------------------------------------- |
| Raw issues            | Sent   | No change                                                             |
| Rolled-up issues      | No     | **Added:** `rolledUp`, a small documented shape                       |
| Timing settings       | Sent   | No change                                                             |
| Theme (status colors) | No     | **Added:** `context.theme`                                            |
| Team settings         | No     | **Added:** `context.teamData`, for reports that do their own analysis |

### What a report sees

```ts
onIssues((issues, context, data) => {
  // issues: raw, as today
  // context: as today, plus theme and teamData
  // data.rolledUp: one entry per issue, calculated by the app
});
```

A third argument leaves existing reports working unchanged. All the additions are optional, so by the rule in
`src/report-sdk/types.ts` they don't bump `REPORT_CONTEXT_VERSION`.

### `rolledUp`

Our own shape (`RolledUpItem` in `src/report-sdk/types.ts`), not the app's internal objects. Those hold the raw issue and
last period's full copy of each issue, and sending them would turn every internal rename into a breaking change.

Changed from the first draft: dates are `YYYY-MM-DD` in the viewer's time zone, not ISO timestamps, because midnight in
local time can be the previous day in UTC. Releases aren't included: no Timing level covers them.

Left out for now: dates per work type (dev, QA, …), Jira-status colors and child mismatches. They can be added later
without breaking reports.

### `context.theme`

Status name → `{ background, text }`, using the same names as `RolledUpItem.status`. Only the theme's `status` group;
the `reportOfReports` colors are for the app's own layout. Text color isn't stored on the theme item, only the name of
its CSS variable, so the app has to work out its value. Dark mode is out of scope.

### `context.teamData`

All the saved team settings, as plain JSON, so a report can list them or use them in its own analysis. The normalize configuration can't be sent, because it contains functions.

## How

- **Calculated from the raw issues being sent** (`rolledUp.ts`), through the same functions as
  `timeline-report-view-model.js`, not read from the view model as first drafted. So the two always match, loading can't
  look like an empty result, and `report-sdk dev` runs the same code in Node.
- **One message.** Nothing is sent until the issues, team settings and levels have loaded.
- **Every level.** A leftover `selectedIssueType` in a saved report doesn't trim `rolledUp` or `context.rollupLevels`.
- **Live.** Saving the theme or team settings while a report is open sends it an update.
- **Preview.** `report-sdk dev` reads the site's saved theme and team settings from the web app's configuration work
  item, and warns when it can't. It uses default Timing settings.

Measured in Node on copies of the sample data: 5,000 issues roll up in about 0.3 s and add 1.7 MB to the message.

## Security

The sandbox doesn't change: no new network access, and no new requests from the report. Reports do receive more data:
team settings (names, velocity, headcount, field setup) reach report code. The app already loads these in the viewer's
browser, and in the report they stay inside the same sandbox as the issues.

## Decisions

| #   | Question                                                         | Answer                                                                                                |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Send app-calculated roll-ups, replacing that part of decision 7? | **Yes** (21 Dec)                                                                                      |
| 2   | Always send `rolledUp`, or only if a report asks?                | **Always** (21 Dec). Every report gets the same data. If it's slow on big reports, make it faster     |
| 3   | Send all of `teamData`?                                          | **Yes, all of it** (21 Dec). A report may want to list the settings or use them in its own analysis   |
| 4   | Are the npm roll-up helpers still planned?                       | **Yes, later** (21 Dec), for reports that need different rules, such as a what-if. Not in this change |

## Still to do

- Check it in the Jira (Forge) app and against a site with customized team settings.
- npm roll-up helpers: a separate, later change.
