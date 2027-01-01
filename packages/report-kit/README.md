# report-kit: custom reports without a build or a server

An agent edits one `report.html`. The browser runs it with sample data straight from disk, then the web app runs it with
the user's own Jira data and publishes it. Nothing is uploaded to or saved on a server of ours.

## Try it

1. In this checkout: `npm run dev`. Sign-in needs the values in `.env`.
2. Open an agent in an **empty folder outside this checkout** and say:

   > Go to http://localhost:5173/report-kit/agent.md and get me started with a report that shows epics behind schedule.

3. Open the `report.html` it makes. It redraws about 2 seconds after each save.
4. Select **Open with my Jira data**, and sign in if asked. If you had to sign in and the tab says to open it from your
   report file, select the button again.
5. Ask for changes; both tabs follow. **Publish** creates a work item in the site's Reports space (Settings → Storage) and
   attaches `report.html`. Publishing again updates it.

`npm run dev` must keep running: `report.html` loads the preview from it.

## How it works

- `report.html` holds the report's settings and code as text, and loads `shell.js`. It is also the file that gets
  published: the app reads the declaration and the code, and ignores the rest.
- A local page can't read its own file, so it reloads itself once a second in a hidden frame, which reports what the file
  says now.
- The app tab asks the local page for new versions with `postMessage`. Jira tokens and issues stay in the app tab.

| File                                          | What it does                                                |
| --------------------------------------------- | ----------------------------------------------------------- |
| `agent.md`                                    | The instructions an agent gets                              |
| `report.html`                                 | The starter                                                 |
| `shell.ts`, `preview.ts`                      | What `report.html` loads: watches the file, draws it        |
| `sample.ts`                                   | Sample data                                                 |
| `../../vite-plugin-report-kit.ts`             | Bundles and serves these from the dev server (**dev only**) |
| `../../src/report-sdk/draft/`                 | The file format, the messages and publishing                |
| `../../src/react/reports/CustomReport/draft/` | The app's side: `?draft=1` and the Publish bar              |

## Not done yet

- A real publish. [APPROACHES.md](./APPROACHES.md) says why real data is shown this way, and what else we considered.
- The security fixes in [RISK.md](./RISK.md). Read it before deploying.
- Hosting: nothing here is in the production build.
- The Jira (Forge) app, TypeScript, React and npm packages.
