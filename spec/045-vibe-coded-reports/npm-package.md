# The report SDK as an npm package (spec/045)

Status: **proposal, not built** (24 Dec 2026). Nothing here is decided unless it says so. Today's SDK is described in
[author-harness.md](./author-harness.md).

## Why

Today an author needs a clone of this repo with `npm install` run, and `report-sdk new` writes that clone's absolute
path into the report's `package.json`. If the clone moves, or someone else clones the report, its scripts fail.

The goal is that this works on a machine without this repo:

```bash
npx @bitovi/status-reports-report-sdk new my-report
cd my-report && npm install && npm run dev
```

## Today

```
 ~/reports/my-report            THE REPORT (separate folder)
 ┌──────────────────────────────────────────────┐
 │ src/report.ts   report.config.json           │
 │ .env.local      package.json (path to SDK)   │
 └──────────────────────┬───────────────────────┘
                        │ npm run dev / check / build / publish
 ═══════════════════════╪═══════════ jira-timeline-report repo ═══
                        ▼
 packages/report-sdk            THE SDK          THE DEPLOYED APP
 ┌───────────────────────────────┐          ┌────────────────────┐
 │ jira.ts       load issues     │          │ CustomReport.tsx   │
 │ settings.ts   theme, teams,   │          │ shows published    │
 │               rolled-up data  │          │ reports            │
 │ dev.ts        local page      │          │                    │
 │ publish.ts    save to Jira    │          │                    │
 └──────────────┬────────────────┘          └─────────┬──────────┘
                │ imports                             │ imports
                ▼                                     ▼
 src/                       SHARED APP CODE
 ┌───────────────────────────────────────────────────────────────┐
 │ Jira loader       fetches issues                              │
 │ theme + teams     reads saved settings                        │
 │ rolledUp.ts       normalize → derive → roll up → statuses     │
 │ reportContext.ts  builds the context a report receives        │
 │ report frame      sandbox the report runs in                  │
 └───────────────────────────────────────────────────────────────┘
```

The report never calls the roll-up code. The SDK (in `dev`) or the app (once published) runs `rollUpForReport` and
sends the report the result as `data.rolledUp`:

```
        LOCAL DEV                         PUBLISHED

   Jira (or sample JSON)                    Jira
           │                                  │
           ▼                                  ▼
   SDK, on the author's machine    App, in the viewer's browser
           │                                  │
           └────────► rollUpForReport() ◄─────┘
                             │
                             ▼
               issues + context + data.rolledUp
                             │
                             ▼
                        the report
```

## Proposal: bundle the app code the SDK uses

A build step follows the SDK's imports into `src/` and writes one bundle to the package's `dist/`. The code is still
edited in one place; the package holds a generated copy.

```
   TODAY                            NPM PACKAGE

   my-report                        my-report
      │ absolute path                  │ npm install
      ▼                                ▼
   SDK in a checkout                SDK in node_modules
      │ imports                        │ contains
      ▼                                ▼
   src/  (live code)                built copy of src/
                                    (frozen at that version)
```

The roll-up code goes into the **SDK package, not into `report.html`**. A published report still gets its numbers from
the deployed app, as decided in [rolled-up-data.md](./rolled-up-data.md).

**Tried 24 Dec:** esbuild bundles `bin/report-sdk.ts` with npm packages left external. The result is 240 KB unminified
and includes 74 files from `src/`. This only shows that the imports resolve and bundle; the bundle hasn't been run.

### What has to change

1. **Build step.** Bundle the CLI to `dist/`, and point `bin` at it instead of the `.ts` file, so `tsx` isn't needed.
2. **Files read by path.** These are found relative to the repo, so they need to ship in the package and be found there:

   | File                                                                  | Read by                         |
   | --------------------------------------------------------------------- | ------------------------------- |
   | `template/`                                                           | `new.ts`, `source.ts`           |
   | `public/examples/bitovi-training*.json` (issues, fields, issue types) | `sample-data.ts`, `settings.ts` |

3. **Dev page.** `dev.ts` has Vite serve the page from the repo's `src/` through the `@app` alias, and
   `vite-plugin-report-frame.ts` builds the report frame from `src/` on each load. Ship both prebuilt. The dev server's
   file allowlist then shrinks to the package's own folder.
4. **Report build.** `bundleWorkerReport` uses the repo as Vite's `root`. It needs one that exists on the author's
   machine, such as the report's folder.
5. **Dependencies.** The SDK borrows the repo's `node_modules`. The trial bundle imports `vite`, `jsdom`, `acorn`,
   `acorn-walk`, `@jridgewell/trace-mapping`, `fflate`, `semver`, `jstat` and `apca-w3`; each must be declared or bundled.
   Upgrade Vite first: the README lists the 5.4.2 vulnerabilities that `dev` works around.
6. **What `new` writes.** A dev dependency on the SDK version that ran, and `"report-sdk": "report-sdk"` in place of the
   absolute path. The other scripts and the Claude Code hooks stay as they are: they all go through that script.
7. **`new --from`.** The zip is someone else's code, so the SDK dependency must come from the running SDK, not the zip's
   `package.json` or `package-lock.json`. Otherwise a planted zip could swap in another package under the SDK's name.
8. **`package.json` files.** Remove `"private": true` and set a version for the SDK. Add `"private": true` to the root
   one (named `test-oauth`), so `npm publish` run there by mistake can't publish the app.

Working from a checkout should keep working, for people changing the SDK itself.

## Version drift

This is the main cost. An installed SDK keeps the app code it was built with, while the app moves on:

- `dev` can show different rolled-up numbers than the published report.
- `check` can pass something the app now refuses, or the reverse.

A checkout has this too when its branch differs from what's deployed, but an installed package is easier to forget.

Proposed:

- **Release the SDK with each production release**, so the newest SDK matches the newest app.
- **`dev` and `publish` warn when a newer SDK is on the registry.** A warning only, so working offline still works.

## Releasing

The SDK would be the only npm package in this repo. The web app and the Forge app are deployed, not installed.

- **Production:** a job in `deploy-prod.yaml`, limited like `Deploy-Forge` to `published` releases of the latest tag. The
  workflow also runs on `created` and `edited`, and npm refuses to publish the same version twice.
- **Staging (optional):** a prerelease under the `next` tag.
- **Test before publishing:** `npm pack`, install the tarball in an empty folder outside the repo, then run `new`,
  `check`, `build` and `dev` with sample data. Tests inside the repo can't catch a missing file or dependency, because
  they'd find the repo's.

## Alternatives

| Option                                             | Why not first                                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Keep requiring a checkout                          | Fine while only this team writes reports. No build or release work, and no frozen copy          |
| Move roll-ups into their own package, used by both | Cleaner boundary, but a larger refactor of `src/`, and installed SDKs still drift until updated |

## Not the same thing

- **npm roll-up helpers** ([rolled-up-data.md](./rolled-up-data.md), decision 4): functions a report would import to use
  different rules, such as a what-if. Still planned separately.
- **The "SDK npm package" in [handoff.md](./handoff.md) and [next-steps.md](./next-steps.md):** an earlier design where
  each report bundled the bridge client and roll-up code. Worker reports use the injected `reportSdk` and
  `data.rolledUp` instead.

## Open questions

1. **Do we need it yet?** It's worth the work once people without this repo write reports.
2. **Package name.** `@bitovi/status-reports-report-sdk` is a placeholder (Justin, from author-harness.md).
3. **Public or private registry?** Anyone who can install the package can read the bundled app code, minified or not. A
   private registry means every author needs access to it.
4. **Where it lives.** Suggested: stay in `packages/report-sdk/`, since it imports `src/` directly and releases with the
   app. This is handoff §9.4.
5. **Version numbers.** Follow the app's release tags, which makes drift easy to see, or use its own semver?
