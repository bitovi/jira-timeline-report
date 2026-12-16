# 047: Highlight status vs. timing mismatches in the Gantt chart

Visual walkthrough of every scenario and the open questions: [scenarios.html](./scenarios.html).

## Context

Teams often leave Jira statuses out of date. Common cases:

- An item's dates are over, but work in it is still open.
- An item's dates are over, but no work in it ever started.
- An item isn't planned to start yet, but work in it has already started.

Today the Gantt hides all three. A past-due item that isn't Done is drawn **solid green ("Complete")**,
and work that started early looks like any other bar.

This spec draws those bars **striped in two colors**: one for what the dates say and one for what
Jira says. The stripes are always on. Teams remove them by keeping Jira up to date.

### What exists today

- **Status computation:** `src/jira/rolledup/work-status/work-status.ts`. `calculateStatuses` picks
  `rollupStatuses.rollup.status` in priority order: Done → complete, all children Done → complete
  (warning), blocked, warning, then `timedStatus`. `timedStatus` forces **complete** once the rounded
  due date has passed (`statusFrom: "Issue is in the past, but not marked as done", warning: true`),
  then behind / ahead / new, then notstarted if `start > now`, else ontrack.
- **The past-due warning is never shown.** The Gantt's `IssueTooltip` reads `rollup.statusData`
  (`src/react/reports/GanttReport/GanttGrid/components/IssueTooltip/IssueTooltip.tsx:38,101`, typed in
  `GanttGrid/types.ts:24`), but the status code only writes `statusFrom`. Nothing sets `statusData`.
- **Jira status:** each derived issue has `statusCategory` (`'To Do' | 'In Progress' | 'Done'`, from
  Jira's own status category). Releases have none.
- **Parent dates come from children.** Under the default timing settings, `src/jira/rollup/dates/dates.ts`
  sets a parent's start to its **earliest** child start and its due to its **latest** child due.
- **Hierarchy rollup pattern:** `src/jira/rollup/blocked-status-issues/blocked-status-issues.ts` uses
  `rollupGroupedHierarchy` to roll data from children up to parents. Rollups are chained in `addRollups`
  (`src/jira/rolledup-and-rolledback/rollup-and-rollback.ts:71`).
- **Work-type lanes:** with **Show work breakdown** on (`primaryReportBreakdown`), `TimelineBar`
  draws only the design/dev/QA/UAT lanes (6px bars), not the main bar
  (`src/react/reports/GanttReport/GanttGrid/components/TimelineBar/TimelineBar.tsx`). Lane statuses come
  from `setWorkTypeStatus`, which already looks up each lane's issues (`issueKeys`).
- **Past-due circle:** when a bar ends before the visible range, `TimelineBar` draws a `StatusCircle`
  (`variant="past-due"`, `←`) in the status color.
- **Colors:** each status has a CSS variable (`--complete-color`, `--ontrack-color`, `--notstarted-color`, …
  in `src/css/primitives.css`). Themes override these variables. `color-text-and-bg-*` classes in
  `src/css/colors.css` apply them.
- **Gantt legend:** `src/react/ReportFooter/components/StatusKey/StatusKey.tsx`. It's static (no counts):
  three icon items plus one lozenge per theme status.

## Rules

### A bar is striped in exactly three situations

| #   | Situation                                       | What Jira says                          | What the dates say            | Example                                                    |
| --- | ----------------------------------------------- | --------------------------------------- | ----------------------------- | ---------------------------------------------------------- |
| 1   | **Dates are over, but the work isn't finished** | Something in it is In Progress or To Do | Due date has passed           | Epic was due Nov 30, but a story under it is still open.   |
| 2   | **Dates are over, and the work never started**  | It and everything under it is To Do     | Due date has passed           | Epic was due Nov 30, and nothing in it was ever picked up. |
| 3   | **Dates haven't started, but the work has**     | Something in it is In Progress or Done  | Start date is still in future | Epic starts Feb 1, but a story is already In Progress.     |

Everything else stays **solid**:

- Finished work, whatever its dates. Finishing early isn't flagged.
- Work that hasn't started and isn't due to start yet.
- Work that's partly done, with dates that span today. An epic in mid-flight naturally has some Done and
  some open work, so stripes there would be misleading.
- Work that should have started by now but is still To Do (left out for now).
- **Blocked** and **Warning** bars, which already demand attention. The tooltip still explains the
  mismatch.

### Definitions

**Work state** comes from Jira and includes the item **and everything under it**:

| Work state      | When                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------- |
| **Done**        | The item is Done **and** everything under it is Done                                            |
| **Not started** | The item is To Do **and** everything under it is To Do                                          |
| **In progress** | Anything else: the item or anything under it is In Progress, or there's a mix of Done and To Do |

The states aren't symmetric on purpose. **Done** means _everything_ is done, so one open story makes a
Done epic "In progress". **Not started** means _nothing_ has started, so one started story makes a To Do
epic "In progress".

The same rule as a table: the item's own status combined with its children's work states. Children's
work states are rolled up the same way, so grandchildren count through their parents.

| Own status ↓ / Children → | No children | All Not started               | Mixed, or any In progress | All Done                 |
| ------------------------- | ----------- | ----------------------------- | ------------------------- | ------------------------ |
| **To Do**                 | Not started | Not started                   | In progress               | In progress (Example 11) |
| **In Progress**           | In progress | In progress                   | In progress               | In progress              |
| **Done**                  | Done        | In progress (Open question 5) | In progress               | Done                     |

Separating own status from children's state doesn't change any stripe decision, so the rules stay
two-dimensional (work state × date state). The split matters only for the tooltip wording (§6).

- Status is Jira's **status category** (`statusCategory`), not our derived `statusType`, which treats
  unrecognized status names as in progress.
- A null or unknown status category counts as To Do.
- "Under it" means loaded issues in the report's hierarchy. Issues that aren't loaded don't count.
- A release has no status of its own. Its work state comes only from its issues; with no issues it has
  none and is never striped.

**Date state** comes from the item's **own** rolled-up dates (`rollupDates`). It never looks at
children's dates. "Now" and rounding follow `timedStatus`, so stripes agree with today's status logic:

| Date state  | When                                                                 |
| ----------- | -------------------------------------------------------------------- |
| **Past**    | `due` is set and `roundDateByRoundToParam.end(due) < now`            |
| **Future**  | not past, `start` is set and `start > now`                           |
| **Current** | anything else with dates                                             |
| (none)      | no due date for "past" and no start date for "future": never striped |

Past is checked first, so bad data with start after due counts as past.

### The full lookup

Rows are the work state; columns are the date state. Each cell says whether the bar is striped.

| Work state      | Past            | Current | Future          |
| --------------- | --------------- | ------- | --------------- |
| **Done**        | solid           | solid   | solid           |
| **Not started** | **striped (2)** | solid   | solid           |
| **In progress** | **striped (1)** | solid   | **striped (3)** |

### Colors

A striped bar alternates:

- **the bar's usual status color**: what the dates say. Past bars are normally Complete green; future
  bars are normally Not Started gray (or Behind / Ahead / New when the dates moved since last period).
- **a color for the work state**: **In progress → On Track blue**, **Not started → Not Started gray**.

| Situation | Typical stripe |
| --------- | -------------- |
| 1         | green and blue |
| 2         | green and gray |
| 3         | gray and blue  |

Stripes only appear when the item's own dates are past or future, so the bar is never On Track blue and
the two colors don't collide. The one near-collision is Ahead (teal) with blue in situation 3. It's rare
and accepted.

## Decisions (agreed)

| Topic                        | Decision                                                                                                                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jira status signal           | Jira's status category.                                                                                                                                                                                              |
| Which situations             | 1, 2 and 3 above. Not included: "should have started but still To Do"; "finished early".                                                                                                                             |
| Children                     | Count toward the **work state** (Done = all done; Not started = none started). They don't count toward the **date state**.                                                                                           |
| Parents in mid-flight        | Solid. A stale story under an epic whose dates span today stripes only the story's own row.                                                                                                                          |
| Done parents                 | A Done epic with open work under it is "In progress", so it's striped when its dates are past (situation 1).                                                                                                         |
| Colors                       | Bar's status color striped with the work-state color (blue = In progress, gray = Not started).                                                                                                                       |
| Blocked / Warning            | Stay solid. The tooltip still mentions the mismatch.                                                                                                                                                                 |
| Work breakdown lanes         | Each lane uses the same rules, with the lane's issues for the work state and the lane's dates for the date state.                                                                                                    |
| Breakdown lane gap           | When only the epic's own status causes the mismatch (Example 8c), its lanes stay solid in breakdown mode. The tooltip still explains it. Chosen because it needs no extra code.                                      |
| On or off                    | Always on. No feature flag or setting.                                                                                                                                                                               |
| Legend                       | Add a striped **"Status doesn't match dates"** item to the Gantt footer key.                                                                                                                                         |
| Complete color               | An issue is **Complete (green) only when its work state is Done**: it and everything under it is Done. A Done epic with open work under it gets its color from its dates, like any other item (Example 9).           |
| Finished early               | Done work stays solid green whatever its dates, including dates in the future.                                                                                                                                       |
| Done counts as started       | A Done story under a To Do epic means work has started, so the epic is striped if its dates are in the future (Example 10).                                                                                          |
| To Do epic, all stories Done | Counts as "In progress" (Example 11): striped once its dates are over, solid blue while they span today, striped if they're in the future.                                                                           |
| Other reports                | The stripes are Gantt-only. The "Complete color" change does alter the rollup `status`, so the status filter, scatter plot, Work Breakdown and Cards also stop calling a Done item with open work under it Complete. |

## Examples

Today is **Dec 15**.

| #   | Scenario                                                                      | Work state                    | Date state              | Result                                                                  |
| --- | ----------------------------------------------------------------------------- | ----------------------------- | ----------------------- | ----------------------------------------------------------------------- |
| 1   | Epic In Progress, Oct 1 – Nov 30; stories Done, In Progress, To Do            | In progress                   | Past                    | **Striped** green and blue (situation 1)                                |
| 1   | …its In Progress story, due Nov 20                                            | In progress                   | Past                    | **Striped** green and blue                                              |
| 1   | …its To Do story, due Nov 30                                                  | Not started                   | Past                    | **Striped** green and gray (situation 2)                                |
| 1   | …its Done story, due Nov 10                                                   | Done                          | Past                    | Solid                                                                   |
| 2   | Epic To Do, Feb 1 – Apr 30; one story already In Progress                     | In progress (the story)       | Future                  | **Striped** gray and blue (situation 3)                                 |
| 3   | Epic In Progress, Feb 1 – Apr 30; stories all To Do                           | In progress (the epic itself) | Future                  | **Striped** gray and blue (situation 3)                                 |
| 4   | Epic In Progress, Oct 1 – Mar 1; story "Payment form" open, due Nov 30        | In progress                   | Current                 | **Solid**                                                               |
| 4   | …story "Payment form"                                                         | In progress                   | Past                    | **Striped** green and blue                                              |
| 5   | Epic "Mobile login" **Done**, Oct 1 – Nov 15; one story still In Progress     | In progress (the open story)  | Past                    | **Striped** green and blue (situation 1)                                |
| 5   | …initiative "Q4 Auth" above it, Oct 1 – Jan 31                                | In progress                   | Current                 | Solid                                                                   |
| 6   | Epic In Progress + blocked, Oct 1 – Nov 30                                    | In progress                   | Past                    | **Solid red** (Blocked wins)                                            |
| 7   | Story In Progress, Jan 5 – Feb 15, status Ahead                               | In progress                   | Future                  | **Striped** teal and blue                                               |
| 9   | Epic "Mobile login" **Done**, Nov 1 – Jan 31; one story still In Progress     | In progress (the open story)  | Current                 | **Solid blue** (today's code: solid green)                              |
| 10  | Epic "Search revamp" To Do, Feb 1 – Apr 30; one story already Done, one To Do | In progress (a story is Done) | Future                  | **Striped** gray and blue (situation 3)                                 |
| 11  | Epic "Dark mode" To Do, all stories Done                                      | In progress                   | Past / Current / Future | **Striped** green and blue / **solid blue** / **striped** gray and blue |

Breakdown lanes, for epic "Reporting" (In Progress):

| #   | Lane                                                               | Work state  | Date state | Result                                   |
| --- | ------------------------------------------------------------------ | ----------- | ---------- | ---------------------------------------- |
| 8a  | Dev, Oct 1 – Nov 30, all stories Done                              | Done        | Past       | Solid                                    |
| 8a  | QA, Dec 1 – Mar 1, a story In Progress                             | In progress | Current    | Solid                                    |
| 8b  | Dev, Oct 1 – Nov 30, one story still In Progress                   | In progress | Past       | **Striped** green and blue               |
| 8c  | Every lane in the past and all stories Done, epic left In Progress | Done        | Past       | Solid (the normal view stripes the epic) |

## Design

### 1. Work state rollup (new rollup step)

New module `src/jira/rollup/work-state/work-state.ts`, modeled on `blocked-status-issues.ts`:

```ts
export type WorkState = 'done' | 'notstarted' | 'inprogress';

export type WorkStateRollup = {
  state: WorkState;
  /** Issues (self and descendants) that aren't Done, for the situation 1 tooltip list. */
  openIssueKeys: string[];
  /** Issues (self and descendants) that are In Progress or Done, for the situation 3 tooltip list. */
  startedIssueKeys: string[];
};

export type WithWorkState = { workState: WorkStateRollup | null };

/** Pure: own status category → 'done' | 'notstarted' | 'inprogress'. null/unknown → 'notstarted'. */
export function getOwnWorkState(statusCategory: string | null | undefined): WorkState;

/** Pure: combine own state (null for releases) with children's rollups per the Definitions table. */
export function combineWorkStates(own: WorkState | null, children: WorkStateRollup[]): WorkStateRollup | null;

export function rollupWorkStates(issuesOrReleases, rollupTimingLevelsAndCalculations);
```

- Chain it in `addRollups` after `rollupWarningIssues`. It needs only `statusCategory`.
- `combineWorkStates`: `done` if every input is done; `notstarted` if every input is notstarted;
  otherwise `inprogress`. A release with no children returns `null`.

### 2. Date state and the mismatch on `rollupStatuses.rollup`

New pure helpers in the same module:

```ts
export type DateState = 'past' | 'current' | 'future';
export function getDateState(dates: { start?: Date | null; due?: Date | null }, now = new Date()): DateState | null;

export type MismatchKind = 'past-unfinished' | 'past-not-started' | 'future-started';
/** The lookup table: returns null for every "solid" cell. */
export function getMismatchKind(workState: WorkState | null, dateState: DateState | null): MismatchKind | null;
```

In `calculateStatuses` (`work-status.ts`), **change how Complete is decided** (decision "Complete
color"). Today the first two branches make an issue `complete` when it's Done ("Own status") or when all
its children are Done ("Children are all done, but the parent is not"). Replace both with one branch:
an issue is `complete` only when its **work state is Done**. Anything else falls through to blocked,
warning and `timedStatus` as today. Releases are unchanged (they never took these branches).

Effects:

- A Done epic with open work under it gets its color from its dates (blue while they span today), and
  can now show Blocked or Warning from its children.
- A parent whose children are all Done but which isn't Done itself also gets its color from its dates.

Then add:

```ts
type StatusMismatch = {
  kind: MismatchKind;
  /** Drives the second stripe color: 'inprogress' → blue, 'notstarted' → gray. */
  workState: 'inprogress' | 'notstarted';
  /** openIssueKeys for past-unfinished, startedIssueKeys for future-started, [] for past-not-started. */
  issueKeys: string[];
};

rollup.mismatch?: StatusMismatch;
```

The data is set even on Blocked/Warning items. Rendering keeps those solid.

### 3. Lanes

In `setWorkTypeStatus`, after the lane's status is set:

- lane work state = `combineWorkStates(null, laneIssues.map((i) => i.workState))`, where
  `laneIssues = getIssuesByKeys(lane.issueKeys)`;
- lane date state = `getDateState(lane)`;
- `lane.mismatch` from `getMismatchKind`, unless the lane is blocked.

Lanes don't affect the main bar or the parent.

### 4. Striped styling

Add to `src/css/colors.css`:

```css
.status-mismatch {
  background-image: repeating-linear-gradient(
    135deg,
    var(--mismatch-dates-color) 0 6px,
    var(--mismatch-work-color) 6px 12px
  );
}
.status-mismatch-thin {
  /* 6px lanes and the 16px circle need a tighter pattern to read as stripes */
  background-image: repeating-linear-gradient(
    135deg,
    var(--mismatch-dates-color) 0 3px,
    var(--mismatch-work-color) 3px 6px
  );
}
```

A helper next to `getStatusColorClass` in `src/react/reports/shared/timeline/helpers/status.ts`:

```ts
/** null when the bar should stay solid (no mismatch, or Blocked/Warning). */
export function getMismatchStyle(
  work: { status: string; mismatch?: StatusMismatch },
  { thin }: { thin?: boolean } = {},
): { className: string; style: React.CSSProperties } | null;
```

It sets `--mismatch-dates-color: var(--<status>-color)` and
`--mismatch-work-color: var(--ontrack-color)` (in progress) or `var(--notstarted-color)` (not started).
The bar keeps its normal `color-text-and-bg-*` class underneath, and theme overrides keep working
because only variables are used.

### 5. Gantt rendering

`TimelineBar.tsx`:

- Main bar: apply `getMismatchStyle(rollup)` alongside `getStatusColorClass(rollup.status)`.
- Past-due circle: pass the mismatch through to `StatusCircle` (`variant="past-due"`) and use the thin
  pattern.
- Breakdown lanes: apply `getMismatchStyle(work, { thin: true })`.
- Shadow bars (last period) stay as they are.

### 6. Tooltip

`IssueTooltip.tsx`:

- **Fix the existing bug:** read `statusFrom` (what the status code writes) instead of `statusData`, in
  both the issue-level and per-lane warnings. Update `RollupStatus` in `GanttGrid/types.ts` to match.
- When `rollup.mismatch` is set, show its message and, when `issueKeys` has issues other than this one,
  list them (key and summary, linked; first 10, then "+N more").
- Lane sections show the lane's mismatch message.
- Don't show the `statusFrom` "in the past, but not marked as done" warning when `mismatch` is set,
  since it would duplicate the new message.

| Kind               | Message                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| `past-unfinished`  | `Due {date} has passed, but work isn't finished:` plus the list          |
| `past-not-started` | `Due {date} has passed, but no work has started.`                        |
| `future-started`   | `Not planned to start until {date}, but work has started:` plus the list |

When the item's own status is the cause, lead with it, for example `This epic is marked Done, but 2
stories are still open:` or `This epic is still To Do, but its stories are all Done.`

### 7. Legend

In `StatusKey.tsx`, add an item next to "Unknown dates" with a small striped swatch (complete and
ontrack colors): **Status doesn't match dates**.

## Open questions

Numbered to match [scenarios.html](./scenarios.html), which draws the options. Questions 1 to 4 are
decided: see "Breakdown lane gap", "Complete color", "Done counts as started" and Examples 9 to 11.

5. **A Done epic whose stories are all To Do.** Someone closed the epic, but its stories were never
   started or cancelled. Mapped to "In progress": striped green and blue once its dates are over, solid
   blue while they span today, striped gray and blue if they're in the future. The alternative maps it to
   "Not started" (striped green and gray when past, solid gray when future).
   **Proposal:** keep "In progress". It matches Example 5, and still flags an epic marked Done before it
   was even planned to start. The tooltip states the cause.

## Out of scope

- "Should have started but still To Do" (Not started + Current).
- "Finished early" (Done + Current or Future).
- A rollup-status filter for "Status mismatch".
- Stripes in any report other than the Gantt.
- Group header rows (group by parent/team/project).

## Testing

Unit tests (Vitest), colocated:

- `work-state.test.ts`:
  - `getOwnWorkState` for each status category, including null.
  - `combineWorkStates`: all done, all not started, each kind of mix, release with no children, and the
    `openIssueKeys` / `startedIssueKeys` lists.
  - `getDateState`: past, current, future, missing dates, start after due, and the rounding boundary,
    with a fixed `now`.
  - `getMismatchKind`: every cell of the lookup table.
  - `rollupWorkStates` over a three-level hierarchy (initiative → epic → stories), including Example 5.
- `work-status.test.ts`: `status` is `complete` only when the work state is Done (Example 9 is not
  complete; a Done epic with a blocked story is blocked); `rollup.mismatch` for Examples 1 to 7; set on
  Blocked/Warning too; lane mismatches for Examples 8a to 8c, and none on a blocked lane.
- `status.test.ts`: `getMismatchStyle` returns null for no mismatch, Blocked and Warning; sets the two
  variables for each kind; thin variant.
- `TimelineBar.test.tsx` / `StatusCircle` / `IssueTooltip.test.tsx`: striped bar, striped past-due circle,
  striped lane; message and issue list in the tooltip; the `statusFrom` warning now shows when there's no
  mismatch.

Storybook: a `GanttGrid` story with Examples 1 to 8, in normal and breakdown modes, to check the stripes
read clearly at both sizes.

## Implementation order

1. `work-state.ts` pure helpers and `rollupWorkStates`, with tests; chain into `addRollups`.
2. `rollup.mismatch` and lane `mismatch` in `work-status.ts`, with tests.
3. CSS classes and `getMismatchStyle`, with tests.
4. `TimelineBar` / `StatusCircle` rendering and the Storybook story.
5. Tooltip messages and the `statusFrom` fix.
6. Legend item.
