# report-kit: security risks

What could go wrong when a local `report.html` runs on real Jira data in the web app (`/?draft=1`), what limits it, and
what is still open. How it works: [README.md](./README.md). Sandbox rules:
[custom-reports-worker.md](../../docs/custom-reports-worker.md).

**Status:** local prototype, no security review yet. Don't deploy it before risks 1 to 3 are fixed and it has had one.

## What we protect

- The user's **Jira sign-in**: access and refresh tokens, in the web app's `localStorage`.
- The user's **Jira issues**, loaded with their permissions.
- **Published reports**, which other people open and rely on.

## What limits the damage today

- Report code runs in a worker in a sandboxed frame: no network, no access to the app page, its storage or its tokens.
- The app takes a draft only from the page that opened the tab, and checks its format.
- Tokens, issues and errors are never sent back to `report.html`.
- Publishing takes a click outside the report frame. The bar shows the Jira site, and says if a published report would be
  replaced.
- Everything happens with the user's own Jira permissions.

## To fix before production

| #   | Risk                                                                                                                                                                                                               | Planned fix                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 1   | **Any website can open a draft.** It can run its own code and JQL on the user's issues without asking. The sandbox should stop it sending them anywhere, but nothing asks the user first.                          | Ask before running a draft: "Run this draft with your Jira data?"         |
| 2   | **The code can change just before Publish.** Drafts update live, so a malicious page could swap the code between the user looking at it and clicking. With a known report id, it could replace a published report. | Freeze the version when Publish is selected, show it, then ask to confirm |
| 3   | **Drafts can't be switched off.** The draft page ships with the next deploy of the app, even though the kit's files don't.                                                                                         | A toggle in Settings → Features, off by default                           |

## Risks that remain

| #   | Risk                                                                                                                                                                                                               | What helps                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 4   | **An agent with a browser tool can read the Jira token.** Some tools can run scripts in the signed-in tab. `agent.md` forbids it, but nothing enforces that.                                                       | Let the agent see only the sample-data tab; the user checks the real-data tab                   |
| 5   | **The AI provider sees what the agent sees**, including issues on screen.                                                                                                                                          | As 4. Otherwise, only with a provider the company has approved for this data                    |
| 6   | **Prompt injection.** Text in an issue could contain instructions for the agent. Worse if the agent can also select Publish.                                                                                       | The user selects Publish, not the agent                                                         |
| 7   | **Published reports run for everyone who opens them.** Sandboxed, but they can show wrong or misleading content. Already true of custom reports. Anyone who can attach files in the Reports space can publish one. | Limit who can attach files there                                                                |
| 8   | **`report.html` trusts our hosting.** It loads the preview script from there each time it is opened, so whoever controls that host controls the preview. The same is true of the web app itself.                   | The same deploy controls as the app                                                             |
| 9   | **Requests to our own host.** In Chrome and Firefox, a report in the app can make a request, which could carry data, to the app's own static host. Never to another server. Known gap 1 in the worker page.        | Accepted there for published reports; decide again for drafts, because any website can send one |
| 10  | **A shared `report.html` keeps its id.** A coworker who publishes it on the same site updates the original.                                                                                                        | The bar warns before replacing a report                                                         |

## Safest way to use it

1. The agent works only on the sample-data tab.
2. The user opens the real-data tab, in a browser the agent can't control, and describes what needs fixing.
3. The user reads the site name and selects Publish.

## Not tested

Real Atlassian sign-in, real uploads, Firefox and Safari. The draft flow has only run in Chromium against a fake Jira.
