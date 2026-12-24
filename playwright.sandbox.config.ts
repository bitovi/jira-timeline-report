import { defineConfig, devices } from '@playwright/test';

/**
 * The custom-report sandbox regression test (spec/045): no Jira, no login. Vite serves a harness page
 * that mounts reports with the real host code. `npm run test:sandbox`; CI runs `--project=chrome`.
 *
 * Worker reports (worker.spec.ts) run in all three engines. The shelved iframe reports (sandbox.spec.ts)
 * only run in Chromium 158+ with `Connection-Allowlist` enforced, so the Chromium project is stable
 * Chrome (`npx playwright install chrome`), not Playwright's Chrome for Testing build: that gets no
 * staged feature rollouts and, at 156, crashes on WebRTC under the header.
 */
export default defineConfig({
  testDir: './playwright/sandbox',
  globalSetup: './playwright/sandbox/global-setup.ts',
  outputDir: './playwright/test-results/sandbox',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  webServer: {
    command:
      'npx vite build --config playwright/sandbox/vite.config.ts && npx vite preview --config playwright/sandbox/vite.config.ts',
    url: 'http://localhost:4473',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
