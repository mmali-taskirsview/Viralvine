import { defineConfig, devices } from '@playwright/test';

/**
 * ViralVine E2E Test Configuration
 * 
 * Comprehensive browser automation testing for user workflows.
 * Tests run across Chrome, Firefox, and Safari.
 */

const apiUrl = process.env.API_URL || 'http://localhost:8080';
const webUrl = process.env.WEB_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  
  // Maximum time for test suite to run
  timeout: 30 * 1000,
  
  // Expect timeout (assertions)
  expect: {
    timeout: 5000,
  },

  // Test execution settings
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,

  // Reporter configuration
  reporter: [
    ['html', { outputFolder: './test-results/e2e' }],
    ['json', { outputFile: './test-results/e2e/results.json' }],
    ['junit', { outputFile: './test-results/e2e/results.xml' }],
    ['list'],
  ],

  // Global test settings
  use: {
    baseURL: webUrl,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  // Browsers to test
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },

    // Mobile testing
    {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'] },
    },
    {
      name: 'Mobile Safari',
      use: { ...devices['iPhone 12'] },
    },
  ],

  // Web server configuration (start dev server before tests)
  webServer: [
    {
      command: 'npm run dev',
      cwd: '.',
      port: 3000,
      timeout: 120 * 1000,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Rust API server (if not already running)
      command: 'cargo run --release',
      cwd: '../api-rust',
      port: 8080,
      timeout: 120 * 1000,
      reuseExistingServer: !process.env.CI,
      env: {
        DATABASE_URL: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/viralvine_test',
        JWT_SECRET: 'test_secret_12345678901234567890',
        ALLOWED_ORIGINS: 'http://localhost:3000',
      },
    },
  ],

  // Global setup/teardown
  globalSetup: require.resolve('./e2e/global-setup.ts'),
  globalTeardown: require.resolve('./e2e/global-teardown.ts'),
});
