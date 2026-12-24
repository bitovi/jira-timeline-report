# report-sdk: write a Status Reports custom report locally

The author harness for **worker custom reports** (spec/045). Design and decisions:
[author-harness.md](../../spec/045-vibe-coded-reports/author-harness.md). What a report can do:
[docs/custom-reports-worker.md](../../docs/custom-reports-worker.md).

Not an npm package yet: it runs on this repository's `node_modules` (`npm install` here first, Node 22) and imports the
app's own source, so the dev page, the data and the saved report are produced by the same code as the app.

## Start a report

```bash
node_modules/.bin/tsx packages/report-sdk/bin/report-sdk.ts new ~/reports/my-report
cd ~/reports/my-report
cp .env.local.example .env.local    # optional: live data and publishing
npm run dev                          # http://127.0.0.1:5180
```

`new` copies [template/](./template) and points its npm scripts at this checkout. The template has a starter report
(`src/report.ts`), types for the injected `reportSdk`, a `CLAUDE.md`, the `building-custom-reports` skill and Claude Code
hooks that run the check.

## Change a published report

`publish` attaches the report's source, `report.zip`, beside `report.html`. The HTML is minified, so change the source:

1. On the report's work item, download the newest `report.zip`. Don't unzip it.
2. Unpack it into a new folder, with this checkout's SDK, skill and hooks:

   ```bash
   node_modules/.bin/tsx packages/report-sdk/bin/report-sdk.ts new ~/reports/their-report --from ~/Downloads/report.zip
   ```

3. Read the code, then work on it like any report. `publish` updates the same report. For a separate one, remove
   `reportId` and `reportSite` from `report.config.json` and change its `name` first.

**What's in the zip:** `report.config.json`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md`, `src/`,
and any other file in the folder that the report imports. Everyone who can see the work item can download it. `publish`
lists the files, names what it left out, and stops if one contains the API token, or if the
report imports a hidden file or uses a `*.env`, `*.pem` or `*.key` file. Hidden files (`.env.local`,
`.claude/`) and `CLAUDE.md` never go in.

**A downloaded zip is someone else's code.** `new --from` ignores any Claude Code settings, `CLAUDE.md`, hidden files and
npm install scripts in it, and uses the template's. Its source still runs when you use it, so read it first.

Reports published before `report.zip` existed have none until their author publishes again. If two people change a report
at once, the last to publish wins; the older attachments stay on the work item.

## Commands (in the report's folder)

| npm script        | What it does                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`     | A page that frames the report with the app's own `report-frame.html` and `mountWorkerFrame`. Saving reloads it.         |
| `npm run check`   | The static check (`--json` for tools). Exit 1 on errors.                                                                |
| `npm run build`   | `dist/report.html`; refuses on check errors.                                                                            |
| `npm run publish` | Build and check, then create or update the saved report in the Reports space and attach `report.html` and `report.zip`. |

## report.config.json

```json
{
  "name": "Checkpoint Readiness",
  "jql": "project = IMP AND type = Initiative",
  "loadChildren": true,
  "fields": ["Tech Lead"],
  "reportId": "written by the first publish",
  "reportSite": "written by the first publish"
}
```

`publish` looks up the Reports space the web app uses on `JIRA_SITE` (Settings → Storage). The Jira (Forge) app keeps its
own copy of that setting, which a token can't read. If the site only uses the Jira app, add
`"space": { "project": "<KEY>", "issueType": "<type>" }`. `publish` warns if that isn't the space the web app uses.

`reportId` belongs to `reportSite`: `publish` refuses if `JIRA_SITE` is a different site.

## The token

`.env.local` in the report's folder: `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_API_TOKEN`. Only the harness's Node process reads
it; the dev page gets issues from its own server and never sees the token. Scoped tokens (`read:jira-work`, plus
`write:jira-work` to publish) go through `api.atlassian.com/ex/jira/<cloudId>`; classic tokens use the site.

## The dev server's safety

It binds to 127.0.0.1 only and turns CORS off. It refuses any Host other than `localhost` or `127.0.0.1`, which stops
DNS rebinding. It serves only the dev page, the app's `src/` and `node_modules`, and refuses the `?raw`/`?import` tricks
that Vite 5.4.2 lets through (CVE-2025-24010, CVE-2025-30208). The repo should still upgrade Vite: the app's own dev
server (`vite.config.ts`, host `0.0.0.0`) has the same exposure.

## Data, compared with the app

- Issues come from the app's loader (`createJiraHelpers` → `fetchAllJiraIssues…UsingNamedFields`), keyed by display
  name. The fields are the app's `CORE_FIELDS` plus the ones the site's Teams settings use, plus `fields` from the config.
- The context and `data.rolledUp` are built by the app's own code, with the site's saved theme and team settings. Timing
  settings are the app's defaults: a report's own are part of its saved report.
- Saved settings are read from the web app's configuration work item. The Jira (Forge) app keeps its own copy, which a
  token can't read; then the page uses the defaults and says the numbers can differ.
- Without a token: the app's own `bitovi-training` sample, with its dates moved to today.

## Layout

```
bin/report-sdk.ts       the CLI
src/check.ts            static check (acorn); src/check.test.ts
src/build.ts            bundle → report.html (shared with scripts/custom-reports/build-worker-report.mjs), then check
src/dev.ts, dev-page/   the dev server and page
src/new.ts              a new folder, from the template or a report.zip
src/source.ts           what goes into report.zip, and what may come out of it
src/jira.ts             token auth, loading issues, uploading report.html and report.zip
src/publish.ts          saved report through src/jira/reports/backend/space.ts, then upload
src/reports-space.ts    the site's Reports space, and the check that reportId is on this site
src/settings.ts         theme, team settings, and the context and rolled-up data built from them
src/sample-data.ts      sample issues
template/               what `new` copies
```
