# Jira OAuth for report-server

**Status: planned, not built.** Today the server uses one person's API token from `.env.local`, unlocked in the preview
with a six-digit code. Everyone who enters the code sees and publishes as that person. This describes the replacement:
each user connects their own Jira account, and the server acts as them.

## What the user sees

1. The agent gives them a preview link. The report shows sample data.
2. They select **Connect Jira** in the preview's header, approve on Atlassian's page and return to the same preview.
3. If they can use several Jira sites, they pick one.
4. They confirm that this report may use their Jira access. The report then shows their data.
5. Later they tell their agent "publish it", and the server publishes as them. No browser step is needed.

The button is part of the preview page, outside the report's sandboxed iframe. Report code must never see a token.

## Flow

```mermaid
sequenceDiagram
  participant A as Agent
  participant B as Browser
  participant S as report-server
  participant J as Atlassian
  B->>S: GET /auth/login?project=ID
  S->>B: Redirect to Atlassian, with a random state
  B->>J: User approves
  J->>B: Redirect to /oauth-callback?code&state
  B->>S: GET /oauth-callback
  S->>J: Exchange code for tokens, list sites
  S->>B: Back to /p/ID
  B->>S: Confirm: use my Jira access for this report
  B->>S: GET /p/ID/data
  S->>J: Run the JQL as the user
  S->>B: Issues only, never tokens
  A->>S: POST /api/projects/ID/publish (project key)
  S->>J: Publish as the report's owner
```

## Atlassian endpoints

| Step           | Request                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorize      | `https://auth.atlassian.com/authorize` with `audience=api.atlassian.com`, `client_id`, `scope`, `redirect_uri`, `state`, `response_type=code`, `prompt=consent` |
| Get tokens     | `POST https://auth.atlassian.com/oauth/token` with `grant_type=authorization_code`, client ID and secret, `code`, `redirect_uri`                                |
| Refresh        | Same URL with `grant_type=refresh_token`, client ID and secret, `refresh_token`                                                                                 |
| List the sites | `GET https://api.atlassian.com/oauth/token/accessible-resources`; each `id` is a `cloudId`                                                                      |
| Call Jira      | `https://api.atlassian.com/ex/jira/{cloudId}/rest/...` with `Authorization: Bearer <access token>`                                                              |

**Scopes:** `read:jira-work write:jira-work offline_access`, as in the app's root `.env.example`. Consider adding
`read:jira-user`, so `/myself` can tell us who connected (see "Decide first").

## Settings

In `.env.local`, replacing `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN`:

```bash
JIRA_CLIENT_ID=
JIRA_CLIENT_SECRET=
JIRA_CALLBACK_URL=http://localhost:5173/oauth-callback
JIRA_SCOPE="read:jira-work write:jira-work offline_access"
```

These identify our OAuth app, not a person. The callback must match the one registered on the OAuth app. The shared dev
app's is the one above, so to reuse that app, run `PORT=5173 npm start` while the main app's dev server is stopped.

## Routes to add

| Route                      | What it does                                                                      |
| -------------------------- | --------------------------------------------------------------------------------- |
| `GET /auth/login?project=` | Saves a random, single-use `state` with the session and project, then redirects   |
| `GET /oauth-callback`      | Checks `state`, gets the tokens and sites, then redirects to `/p/ID`              |
| `POST /auth/site`          | Saves the chosen site; accepts only a `cloudId` from that user's own list         |
| `POST /p/ID/claim`         | After the user confirms, makes them the report's owner                            |
| `POST /auth/disconnect`    | Deletes the user's tokens; their reports go back to sample data and can't publish |

Remove `POST /sign-in`, the six-digit code and the `.connected` file.

## Code to change

- **`report-sdk/src/jira.ts`**: `connectJira()` supports only email + API token. Add a version that takes an access
  token, `cloudId` and site URL, and returns the same `JiraConnection`. Everything after the sign-in part can be shared.
- **`report-sdk/src/publish.ts`**: `publish()` calls `connectJira(project.env)` itself. Let the caller pass a connection.
  Its `assertSameSite` check uses `env.JIRA_SITE`, so give that check the connected site instead.
- **`jira-data.ts`**: `connection` is one shared variable for the whole server. **It must become per user**, or one
  person's data will be shown to another.
- **`projects.ts`**: store each report's owner and site; `publishSaved()` uses the owner's connection.
- **`server.ts`**: the routes above, one session per browser, and `canGoLive` / `signedIn` per user. The publish link is
  built from `JIRA_SITE`; use the connected site.
- **`page/`**: Connect, site picker, confirmation and Disconnect in the header.
- **`agent.md`**: tell agents what to do if publishing says to reconnect. The "Show my Jira data" wording is in
  `projects.ts` (the 409 message) and `page/preview.html`.

## Rules to keep

- **Tokens stay on the server.** Never send them to the browser, the agent or the report, and never log them. Encrypt
  them if they are saved to disk. Memory only is fine for the first version; users reconnect after a restart.
- **Live data only for the report's owner.** Anyone else with the preview link sees sample data.
- **The project key can publish, but can't read issues or choose the site.**
- **Ask before linking a report to a user.** Otherwise someone could create a report, send its link to a colleague who
  connects, then publish as them with the key. Show the report's name and say that its agent will be able to publish as
  them.
- **Check `state`** on the callback: random, tied to the session, used once.
- **Session cookie: `HttpOnly` and `SameSite=Lax`**, plus `Secure` once on HTTPS. Today's cookie is `Strict`, which
  browsers don't send when Atlassian redirects back, so the callback would find no session.
- **Refresh one at a time per user.** Each refresh returns a new refresh token and retires the old one, so save the new
  one before using the access token. Refresh shortly before `expires_in` runs out.
- **If a refresh fails**, delete the tokens and show **Connect Jira** again. Publishing returns 409 with a message
  telling the agent to ask the user to reconnect. Atlassian ends unused connections after 90 days by default.

**Don't copy the main app's login as is.** `src/jira-oidc-helpers/auth.ts` keeps tokens in the browser's `localStorage`
and uses `state` to carry the page's query string, not as a security check. `fetchTokenWithAccessCode` in
`server/helper.js` is a useful reference for the token exchange, but it always picks the user's first Jira site.

## Decide first

1. **Will enterprise Jira admins allow it?** Atlassian lets admins block apps that users install themselves. If the
   target site does, an admin has to approve ours. Check this before building.
2. **Which OAuth app?** The shared dev app is fine locally. Hosting needs its own app or callback, and sharing turned on
   under Distribution, because new apps are private. Users see a warning until Atlassian approves the app.
3. **How do we identify a user?** With `read:jira-user`, the Jira account ID from `/myself` can be the owner, and it
   survives restarts. Without it, ownership lasts only as long as the browser session.

## Done when

- [ ] Two users with different Jira permissions open their own reports and each sees only what Jira allows them.
- [ ] A second user who opens the first user's preview link sees sample data.
- [ ] A published report's work item shows the right person as its creator.
- [ ] Publishing before connecting, or after disconnecting, fails with a message the agent can act on.
- [ ] A callback with a missing, wrong or reused `state` is refused.
- [ ] An expired access token refreshes by itself, including with two requests at once.
- [ ] No token appears in the browser, API responses, logs or `report.zip`.

## References

- [Atlassian: OAuth 2.0 (3LO) apps](https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/)
- [Atlassian: admin control for user-installed OAuth apps](https://community.atlassian.com/forums/discussion/1966912/introducing-a-new-control-for-end-user-oauth-2-0-3lo-app-installs)
