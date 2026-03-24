import { chromium, FullConfig } from '@playwright/test';

/**
 * Global setup for E2E tests
 * Runs once before all tests
 */
async function globalSetup(config: FullConfig) {
  console.log('🔧 Setting up E2E test environment...');

  // Can add database migrations, test data seeding, etc.
  // For now, just verify servers are running
  
  const context = await chromium.launchPersistentContext('');
  const page = await context.newPage();

  try {
    // Verify web server is running
    console.log('  ✓ Verifying web server...');
    try {
      await page.goto('http://localhost:3000', { waitUntil: 'load', timeout: 10000 });
    } catch (e) {
      console.warn('  ⚠ Web server not available at startup (will be started by config)');
    }

    // Verify API server is running
    console.log('  ✓ Verifying API server...');
    try {
      const response = await page.request.get('http://localhost:8080/health');
      if (response.ok()) {
        const data = await response.json();
        console.log(`  ✓ API healthy: ${JSON.stringify(data)}`);
      }
    } catch (e) {
      console.warn('  ⚠ API server not available at startup (will be started by config)');
    }
  } finally {
    await context.close();
  }

  console.log('✅ E2E environment ready\n');
}

export default globalSetup;
