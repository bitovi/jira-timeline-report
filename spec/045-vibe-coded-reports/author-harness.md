# Author harness for worker custom reports (spec/045 Phase 2)

Status: **draft for a veto** (18 Dec 2026, Mike). Built on the assumptions marked 🟡; each is reversible.

## Goal

A person, or their coding agent, writes a worker custom report on their laptop against real Jira data. They check it,
build it and publish it to a saved report, with no copy-pasting into Jira and no way to drift from what the app runs.
Good enough for an internal author first; an npm package later ([npm-package.md](./npm-package.md)).

## Shape

| Piece            | Where                                           | Notes                                                                                                                                                         |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI `report-sdk` | `packages/report-sdk/` in this repo             | 🟡 Not an npm workspace yet. Runs on the repo's own `node_modules` with `tsx`, and imports the app's source directly. Bundling it into a package comes later. |
| Template         | `packages/report-sdk/template/`                 | `report-sdk new <dir>` copies it and points its npm scripts at this checkout.                                                                                 |
| Package name     | placeholder `@bitovi/status-reports-report-sdk` | ❓ Justin.                                                                                                                                                    |

Same code as production, by construction:

- **Frame:** `dev` serves the real `report-frame.html` (`vite-plugin-report-frame.ts`) and mounts it with the app's own
  `mountWorkerFrame`. Same sandbox, same CSP, same renderer, same SDK.
- **Data:** issues come from the app's own loader (`createJiraHelpers` →
  `fetchAllJiraIssues…UsingNamedFields`), so the field names are the same display names as in production.
- **File:** `build` writes the same single-file `report.html` (bridge-2 declaration plus `#report-worker`) as
  `scripts/custom-reports/build-worker-report.mjs`, through one shared function.
- **Storage:** `publish` writes the work item through `createSpaceReportsBackend`, the app's own serializer.

## Commands

| Command                                    | Does                                                                                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report-sdk new <dir>`                     | Copies the template.                                                                                                                                                                                                                                      |
| `report-sdk new <dir> --from <report.zip>` | Unpacks a published report's source to change it (added 22 Dec 2026).                                                                                                                                                                                     |
| `report-sdk dev [dir]`                     | Opens a Vite page that frames the report like the app does. On every save it rebuilds the report, runs `check` and reloads. Live data with a token, otherwise the bundled `bitovi-training` sample. Shows check findings, frame errors and drop warnings. |
| `report-sdk check [dir]`                   | The static check (decision D3) on the built code; exit 1 on errors. `--json` gives machine output for hooks.                                                                                                                                              |
| `report-sdk build [dir]`                   | Bundles the entry into `dist/report.html`, runs `check`, and refuses on errors.                                                                                                                                                                           |
| `report-sdk publish [dir]`                 | `build`, then creates or updates the saved report in the Reports space and uploads `report.html` as a new attachment (newest wins), with its source as `report.zip`. It writes the report id back to `report.config.json` and prints the links.           |

`report.config.json` (in the report's folder):
`{ name, jql, loadChildren?, fields?, space?: { project, issueType }, reportId?, reportSite? }`. `publish` looks up the
Reports space from the web app's settings on the site; `space` overrides it, and is needed on a site that only uses the
Jira app. It refuses to publish a `reportId` to a site other than its `reportSite`.

## Token handling (decision D1)

- `.env.local` in the report folder (gitignored by the template) holds `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN`.
  It is read only by the Node side.
- Works with **scoped** tokens (`read:jira-work`, `write:jira-work`) and classic ones: it tries the site URL, then
  `api.atlassian.com/ex/jira/<cloudId>`, finding the cloud id from the site's public `/_edge/tenant_info`.
- The token never reaches the browser. The dev page asks its own dev server for `/__issues`, and the server calls
  Jira.
- No token: sample data, and `publish` refuses.

## The source zip (22 Dec 2026)

`report.html` can't be edited: it's minified, with no types, comments or separate files. So `publish` attaches the source
as `report.zip`, until reports have a repository of their own.

- **Going in:** a fixed list of files, not the whole folder, because everyone who can see the work item can download it.
  `package.json` loses the author's local paths. `publish` stops if a file contains the token, or if a
  hidden, `*.env`, `*.pem` or `*.key` file is imported or in the list.
- **Coming out:** anyone who can attach files can plant a zip, and Claude Code hooks and npm install scripts run by
  themselves. `new --from` drops those, `CLAUDE.md` and hidden files, and refuses paths outside the folder.
- **Together:** both files go up in one request, after `reportId` is saved, so the newest pair match and a download
  updates the same report.
- **Old attachments stay.** Deleting works with `write:jira-work`, but most people may delete only their own, and the old
  ones are the only way back to an earlier version.

## The static check (decision D3)

`acorn` AST over the built worker code, plus the HTML around it. It is a guardrail for honest mistakes, **not** the
security boundary: the sandbox is.

- **Errors:** bad declaration or structure; network APIs; nested workers; `eval`, `new Function`, string timers,
  `import()`; computed access on `self`/`globalThis`.
- **Warnings:** non-Jira `http(s)` URLs; `on*` attributes, `javascript:`, `<svg>`, `<iframe>` and remote images in
  strings; `100vh`.
- **Bundled libraries:** a known library such as React makes noise. The check reads the bundle's module list and
  reports findings only for the author's own files. It names each package it skipped, so nothing is hidden.

## Agent support

- Template `.claude/settings.json`:
  - a `PostToolUse` hook on `Write|Edit` runs `check --json` and feeds findings back (exit 2);
  - a `PreToolUse` hook on `Bash` matching `publish` runs `check` and blocks on errors.
- Template `CLAUDE.md` and a `building-custom-reports` skill: the flow, the data contract, what's blocked. They link to
  `docs/custom-reports-worker.md` as the source of truth.

## Not in v1

- An npm package (proposal: [npm-package.md](./npm-package.md)), and Python.
- Saved Timing settings in `dev` (it uses the app's defaults). Team settings, theme and rolled-up data were added on 21
  Dec: [rolled-up-data.md](./rolled-up-data.md).
- The app re-running `check` on open.
- Write capabilities (design note D3).
