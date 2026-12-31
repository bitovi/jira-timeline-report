# report-server: custom reports for an agent without git, Node or Vite

A local prototype. The server runs the SDK, the builds and the preview; the agent only writes one file and uploads it with
`curl`. It uses [report-sdk](../report-sdk/README.md) and the app's own sandbox as they are.

## Run it

Put this folder at `packages/report-server` in a `jira-timeline-report` checkout that has `packages/report-sdk`. You need
Node 22, and `npm install` run once in the checkout. It adds no packages and changes no other files.

```bash
cd packages/report-server
npm start            # http://localhost:5180, or PORT=5190 npm start
```

Then open your agent in an **empty folder outside this checkout** and say:

> Go to http://localhost:5180 and get me started with a report that shows epics behind schedule.

It must be able to run commands and reach localhost. Open the link it gives you, then ask for changes; the page reloads
by itself. To carry on later, open the same folder: `project.json` in it holds the report's key.

## Real Jira data

1. `cp .env.example .env.local`, fill it in and restart. A scoped token needs `read:jira-work`.
2. In the preview, type the six-digit code from the server's terminal and select **Sign in**.
3. Select **Use my Jira access**, once per report. Until then it shows sample data and its agent can't publish.

The code stands in for signing in to Jira. Everyone who has it sees data as the token's owner. The report's `jql` then
decides which issues load.

## Publishing

Tell your agent "publish it". The server creates or updates the saved report in the site's Reports space and attaches
`report.html` and `report.zip`, with report-sdk's own publish code, as the token's owner.

- The token needs `write:jira-work`, and you must have selected **Use my Jira access** in the report's preview.
- If it can't find the Reports space, set `REPORTS_PROJECT` and `REPORTS_ISSUE_TYPE` in `.env.local` and restart.
- An agent's key can publish only its own report, and can't choose where.

## What an agent can and can't do

- With a report's key: read and replace its code, change its name, JQL and fields, list field
  **names**, read the errors it gave on sample data, and publish it once you've agreed to that in the preview.
- It never gets errors from live data: the report writes their text, so they could contain issues.
- It can't get live issues from the server without your code. On one machine it could still read `.env.local` or the
  terminal, so for a real test run the agent on another machine or in a VM, through an SSH tunnel:
  `ssh -N -L 5180:localhost:5180 <this machine>`.
- Reports are one TypeScript file. Imports are refused, because the bundler would resolve them against this server's
  files. So no React or npm packages yet.

## Not in the prototype

Jira OAuth, user accounts, rate limits, expiry and build containers. **Don't expose it to a network**:
it answers only on localhost for that reason. Reports are kept in `.data/`; delete that folder to clear them.

## Tests

`npx vitest run packages/report-server` in the checkout runs the real server on a free port. `REPORT_SERVER_DATA` and
`REPORT_SERVER_ENV` point it at another data folder and settings file.

## Files

| File           | What it does                                                 |
| -------------- | ------------------------------------------------------------ |
| `agent.md`     | The instructions an agent gets. Change this to steer agents. |
| `server.ts`    | Routes, the sign-in code and live reload                     |
| `projects.ts`  | Stores reports, checks keys, checks, builds and publishes    |
| `typecheck.ts` | Type-checks an upload against the SDK's types                |
| `jira-data.ts` | Sample or live issues, through report-sdk                    |
| `page/`        | The home page and the preview                                |
