import { defineConfig } from '@playwright/test';

const demoOrigin = 'http://127.0.0.1:5174';
const liveOrigin = 'http://127.0.0.1:5175';

export default defineConfig({
  testDir: './tests/browser',
  // Browser fixtures simulate a single cookie authority shared by tabs.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: demoOrigin,
    browserName: 'chromium',
    channel: 'chromium',
    launchOptions: {
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [360, 390].map((width) => ({
    name: `chromium-${width}`,
    use: { viewport: { width, height: 844 }, hasTouch: true },
  })),
  webServer: [
    {
      command: 'npm run dev:demo -- --port 5174',
      url: `${demoOrigin}/im/`,
      env: { IMW_BROWSER_FIXTURES: '1' },
    },
    {
      command: 'npm run dev -- --port 5175',
      url: `${liveOrigin}/im/`,
      env: { IMW_BROWSER_FIXTURES: '0' },
    },
  ],
});
