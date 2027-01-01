# Writing a custom report

A **custom report** is a saved report in Status Reports whose view is your own code: a single `report.html` attached to
the saved report's work item. Status Reports loads the report's issues (its JQL, as in any report) and hands them to
your code, which draws whatever you need: a scorecard, a checklist, a table no built-in report has. It works in the
web app and in the Jira app (Forge).

Your code runs in a **sandbox**: a Web Worker with no network, inside a sandboxed frame. It can read the issues it's
given and draw HTML. It can't call Jira or any other server, can't see the app or the user's login, and can't change
anything. The rules, the source of truth: [custom-reports-worker.md](./custom-reports-worker.md).

## Before you start

- **Turn on the feature:** Status Reports → Settings → Features → **Custom**. This adds "Custom" to the Report type
  menu. A saved custom report opens without it.
- **Use a Reports space:** Settings → Storage. Each saved report becomes a work item there, and that's where
  `report.html` is attached.
- **For live data and publishing:** a Jira API token, from https://id.atlassian.com/manage-profile/security/api-tokens.
  Use a scoped token with `read:jira-work`, plus `write:jira-work` to publish, or a classic token.

## The quick way: the author harness

From a checkout of this repository (Node 22, `npm install` once):

```bash
node_modules/.bin/tsx packages/report-sdk/bin/report-sdk.ts new ~/reports/my-report
cd ~/reports/my-report
cp .env.local.example .env.local   # JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN
npm run dev                         # http://127.0.0.1:5180
```

1. **Pick the data.** In `report.config.json`, set the `jql`, `loadChildren`, and any extra `fields` your report reads,
   by their Jira display names. The dev page's header shows how many issues come back.
2. **Write the report** in `src/report.ts`. The page reloads on every save. It uses the same sandboxed frame as the
   app and the same live data, so what you see is what viewers get.
3. **Check:** `npm run check`. It catches network calls, `eval` and the like, with the file and line. It's an early
   warning only; the sandbox is what keeps reports safe.
4. **Publish:** `npm run publish`. It creates the saved report in your site's Reports space the first
   time, and updates it after that. Each publish attaches a new `report.html`; the newest one runs. Its source goes with
   it as `report.zip`, so anyone who can see the work item can read and reuse your code.

The template comes with a `CLAUDE.md`, a `building-custom-reports` skill and hooks, so a coding agent such as Claude
Code follows the same flow and runs the check after every edit. More: [packages/report-sdk](../packages/report-sdk/README.md).

## Without Node or a token: the report kit

One `report.html`, plain JavaScript, no build. It redraws in the browser as you save, then runs on live data in the web
app, where you publish it with a click. Only from a local `npm run dev` for now:
[packages/report-kit](../packages/report-kit/README.md).

## Changing a published report

`report.html` is minified, so don't edit it. Download the newest `report.zip` from the report's work item, then, in a
checkout of this repository:

```bash
node_modules/.bin/tsx packages/report-sdk/bin/report-sdk.ts new ~/reports/their-report --from ~/Downloads/report.zip
```

Open that folder with your coding agent and carry on as above. `npm run publish` updates the same report. For a separate
one, remove `reportId` and `reportSite` from `report.config.json` and change its `name` first. It's someone else's code,
so read it before you run it. More: [Change a published report](../packages/report-sdk/README.md#change-a-published-report).

## What your code gets

```ts
const { root, onIssues } = reportSdk.connectReport(); // provided by the app; don't bundle an SDK
onIssues((issues, context, data) => {
  // issues: each with key and fields by display name, e.g. issue.fields.Summary, issue.fields.Status.name
  // context: { baseUrl, compareTo, roundTo, rollupLevels, teamData, theme, version }
  // data.rolledUp: the same issues with the app's own dates, status and progress, e.g. { key, start, due, status, … }
  root.innerHTML = `<a href="${context.baseUrl}/browse/${issues[0].key}">${issues[0].key}</a>`;
});
```

- For rolled-up dates, status or % complete, use `data.rolledUp` instead of calculating them: it matches the built-in
  reports. Fields: [custom-reports-worker.md](./custom-reports-worker.md#rolled-up-issues).
- `onIssues` runs again whenever the issues or the report's settings change: redraw from what it gives you.
- Plain HTML and CSS, events through `addEventListener`. You can also bundle React 19 or Preact.
- Links to work items on the viewer's Jira site (`${context.baseUrl}/browse/KEY`) open in a new tab. Every other link
  is shown as text.
- No network, no remote images or fonts, no `eval`. Images and icons aren't drawn yet.
- The frame grows to fit your content. Don't use `100vh`, and wrap wide tables in `overflow-x: auto`.

## Without the harness

Build one `report.html` with the declaration and your code
([example](../spec/045-vibe-coded-reports/examples/worker-report/report.html)), then attach it, named exactly
`report.html`, to the saved report's work item in the Reports space. If you attach it through the Atlassian MCP, delete
the old `report.html` first: the MCP renames a second one, and the app then ignores it.

## Examples

- [worker-report](../spec/045-vibe-coded-reports/examples/worker-report/report.html): a filterable issue table in
  plain JavaScript, with no build.
- [checkpoint-readiness](../spec/045-vibe-coded-reports/examples/checkpoint-readiness/): planning-checkpoint
  scorecards, with tests. It's a harness project.
