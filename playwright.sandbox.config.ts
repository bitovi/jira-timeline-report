import { defineConfig, devices } from '@playwright/test';

/**
 * The custom-report sandbox regression test (spec/045): no Jira, no login. Vite serves a harness page
 * that mounts reports with the real host code. `npm run test:sandbox`; CI runs `--project=chromium`.
 */
export default defineConfig({
  testDir: './playwright/sandbox',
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
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
