# A Status Reports custom report

This folder is one **worker custom report** for Status Reports for Jira. It builds to a single `report.html`, which is
attached to a saved report's work item and runs in the app's sandbox.

Use the `building-custom-reports` skill (`.claude/skills/building-custom-reports/SKILL.md`) for the flow and the rules.

- `npm run dev`: see it with live data (token in `.env.local`) or sample data. Saving a file reloads the page.
- `npm run check`: the static check. Hooks run it after every edit and before any publish; fix errors before moving on.
- `npm run publish`: build, check, save to the Reports space and attach `report.html` and its source, `report.zip`. Ask the user before publishing.

Never put the token anywhere but `.env.local`, and never print it.
