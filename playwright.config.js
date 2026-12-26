import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173/fire-simulator/';

export default defineConfig({
  testDir: './test/e2e',
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 760, height: 580 },
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--num-raster-threads=1', '--mute-audio']
    }
  },
  webServer: {
    command: 'node scripts/serve-site.js',
    url: baseURL,
    reuseExistingServer: false
  }
});
