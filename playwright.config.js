import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173/fire-simulator/';
const channel = process.env.PLAYWRIGHT_CHANNEL;
const useDefaultWebGL = process.platform === 'win32' && channel === 'msedge';
const browserArgs = ['--num-raster-threads=1', '--mute-audio'];
if (!useDefaultWebGL) browserArgs.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');

export default defineConfig({
  testDir: './test/e2e',
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    channel,
    viewport: { width: 760, height: 580 },
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    launchOptions: { args: browserArgs }
  },
  webServer: {
    command: 'node scripts/serve-site.js',
    url: baseURL,
    reuseExistingServer: false
  }
});
