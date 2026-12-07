# Remote DOM worker spike (spec/045)

Throwaway. Design: [spec/045-vibe-coded-reports/remote-dom-worker/spike.md](../../spec/045-vibe-coded-reports/remote-dom-worker/spike.md).
Needs stable Google Chrome 158+.

```sh
node spikes/remote-dom/build.mjs          # report bundle, then host page
node spikes/remote-dom/check.mjs          # every check + measurements; exits 1 on a failure
HEADED=1 node spikes/remote-dom/check.mjs # watch it
node spikes/remote-dom/check.mjs --serve  # serve only, for manual viewing
npx vitest run --config spikes/remote-dom/vitest.config.ts  # unit tests
```

Host query: `mode=remote-dom-worker|iframe`, `transport=relay|port`, `frame=protected|allowlist-only|unprotected`.
