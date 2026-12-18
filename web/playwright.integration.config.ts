import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './integration',
  use: { ...devices['Pixel 7'], channel: process.env.PHYSICAL_BROWSER_CHANNEL, baseURL: 'http://127.0.0.1:4174', trace: 'retain-on-failure' },
  webServer: {
    command: 'node ../server.ts',
    url: 'http://127.0.0.1:4174',
  },
});
