# Planning tags: months, increments, and week rounding — design

**Date:** 2026-12-31
**Status:** Draft, awaiting review

## Problem

`POST /tag-to-dates` ([2026-08-06 design](./2026-08-06-tag-to-dates-design.md)) lets a Jira Automation
rule turn a PI-planning label such as `27.Q1.T1` into an issue's Start date or Due date. It only
understands quarters and half-quarters, and it only returns fixed calendar dates (Jan 1, Feb 15,
Apr 1, …) that fall on any weekday.

Teams planning PIs ask for two things it can't do:

1. **Month labels** — `27.Jan` for work planned by month.
2. **Dates that line up with their sprint cadence** — work should start on the first day of a sprint,
   and many teams plan in fixed-length increments (most often 4 weeks) that don't line up with months
   or quarters at all.

## Goals

- Month tags: `27.Jan` (and `27.M1`).
- Increment tags: `27.PI1` … `27.PIn`, fixed-length increments that restart each year. 4 weeks by
  default; other lengths configurable.
- Opt-in week rounding: a rule can ask for every boundary to land on a chosen weekday.
- No change to any existing response unless a rule opts in.

## Non-goals

- Changing the UI's `roundDate` in `src/utils/date/round.js`, or wiring tags into report rendering.
- Storing calendar settings anywhere. Every setting arrives in the request.
- Everything under [Future enhancements](#future-enhancements).

## Decisions

| Decision                       | Choice                                                                           | Rationale                                                                                                                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Month syntax                   | Accept `27.Jan`, `27.January`, `27.M1`, `27.M01`; document `27.Jan` as preferred | Forgiving to callers. Documenting one spelling limits label splitting (JQL and report grouping treat `27.Jan` and `27.M1` as different labels). Names stay unambiguous if fiscal years arrive later; `M1` does not. |
| Half-year tags (`27.H1`)       | Not added                                                                        | No demand.                                                                                                                                                                                                          |
| Increment model                | Numbered increments that restart each year (`27.PI5`)                            | Back-to-back, sprint-aligned once rounded, and needs no anchor date. A single count running across years ("increment 21") was rejected as unreadable.                                                               |
| Increment tag letters          | `PI` only                                                                        | The word PI-planning users already say. Accepting `P` as well would split labels.                                                                                                                                   |
| Increment length               | `increment: { weeks }`, default 4                                                | Length defines what a `PI` tag _means_, so it lives outside `round`. Defaulting keeps `PI` tags usable with no settings.                                                                                            |
| Leftover days at year end      | Always absorbed by the last increment                                            | Nobody works the holidays, so the last increment of the year should be the longest. No setting.                                                                                                                     |
| Week rounding                  | Opt-in `round` object                                                            | Absent means today's fixed calendar dates. Groups the settings, and leaves room for `round.to: "sprint"`.                                                                                                           |
| `round.weekday`                | Required, no default                                                             | The rule states which day sprints start; nobody gets a silent Monday. Sprints often start Tue/Wed, so any day is allowed.                                                                                           |
| `round.direction`              | `after` (default), `before`, `nearest`                                           | `after` — "the first Monday of the period" — is the easiest to explain. `nearest` moves dates least over a year.                                                                                                    |
| End dates                      | Day before the next period's rounded start; optional `round.endWeekday`          | Periods tile with no gaps or overlaps. `endWeekday` gives Friday Due dates for teams that want them.                                                                                                                |
| `PI` tags without `round`      | Allowed                                                                          | Keeps one rule for every tag: no `round`, fixed calendar dates.                                                                                                                                                     |
| Bad `round` / `increment`      | 400, listing every problem                                                       | A rule that silently doesn't round is worse than one that fails loudly.                                                                                                                                             |
| `/dates-to-half-quarter-dates` | Accepts the same `round`                                                         | A rule that normalizes hand-entered dates should land on the same boundaries as one that reads tags.                                                                                                                |

## Tag grammar

The year can have 2 or 4 digits (`27` → 2027, `2027` → 2027). Anything may precede the year, as
today (`my-tag-27.Jan`, `FY27.PI3`). The tag must end the label.

| Type                           | Forms                                       | Period                            |
| ------------------------------ | ------------------------------------------- | --------------------------------- |
| Quarter / half-quarter (today) | `27.Q1`, `27.Q1.T2`                         | Unchanged.                        |
| Month (new)                    | `27.Jan`, `27.January`, `27.M1`, `27.M01`   | 1st of the month to the last day. |
| Increment (new)                | `27.PI1`, `27.PI01`, up to the year's count | See [Increments](#increments).    |

- Month names: three-letter abbreviations and full English names, case-insensitive.
- `Q`, `T`, `M`, `PI` stay uppercase, matching today's `Q`.
- Out-of-range numbers (`27.M13`, `27.M0`, `27.PI0`, `27.PI14` at 4 weeks) aren't tags. Like any
  other non-tag label, they are ignored; a request with nothing else valid gets today's "no valid tag" 400.

## Increments

With `increment.weeks = N` (default 4):

- The year has `count = floor(52 / N)` increments. 4 weeks → 13; 6 → 8; 10 → 5; 2 → 26.
- `PI1` starts on Jan 1 — or, with `round`, on Jan 1 moved to the weekday.
- `PIk` starts `(k − 1) × N` weeks after `PI1`.
- Every increment except the last ends the day before the next one starts.
- The last increment ends the day before next year's `PI1`. It absorbs the leftover days, so it is
  always the longest.

Because every increment boundary in a year is a whole number of weeks from `PI1`, they all share a
weekday. `round` therefore moves every boundary in a year by the same amount. No special case.

2027, 4 weeks, no `round` (Jan 1 2027 is a Friday):

| PI1   | PI2    | …   | PI12  | PI13           |
| ----- | ------ | --- | ----- | -------------- |
| Jan 1 | Jan 29 | …   | Nov 5 | Dec 3 – Dec 31 |

2027, 4 weeks, `round: { to: "week", weekday: "monday" }`:

| PI1   | PI2   | PI3   | PI4    | PI5    | PI6    | PI7    | PI8    | PI9    | PI10   | PI11   | PI12  | PI13          |
| ----- | ----- | ----- | ------ | ------ | ------ | ------ | ------ | ------ | ------ | ------ | ----- | ------------- |
| Jan 4 | Feb 1 | Mar 1 | Mar 29 | Apr 26 | May 24 | Jun 21 | Jul 19 | Aug 16 | Sep 13 | Oct 11 | Nov 8 | Dec 6 – Jan 2 |

Leftover examples, Monday `after`:

- `29.PI13` (4 weeks) → Mon Dec 3 2029 – Sun Jan 6 2030, **5 weeks**. Jan 1 2030 is a Tuesday, so
  2030's `PI1` moves to Jan 7.
- `27.PI8` (6 weeks) → Mon Oct 25 2027 – Sun Jan 2 2028, **10 weeks**.
- `27.PI5` (10 weeks) → Mon Oct 11 2027 – Sun Jan 2 2028, **12 weeks**.

## Request

```json
{
  "startTag": "{{issue.labels}}",
  "increment": { "weeks": 4 },
  "round": { "to": "week", "weekday": "monday", "direction": "after", "endWeekday": "friday" }
}
```

| Field               | Required                       | Values                                     | Default   |
| ------------------- | ------------------------------ | ------------------------------------------ | --------- |
| `startTag`/`endTag` | exactly one, as today          | a tag, a comma-separated list, or an array | —         |
| `increment`         | no                             | object                                     | absent    |
| `increment.weeks`   | yes, if `increment` is present | integer 1–26                               | —         |
| `round`             | no                             | object                                     | absent    |
| `round.to`          | yes, if `round` is present     | `"week"`                                   | —         |
| `round.weekday`     | yes, if `round` is present     | `"monday"` … `"sunday"`, case-insensitive  | —         |
| `round.direction`   | no                             | `"after"`, `"before"`, `"nearest"`         | `"after"` |
| `round.endWeekday`  | no                             | `"monday"` … `"sunday"`, case-insensitive  | absent    |

When `increment` is absent, `PI` tags use 4 weeks. `increment` has no effect on other tag types.

The response is unchanged: `{ isoDate, isoDay }`, UTC midnight.

## How a date is computed

One path for every tag type:

1. **Parse** each candidate into a period: `start` and `nextStart` (the next period's start), both
   UTC midnight. `nextStart` is always the unrounded start of the following period: the next
   half-quarter, quarter, month, or increment (next year's Jan 1 for the last increment).
2. **Round** (only if `round` is present): move `start` and `nextStart` to `round.weekday` in
   `round.direction`.
   - `after`: the weekday on or after the date.
   - `before`: the weekday on or before the date.
   - `nearest`: whichever is closer; a tie can't happen (the two candidates are 0–6 days apart and
     sum to 7).
3. **Pick** the date:
   - start date = rounded `start`;
   - end date = rounded `nextStart` − 1 day. If `round.endWeekday` is set, step back to the last
     `endWeekday` on or before that day.
4. **Combine** candidates as today: earliest start, or latest end. Rounding never reorders dates, so
   rounding before combining gives the same answer as after.

Examples (Monday):

| Tag        | `direction` | Start           | End                                                    |
| ---------- | ----------- | --------------- | ------------------------------------------------------ |
| `27.Q1.T1` | `after`     | Mon Jan 4 2027  | Sun Feb 14 2027                                        |
| `27.Q1`    | `after`     | Mon Jan 4 2027  | Sun Apr 4 2027 (Fri Apr 2 with `endWeekday: "friday"`) |
| `27.Apr`   | `after`     | Mon Apr 5 2027  | Sun May 2 2027                                         |
| `27.Apr`   | no `round`  | Thu Apr 1 2027  | Fri Apr 30 2027                                        |
| `26.Q1`    | `nearest`   | Mon Dec 29 2025 | Sun Mar 29 2026                                        |
| `26.PI1`   | `nearest`   | Mon Dec 29 2025 | Sun Jan 25 2026                                        |
| `27.PI2`   | `after`     | Mon Feb 1 2027  | Fri Feb 26 2027 with `endWeekday: "friday"`            |

With `nearest` or `before`, a period can start in the previous year, and with `after` an end can spill
a few days into the next period. Both are intended: boundaries follow the weekday, not the calendar.

## Errors

`/tag-to-dates` keeps its `{ errors: [string] }` shape and lists every problem in one response:

| Condition                                        | Message                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| both / neither tag field                         | unchanged                                                                          |
| `round` present but not an object                | `round must be an object.`                                                         |
| `round.to` missing or not `"week"`               | `round.to must be "week".`                                                         |
| `round.weekday` missing or invalid               | `round.weekday must be a day of the week, e.g. "monday".`                          |
| `round.direction` invalid                        | `round.direction must be "after", "before", or "nearest".`                         |
| `round.endWeekday` invalid                       | `round.endWeekday must be a day of the week, e.g. "friday".`                       |
| `increment` present but not an object            | `increment must be an object.`                                                     |
| `increment.weeks` missing or not an integer 1–26 | `increment.weeks must be a whole number from 1 to 26.`                             |
| no valid tag                                     | `No valid planning tag found in startTag.` (or `endTag`) — replaces "half-quarter" |

The tag-field checks (both / neither) and every `round` / `increment` check run together, and all
failures are returned in one `errors` array. Only if all of those pass are the tags parsed; "no valid
tag" is then the sole possible error. So a broken `round` fails even when the tags are fine.

## `/dates-to-half-quarter-dates`

Accepts the same optional `round` object. Without it, output is unchanged.

With it:

- `roundedStartDate`: rounded to the nearest half-quarter start as today, then moved to the weekday.
- `roundedDueDate`: rounded to the half-quarter end as today. The day after that end is the next
  half-quarter's start; move it to the weekday and step back one day (then to `endWeekday`, if set).
- The existing guard that fixes an inverted start/due pair runs last, on the rounded values, and
  uses the same rounding.

Validation reuses the same checks. This endpoint keeps its own `{ error: string }` shape, so multiple
problems are joined with `"; "`. `increment` is not accepted here; it only affects tags.

## Code layout

```
src/utils/date/planning-tags.js        NEW  parse any tag → { start, nextStart }; tagsToDate (moved here)
src/utils/date/planning-tags.test.ts   NEW  vitest
src/utils/date/week-round.js           NEW  roundToWeekday(date, weekday, direction), UTC only
src/utils/date/week-round.test.ts      NEW  vitest
src/utils/date/half-quarters.js        MOD  keeps HALF_QUARTERS, parseHalfQuarterTag, rounding;
                                            tagsToDate moves to planning-tags.js and is re-exported
                                            here so existing imports keep working
server/request-options.js              NEW  validate + normalize `round` and `increment` → { options, errors }
server/request-options.test.js         NEW  vitest
server/tag-to-dates.js                 MOD  read options, pass to tagsToDate
server/dates-to-half-quarter-dates.js  MOD  read `round`, apply after half-quarter rounding
server/*.test.js                       MOD  new cases + no-options regression
```

All new modules are plain ESM `.js`, because `node server/server.js` imports them with no build step
(the same reason `half-quarters.js` is `.js`). Dates are built with `Date.UTC` and weekdays read with
`getUTCDay`, so output never depends on the server's timezone.

`planning-tags.js` owns one parser per tag type, each returning `{ start, nextStart }` or `null`. The
existing half-quarter parser is reused, not rewritten. `tagsToDate(input, { isEndDate, round,
increment })` keeps its current signature; the new options are optional.

## Testing

Vitest, colocated; all assertions on exact ISO day strings.

- **Parsing:** every accepted month and `PI` form; case-insensitivity of month names; prefixes;
  2- and 4-digit years; rejected forms (`M13`, `M0`, `PI0`, `PI14` at 4 weeks, `PI9` at 6 weeks,
  `P3`).
- **Increments:** the 2027 tables above; `29.PI13` is 5 weeks; `27.PI8` at 6 weeks is 10 weeks;
  `weeks: 2` gives 26 increments.
- **Rounding:** each `direction` on a date that is already the weekday (no change) and on one that
  isn't; `nearest` crossing a year boundary (`26.Q1` → Dec 29 2025); `endWeekday`.
- **Lists:** mixed tag types (`27.Q1, 27.PI5`) with `round`.
- **Validation:** each error row, and several errors reported together.
- **Regression:** the existing `half-quarters.test.ts` and both handler test files pass unchanged,
  proving no-option output is identical.

## Documentation

Update the Confluence page for `POST /tag-to-dates`
(<https://wiki.at.bitovi.com/wiki/spaces/StatusReportsForJira/pages/2485518357/POST+tag-to-dates>):

- New tag types, with `27.Jan` shown as the preferred month spelling.
- `increment` and `round`, with the 4-week Monday example as the lead example.
- The 2027 table, and a note that the last increment of the year is the longest.

And the page for `/dates-to-half-quarter-dates`: the optional `round` object.

## Future enhancements

Ideas considered during design and deliberately left out. Each fits the request shape without breaking
it.

- **Fiscal years.** A `calendar: { fiscalYearStart: "july", yearNamedFor: "end" }` object moves the
  start of the year for every tag type. The naming convention must be explicit — Microsoft and the US
  federal government name a fiscal year by the year it ends, others by the year it starts.
- **Sprint-grid rounding.** `round: { to: "sprint", anchor: "2027-01-06", weeks: 2 }` moves boundaries
  to a continuous cadence that doesn't restart each year. For teams whose sprints run across year
  boundaries. Fragile: it breaks whenever a team changes cadence.
- **Other leftover handling for increments.** `increment.remainder`:
  - `gap` — every increment is exactly N weeks, and the leftover belongs to no tag;
  - `extra` — the leftover becomes one short final increment.
- **Month increments with buffer weeks.** `round.length: "4w"` on month tags: each month's increment
  is the 4 weeks from its first chosen weekday, leaving 4–5 unlabeled buffer weeks a year, similar to
  SAFe's Innovation and Planning iteration.
- **ISO week tags.** `27.W14`. Common in Europe, manufacturing, and retail. ISO years don't match
  calendar years, so Dec 29–31 can fall in week 1.
- **4-4-5 / 52–53-week calendars.** Retail and accounting calendars with 13-week quarters split 4-4-5.
- **Half-year tags.** `27.H1`, `27.H2`.
- **Align to actual Jira sprints.** Move dates to real sprint start dates from a board. Needs Jira
  credentials, which this unauthenticated endpoint doesn't have.
- **Settings stored per Jira site.** Set `round`/`increment` once instead of in every rule. Needs
  authentication and site identity.
- **Non-English month names.**
