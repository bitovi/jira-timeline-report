# 047 Proposal B: "Color by" Jira status, with parent/child stripes

An alternative to [spec.md](./spec.md) (Proposal A: colors from dates, stripes when status and dates
disagree). Visual walkthrough of every scenario in both modes: [proposal-b.html](./proposal-b.html).

## Idea

Add a **Color by** view setting with two choices:

- **Dates** (default): exactly today's behavior. Past dates show Complete green, future dates show Not
  Started gray, and so on. No stripes.
- **Jira status**: a bar's color is its **own Jira status**, except for the existing timing and flag
  colors (Blocked, Warning, Behind, Ahead, New). A bar is **striped** when its own status disagrees
  with its children's. Dates only decide **where** the bar sits relative to the today line.

The original problem (work In Progress, but its dates are in the past) is solved by position: in Jira
mode that bar is plain blue, entirely left of the today line, instead of Complete green.

Once this has been rolled out and tested, the default switches to **Jira status**.

## Decisions (agreed)

| Topic                           | Decision                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Setting                         | **Color by**, a two-option choice: **Dates** / **Jira status**. Default **Dates**; the default flips later.                    |
| Where it appears                | View settings for the **Gantt**, **Scatter plot** and **Cards** reports.                                                       |
| Saved with                      | The URL and saved reports (including Report of Reports children), like **Show work breakdown**.                                |
| Dates mode                      | Exactly today's behavior, with no stripes.                                                                                     |
| Jira mode: base color           | The item's own Jira status category: Done → green, In Progress → blue, To Do → gray.                                           |
| Jira mode: labels               | **Done** (not "Complete"), **In Progress** (not "On Track"), **To Do** (not "Not Started").                                    |
| Jira mode: overrides            | Blocked, Warning, Behind, Ahead and New override In Progress and To Do, in today's priority order. Nothing overrides Done.     |
| Jira mode: dates                | Position only. A past-due In Progress item is a blue bar left of the today line, with no stripe.                               |
| Jira mode: stripes              | When the item's own status disagrees with its children's combined state (table below). Gantt only.                             |
| In Progress, all children To Do | Normal (kickoff): solid blue.                                                                                                  |
| Overridden colors               | Blocked, Warning, Behind, Ahead and New bars stay solid. Only Done/In Progress/To Do stripe.                                   |
| Lanes                           | Colored by their stories' combined state (Done / In Progress / To Do), with the same overrides. No stripes.                    |
| Releases                        | No status of their own: colored by their issues' combined state. No stripes.                                                   |
| Filters                         | Unchanged. Color by only affects how bars are drawn; `status` and the Rollup Status filter keep today's meaning in both modes. |

## Rules (Jira status mode)

### Children's combined state

The same "work state" as Proposal A, computed over an item's children (each child's state already
includes its own children):

| Children's combined state | When                                                         |
| ------------------------- | ------------------------------------------------------------ |
| **Done**                  | Every child is Done (and everything under them)              |
| **To Do**                 | Every child is To Do (and everything under them)             |
| **In Progress**           | Anything else: any child In Progress, or a mix of Done/To Do |
| (none)                    | No children loaded: never striped                            |

A null or unknown status category counts as To Do. Releases' states come from their issues.

### Base color

| Priority | Color                                  | When                                                               |
| -------- | -------------------------------------- | ------------------------------------------------------------------ |
| 1        | **Done** (green)                       | own status category is Done                                        |
| 2        | **Blocked** (red)                      | as today: this or a child has a blocked status or label            |
| 3        | **Warning** (orange)                   | as today: this or a child has a warning status or label            |
| 4        | **Behind** / **Ahead** (yellow / teal) | as today: due date moved later / earlier since the Compare-to date |
| 5        | **New** (purple)                       | as today: not found in the Compare-to period                       |
| 6        | **In Progress** (blue)                 | own status category is In Progress                                 |
| 7        | **To Do** (gray)                       | anything else                                                      |

Unlike today, dates passing never makes a bar green, and a future start never makes it gray.

### Stripes

Rows are the item's own status; columns are its children's combined state. A stripe alternates the
bar's color with the children's color.

| Own status ↓ / Children → | All To Do                | In Progress (or mixed)   | All Done                 |
| ------------------------- | ------------------------ | ------------------------ | ------------------------ |
| **To Do**                 | solid gray               | **striped gray + blue**  | **striped gray + green** |
| **In Progress**           | solid blue (kickoff)     | solid blue               | **striped blue + green** |
| **Done**                  | **striped green + gray** | **striped green + blue** | solid green              |

- Only the three base colors stripe. A bar whose color is an override (Blocked, Warning, Behind,
  Ahead or New) stays solid, so stripes are always two of green, blue and gray. The tooltip still
  explains the disagreement.

## Scenarios

Today is **Dec 15**. "Dates" is today's behavior.

| #   | Scenario                                                                | Dates (default)                 | Jira status                                               |
| --- | ----------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------- |
| 1   | Epic In Progress, Oct 1 – Nov 30; stories Done, In Progress, To Do      | all green                       | epic blue; stories green / blue / gray, all left of today |
| 2   | Epic To Do, Feb 1 – Apr 30; one story already In Progress               | all gray                        | epic **striped gray + blue**; story blue                  |
| 3   | Epic In Progress, Feb 1 – Apr 30; stories all To Do                     | all gray                        | epic solid blue (kickoff); stories gray                   |
| 4   | Epic In Progress, Oct 1 – Mar 1; "Payment form" In Progress, due Nov 30 | epic blue; "Payment form" green | epic blue; "Payment form" blue, left of today             |
| 5   | Epic **Done**, Oct 1 – Nov 15; one story still In Progress              | epic green; story green         | epic **striped green + blue**; story blue                 |
| 6   | Epic In Progress + blocked, Oct 1 – Nov 30                              | red                             | red                                                       |
| 7   | Story In Progress, Jan 5 – Feb 15, due date pulled in                   | teal (Ahead)                    | teal (Ahead)                                              |
| 8a  | Lanes: dev all Done (past), QA a story In Progress (current)            | dev green, QA blue              | dev green, QA blue                                        |
| 8b  | Lanes: dev past, one dev story still In Progress                        | dev green                       | dev **blue**, left of today                               |
| 8c  | Epic In Progress, every story Done, past                                | epic green; lanes green         | epic **striped blue + green**; lanes green                |
| 9   | Epic **Done**, Nov 1 – Jan 31; one story In Progress                    | epic green; story blue          | epic **striped green + blue**; story blue                 |
| 10  | Epic To Do, Feb 1 – Apr 30; one story Done, one To Do                   | epic gray; Done story green     | epic **striped gray + blue**; Done story green            |
| 11  | Epic To Do, every story Done                                            | depends on dates                | epic **striped gray + green**                             |
| 12  | Epic **Done**, every story To Do                                        | depends on dates                | epic **striped green + gray**                             |

## Design

### 1. The setting

- `src/canjs/routing/route-data/route-data.js`: add `colorBy` with
  `saveJSONToUrlButAlsoLookAtReport_DataWrapper('colorBy', 'dates', String, …)`, the same wrapper
  `primaryReportBreakdown` uses. Anything other than `'jira'` reads as `'dates'`.
- `src/react/reports/ReportOfReports/model/ChildReportConfig.js`: add `colorBy: string('dates')`. Child
  reports build their own `TimelineReportViewModel` from this config.
- `src/react/reports/reportProps.ts`: add `colorByObs: value.bind(config, 'colorBy')`, next to
  `breakdownObs`, so the Gantt, Scatter and Cards reports can read it.
- New shared control `ViewSettings/shared/components/ColorBy/` (two-option choice labeled **Color by**:
  Dates / Jira status, reading and writing `colorBy` through `useRouteData`). Add it to
  `GanttViewSettings.tsx`, `ScatterPlotViewSettings.tsx` and `CardsViewSettings.tsx`.

The setting is per report: it's stored in the URL and in each saved report, like every other view
setting. Only the Gantt, Scatter plot and Cards reports draw status colors. ("Work Breakdown" is the
Cards report's code name; the Table report doesn't use rollup status.)

**Color by changes only how bars are drawn.** The rollup `status`, the **Rollup Status** filter field
(offered in the Filters panel of every report except Flow Metrics and Time in Status) and its labels
keep today's meaning in both modes.

### 2. Status calculation

`status` is unchanged: `calculateStatuses` in `src/jira/rolledup/work-status/work-status.ts` keeps
computing it exactly as today, for every mode. Alongside it, always (it's cheap), it computes:

```ts
rollup.jiraColor: string; // 'complete' | 'ontrack' | 'notstarted' | 'blocked' | 'warning' | 'behind' | 'ahead' | 'new'
```

using the Base color table. The existing status keys are reused so the theme's CSS classes and
variables work unchanged. Lanes get their own `jiraColor` from their issues' combined state, with the
same overrides.

The status calculation doesn't need the setting. The Gantt, Scatter and Cards reports read `colorByObs`
and draw `jiraColor` (and the stripes) in Jira mode, or `status` in Dates mode. A filter such as "Rollup
Status is Complete" keeps its old meaning (dates are past), so in Jira mode it can select bars drawn blue.

### 3. Children's combined state (new rollup step)

New module `src/jira/rollup/work-state/work-state.ts`, modeled on
`src/jira/rollup/blocked-status-issues/blocked-status-issues.ts` and chained in `addRollups`
(`src/jira/rolledup-and-rolledback/rollup-and-rollback.ts`). It stores each item's own state, its
children's combined state, and the children causing a disagreement (for the tooltip). This is the same
module Proposal A needed.

`calculateStatuses` also sets (in both modes; only Jira mode draws it):

```ts
rollup.childMismatch?: {
  own: 'done' | 'inprogress' | 'todo';
  children: 'done' | 'inprogress' | 'todo';
  /** The children that disagree with the parent, for the tooltip. */
  issueKeys: string[];
};
```

### 4. Stripes

The CSS from Proposal A (`.status-mismatch` with two color variables), with the bar's color and the
children's color. Applied to the main bar and the past-due circle in `TimelineBar.tsx` / `StatusCircle`.
Not applied to lanes or in Dates mode.

### 5. Labels

A mode-aware label helper replaces the fixed label maps:

| Status key   | Dates mode  | Jira mode   |
| ------------ | ----------- | ----------- |
| `complete`   | Complete    | Done        |
| `ontrack`    | On Track    | In Progress |
| `notstarted` | Not Started | To Do       |

Used by what describes the **drawn colors**: the Gantt footer key (`StatusKey.tsx`, which today reads
the theme's labels), the scatter plot legend (`src/react/reports/shared/timeline/helpers/status.ts`) and
the Cards report (`WorkBreakdown/helpers/statusClass.ts`). The Rollup Status filter keeps its labels. In Jira mode the Gantt key also gets a striped item:
**Parent and children disagree**.

**Theme panel.** The panel (`src/react/SettingsSidebar/components/Theme/`, description shown by
`ColorRow.tsx`) shows each color's label and description for the current **Color by** mode. This is
possible because saved themes store only `{label, backgroundColor}`; descriptions always come from
`defaultTheme` in `src/jira/theme/fetcher.ts`. The theme's `label` stays as is, since it's the key that
matches saved colors to entries; only the **displayed** label and description change.

| Theme entry | Dates mode                                                        | Jira mode                               |
| ----------- | ----------------------------------------------------------------- | --------------------------------------- |
| Complete    | Complete: End date in the past                                    | Done: Jira status is Done               |
| On Track    | On Track: Timing didn't change, starts before now, ends after now | In Progress: Jira status is In Progress |
| Not Started | Not Started: Start date is after now                              | To Do: Jira status is To Do             |

Blocked, Warning, New, Behind and Ahead keep their labels and descriptions in both modes.

### 6. Tooltip

When `childMismatch` is set, say why, leading with the item's own status:

- `This epic is To Do, but 2 of its stories are In Progress:` plus the list
- `This epic is Done, but 1 story is still open:` plus the list
- `This epic is In Progress, but all its stories are Done.`

Also fix the existing bug where `IssueTooltip` reads `statusData` but the status code writes
`statusFrom` (see spec.md, What exists today), so the tooltip's warnings show in both modes.

## Open questions

None. Decided along the way: the gray label is **To Do**; the Theme panel shows mode-specific labels and
descriptions (§5); Color by never changes `status` or the Rollup Status filter (§1, §2).

## Decided during implementation

Edge cases the rules above didn't cover:

- **No due date (Jira mode):** the item is still colored by its Jira status. Behind, Ahead and New
  need a due date, as they do today.
- **Past due dates don't block Behind/Ahead/New in Jira mode:** `jiraColor` runs the same checks
  as `timedStatus`, but without its "dates have passed → Complete" rule.
- **Releases:** no Blocked/Warning override (as today). Behind, Ahead and New still apply.
- **Lanes:** Blocked and Warning both come from the lane's issues. A lane with no issues is `unknown`.
- **`childMismatch.issues`** replaces `issueKeys` and stores each child's key, summary, type, URL
  and state, so the tooltip can list children without looking them up.
- **Tooltip:** in Jira mode a mismatch message replaces the `statusFrom` warning (they'd repeat each
  other). The ROLLUP section no longer repeats the top-level warning. Children are named by their
  type when all share one ("stories"), otherwise "child issues"; a To Do parent with some Done
  children says "have started" instead of "are In Progress".
- **Also drawn in Jira mode:** the Gantt label and group-header text colors, the Scatter "no dates"
  and "outside range" modals, and every Cards swatch, header and popup.
- **How the mode reaches components:** each report reads `colorByObs` and sets a `ColorByProvider`
  (`src/react/reports/shared/timeline/helpers/ColorByContext.tsx`). The footer key and Theme panel
  take `colorBy` as a prop from their wrappers.

- **Undated work counts in Jira mode:** a lane's Jira color comes from every loaded issue of that
  work type, including issues without dates (`workState.workTypeIssueKeys`). The timing lanes
  still list only dated issues.
- **Undated markers are colored in Jira mode:** the Gantt's ∅ circle and the Cards ∅ square keep the
  ∅ but are filled with the item's Jira color (and the circle is striped when parent and children
  disagree). Dates mode keeps the plain ∅.
- **Hover tooltip:** ordinary Gantt rows only have the dates hover tooltip, so in Jira mode it also
  shows the mismatch message and up to five disagreeing children.

## Out of scope

- Switching the default to Jira status (a later change after rollout and testing).
- Stripes in reports other than the Gantt, and on lanes.
- Any change to Dates mode.

## Testing

- `work-state.test.ts`: own state per status category (including null), children's combined state for
  every mix, releases, a three-level hierarchy.
- `work-status.test.ts`: `status` unchanged (existing tests pass as is); `jiraColor` for each base color
  and override (Done never overridden); `childMismatch` for every cell of the Stripes table; lane
  `jiraColor`.
- Gantt / Scatter / Cards tests: draw `status` in Dates mode and `jiraColor` in Jira mode; the Rollup
  Status filter options are the same in both modes.
- `status.test.ts`: label helper in both modes; stripe style helper.
- `route-data` / `ChildReportConfig` tests: `colorBy` round-trips through the URL and saved reports;
  unknown values read as `'dates'`.
- `ColorBy` component test: shows both options and writes the route value.
- Theme panel (`ColorRow`) test: labels and descriptions switch with the mode; saved colors still match by
  the stored label.
- `TimelineBar` / `StatusCircle` / `IssueTooltip` / `StatusKey` tests: stripes in Jira mode only; tooltip
  messages; legend labels per mode.

Storybook: a `GanttGrid` story with scenarios 1 to 12 in both modes.

## Implementation order

1. `work-state.ts` and its rollup, with tests.
2. `colorBy` setting (route data, child config, `colorByObs`) and the `ColorBy` control.
3. `jiraColor` (issues and lanes), with tests; `status` unchanged.
4. Labels (helper, Gantt key, scatter legend, Cards, Theme panel).
5. Stripes and the legend item.
6. Tooltip messages and the `statusFrom` fix.
