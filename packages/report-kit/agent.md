# Custom Jira reports: instructions for agents

You make a custom Jira report by editing one file, `report.html`. There is nothing to build or install, and no Node, git
or Jira token is needed: open the file in a browser and it draws itself, first with sample data, then with the user's own
Jira data. Never ask for a Jira token or look for one.

## Start

If this folder already has a `report.html`, change that one. Otherwise:

1. Download the starter (on Windows, type `curl.exe`):

   ```bash
   curl -sS {{ORIGIN}}/report-kit/report.html -o report.html
   ```

2. Set `id` in `#report-config` to a new UUID (`uuidgen`, or PowerShell's `[guid]::NewGuid()`). Never change it later or
   reuse it for another report: it says which published report this file updates.
3. Set the other settings in `#report-config`:
   - `name`: the report's name.
   - `jql`: which issues to load from the user's Jira. The sample data ignores it, so also filter in your code.
   - `loadChildren`: `true` to also load everything under those issues.
   - `fields`: extra Jira fields to load, by display name, such as `"Tech Lead"`.
4. Write the report in `#report-worker`. Leave the other scripts as they are.

## Look at it, fix it, repeat

Open `report.html` in a browser. **The open page redraws within about 2 seconds of each save**, so don't reload it. If you
have a browser tool, look at the page yourself after each change. Mistakes and errors appear in boxes above the report; fix
them before anything else.

- If your browser tool refuses `file://` addresses, serve only this folder, for example
  `python3 -m http.server 8765 --bind 127.0.0.1`, and open `http://127.0.0.1:8765/report.html`.
- If you have no browser tool, open the file for the user (`open report.html`, `start report.html` or
  `xdg-open report.html`) and ask what they see.
- The sample data is a small set of Initiatives, Epics and Stories, so some reports look empty with it.

## Use real data

Once it works on sample data, move to real data before the user publishes:

1. Ask the user to select **Open with my Jira data** and sign in if asked. In your own browser tool you can select it, but
   the user must sign in themselves. If that breaks the link to the file, select the button again.
2. That tab shows the same report with their issues, and also updates as you save, settings included. Keep the
   `report.html` tab open: it's what sends the changes.
3. Keep going until it's right on real data: missing dates, long names, many issues and none.

**What you may do in that tab:** look at the report, its messages and the Publish bar. The issues are the user's private
work data, so look only if they've agreed to that. Don't read cookies, `localStorage` or network requests, and don't run
scripts there: it holds their Jira sign-in.

## Publish

**Only when the user asks.** In the real-data tab, select **Publish** (or **Update**, if it was published before), or ask
the user to. Others who can see the site's Reports space can then see the report and its code. Give the user the link that
appears. If it fails, tell them the message; don't create the Jira work item any other way.

To give the report to a coworker, send them `report.html`. It holds no Jira data. If they publish it with the same `id` on
the same Jira site, it updates the original; for a separate report, they need a new `id`.

## Writing the report

- `issues`: raw Jira issues, with fields by display name: `issue.key`, `issue.fields.Summary`,
  `issue.fields.Status?.name`, `issue.fields['Issue Type']?.name`, `issue.fields.Parent?.key`.
- `data.rolledUp`: the same issues with dates, status and progress worked out as in Status Reports. Use it instead of
  calculating them. Match to `issues` by `key`.
- `onIssues` runs again when the data changes: redraw everything, and keep filters or sorting in variables outside it.
- Handle missing fields, and show a clear message for zero issues.

What works: plain HTML and CSS, tables, forms, buttons, `<select>`, `<details>`, and events through `addEventListener`.

What doesn't:

- TypeScript, imports, npm packages, React. The types below are for you to read; write JavaScript.
- Network calls, `eval`, inline `onclick="…"` attributes.
- `<svg>`, `<canvas>`, `<img>`, `<iframe>`. Draw charts with HTML elements and CSS widths, heights and colors.
- Links to anything except work items: `${context.baseUrl}/browse/KEY`.
- `100vh`. Put wide tables in `<div style="overflow-x: auto">`.
- The text `</script>` inside your code. Write `<\/script>`.

## Types

{{TYPES}}
