# Getting real Jira data into a local report

An agent writes `report.html` on the user's machine. Before publishing, the user and the agent need to see it with real
Jira data. This compares the ways to do that. Risks of the one that's built: [RISK.md](./RISK.md).

**Status: going with the draft tab (1).** It's built as a prototype. One other approach stays as a developer tool, and the
rest are ruled out, with the reasons below.

## Verdicts

| Approach                       | Verdict                     | Why                                                                                                                       |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1. Draft tab in the web app    | 🟢 **Prototype: built**     | Works without a server and keeps the token in the web app. Has open security fixes                                        |
| 4. Local helper program        | 🔵 **Keep, for developers** | Already works (`report-sdk`), but needs Node and an API token, which is too much for other users                          |
| 2. Data file                   | ⚪ **Don't bother**         | The user would have to download a file and put it next to `report.html` by hand, again each time the JQL or fields change |
| 3. Web app sends issues back   | ⚪ **Don't bother**         | Any website could ask for a user's issues, and we can't tell a real local file from a malicious page                      |
| 5. API token in the local page | ⚪ **Don't bother**         | The agent can edit the page, so it could read a long-lived token                                                          |
| 6. OAuth in the local page     | ⚪ **Don't bother**         | Not possible: Atlassian needs a registered web address and a client secret                                                |
| 7. The agent loads the issues  | ⚪ **Don't bother**         | Sends every issue through the AI provider, and the data doesn't match what a published report gets                        |
| 8. Report server               | 🔴 **Tried and removed**    | Stored every report on our server, so hosting costs and upkeep would grow with use. The browser can do its job            |

## What we need

- No reports saved on our servers.
- Real data while iterating, not only after publishing.
- Publishing without creating a work item or attaching a file by hand.
- The Jira sign-in never reaches the report, the local page or the agent.

## The rule behind the comparison

**The local page must not hold a token.** The agent can edit `report.html`, so it can change the page to read anything the
page holds. The page can be given issues, but not the access used to load them.

Nothing fully protects the _issues_ from an agent that runs as the user on their own machine. Protecting the _token_
matters most: it gives access to everything the user can see in Jira.

## Comparison

| Approach                       | Where the token is     | Where real data shows | Updates as the agent saves   | Needs                  |
| ------------------------------ | ---------------------- | --------------------- | ---------------------------- | ---------------------- |
| 1. Draft tab in the web app    | Web app tab            | Web app tab           | Yes                          | Web app sign-in        |
| 2. Data file                   | Web app tab            | Local page            | Yes, on a snapshot of issues | Web app sign-in        |
| 3. Web app sends issues back   | Web app tab            | Local page            | Yes                          | Web app sign-in        |
| 4. Local helper program        | Local config file      | Local page            | Yes                          | Node, API token        |
| 5. API token in the local page | **Local page**         | Local page            | Yes                          | API token              |
| 6. OAuth in the local page     | **Local page**         | Local page            | Yes                          | —                      |
| 7. The agent loads the issues  | Atlassian's MCP server | Local page            | Yes, on a snapshot of issues | Atlassian MCP          |
| 8. Report server               | Our server             | Page on our server    | Yes                          | Hosting, server logins |

## 1. Draft tab in the web app (prototype: built)

`report.html` opens the web app in a new tab and passes it the report's code, tab to tab. The app loads the issues, runs the
report in its sandbox and publishes it.

```mermaid
sequenceDiagram
    actor U as User
    participant A as Agent
    participant F as report.html (local page)
    participant W as Web app (draft tab)
    participant J as Jira

    loop Until it looks right on sample data
        A->>F: Edit and save
        F-->>U: Redraws by itself
    end
    U->>F: Select "Open with my Jira data"
    F->>W: Open the tab, pass the report's code
    opt Not signed in
        U->>W: Sign in with Atlassian
    end
    W->>J: Load issues as the user
    J-->>W: Issues
    W-->>U: Report with real data
    loop Until it is ready
        A->>F: Edit and save
        F->>W: Pass the new version
        W-->>U: Redraws by itself
    end
    U->>W: Select Publish
    W->>J: Create or update the work item, attach report.html
```

Real data stays in the web app tab. The report's code goes from tab to tab in the browser, not through our server.

- **Good:** the token and issues stay in the app tab. Same data, settings and sandbox as a published report.
- **Bad:** any website can open a draft too. To see real data the agent needs a browser tool in the signed-in tab, where
  some tools could read the token. The user is moved out of their local page.
- **Still to do:** publish to a real Jira site, which is untested, and fix the open items in [RISK.md](./RISK.md). Hide the
  app's normal **Save report** button on drafts: it saves the report without its code.

## 2. Data file (don't bother)

The web app saves the issues to a file, the user puts it next to `report.html`, and the local page uses it instead of the
sample data.

- **Good:** no token on the local side, and the agent could see real data without the signed-in tab.
- **Rejected** because it's too much work for the user: download a file, move it to the right folder, and do it again each time
  the JQL or fields change. It would also be a snapshot, with real issues left on the user's disk.

## 3. Web app sends issues back to the local page (don't bother)

`report.html` opens the app, the user approves, and the app passes the issues back, like a "Sign in with…" popup.

- **Good:** no download, and data can be refreshed.
- **Bad:** any website could ask for the same thing, and the app can't tell them apart: a local file has no address to check
  (its origin is `null`). One wrong click would give a user's issues to a page with full network access.

## 4. Local helper program (keep, for developers)

A program on the user's machine holds an API token and gives the page only the issues. `report-sdk dev`
([packages/report-sdk](../report-sdk/README.md)) works this way today.

- **Good:** live data, and the browser never sees the token.
- **Bad:** needs Node and an API token, which is too much for non-developers. An agent with a shell could read the token from
  `.env.local`.
- **Best for:** developers.

## 5. API token in the local page (don't bother)

The user pastes an API token into the page, and `shell.js` calls Jira.

- Likely to work: Jira's API gateway (`api.atlassian.com`) accepts a local file's preflight request. The site's own address
  doesn't. Only the preflight was checked, on 31 Dec 2026, not a real request.
- **Rejected** because of the rule above. The token is also long-lived, and every user would have to create one.

## 6. OAuth in the local page (don't bother: not possible)

Atlassian sends the user back to a registered web address, which a local file doesn't have. Getting the token also needs our
client secret, which can't be in a file users have.

## 7. The agent loads the issues (don't bother)

The agent uses Atlassian's MCP server and writes the issues to a file.

- **Good:** nothing for us to build for sign-in.
- **Bad:** every issue goes through the AI provider, which is slow and costly for large reports. The data also has a different
  shape from the app's (field ids rather than names, no rolled-up dates or status), so the report could look right locally
  and break when published.

## 8. Report server (tried and removed)

The agent uploaded its code, and a server built it, saved it and showed a preview, with live data from Jira. We built it as
a local prototype and never deployed it.

Why we removed it:

- **It saved every report.** Storage and hosting costs, and the work of running it, would have grown with use.
- **It turned out not to be needed.** A plain JavaScript report needs no build, and the browser can run the same sandbox.
- **It would have held users' Jira access.** The prototype used one person's API token for everyone. Hosting it needed OAuth
  for each user, with their tokens and issues passing through our server.
- **It would have run builds of uploaded code**, which needs isolation, limits and expiry.

What we gave up: type errors and sandbox mistakes caught before the report runs, and publishing by the agent with `curl`.

The [OAuth notes](../../spec/045-vibe-coded-reports/report-server-oauth-notes.md) are kept; the code is in git history.

## Next steps

1. Publish from the draft tab to a real Jira site.
2. Fix the open items in [RISK.md](./RISK.md), and hide **Save report** on drafts.
3. Get a security review, then host the kit's files.

## Open questions

1. May the agent, and so its AI provider, see real issues in the draft tab? If not, only the user should look at that tab.
2. Do users who only have the Jira (Forge) app need this too? The draft tab doesn't cover them yet.
