import { defineConfig, devices } from 'playwright/test';

// Mobile project runs all visual regression specs plus the viewport-sensitive,
// responsive, mobile, layout, navigation, and accessibility component specs.
// Desktop continues to run the full 278-spec component suite.
const MOBILE_TEST_MATCH = [
  /tests[\\/]visual[\\/].*\.spec\.js$/,
  /tests[\\/]components[\\/](?:a11y-|.*layout|.*mobile|.*nav|homepage|journal-|split-surface|s-slide-stepper-split|popover-layer|p-pop-over|definition-popover|dropdown|combo-box|f-fab-stack|p-page-tour|page-tour|page-tools|p-toc-tools-print|p-pager-tracker|button-theme-parity|c-browser-window-contrast|i-theme-form-contrast|color-picker-review|d-details-dialog-review|f-figure-footer-review|form-contract|form-events|gh-geo-map-review|gh-heading-links-review|qr-reader-reading|s-doc-native|social-embed|style-k1|t-tab-set|t-tables|t-theme-text|themes-docs|topic-index|util-v3|uy-youtube|vb-tune).*\.spec\.js$/,
];

export default defineConfig({
  testDir: './tests',
  outputDir: './tests/visual/results',
  snapshotDir: './tests/visual/baselines',
  snapshotPathTemplate: '{snapshotDir}/{projectName}/{testFileName}/{arg}{ext}',
  timeout: 60000,
  workers: process.env.CI ? 4 : undefined,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    // Tests run against a self-contained static server (scripts/test-server.mjs)
    // that serves site/dist/pages — the assembled site, which includes /cdn,
    // /src, and /docs demo pages. Run `npm run build` first to populate it.
    baseURL: 'http://127.0.0.1:8123',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/test-server.mjs',
    url: 'http://127.0.0.1:8123/',
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
  projects: [
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'mobile',
      testMatch: MOBILE_TEST_MATCH,
      use: { viewport: { width: 375, height: 667 } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 720 } },
    },
  ],
});
