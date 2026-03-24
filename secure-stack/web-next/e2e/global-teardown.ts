import { FullConfig } from '@playwright/test';

/**
 * Global teardown for E2E tests
 * Runs once after all tests
 */
async function globalTeardown(config: FullConfig) {
  console.log('\n🧹 Cleaning up E2E test environment...');

  // Can add cleanup for test data, temporary files, etc.
  // Servers are typically left running for developer convenience

  console.log('✅ E2E cleanup complete\n');
}

export default globalTeardown;
