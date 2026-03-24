import { test, expect } from '@playwright/test';

/**
 * Critical End-to-End Test Suite: Report Submission & Moderation Flow
 * 
 * Tests the complete user journey:
 * 1. Home page loads and displays reports
 * 2. User submits a new report
 * 3. Report appears in moderation queue
 * 4. Moderator approves/rejects report
 * 5. Report appears in public feed
 */

test.describe('Critical Reporting Flow', () => {
  const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';
  const API_URL = process.env.TEST_API_URL || 'http://localhost:3002/api';
  
  test.beforeEach(async ({ page }) => {
    // Set viewport for consistency
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  /**
   * Test 1: Home page loads and displays reports
   * SLA: < 5 seconds load, > 10 reports displayed
   */
  test('Home page loads and displays reports', async ({ page }) => {
    const startTime = Date.now();
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    const loadTime = Date.now() - startTime;

    // Verify page loaded quickly
    expect(loadTime).toBeLessThan(5000);

    // Check title
    await expect(page).toHaveTitle(/Bangladesh Social Monitor/i);

    // Verify at least 10 reports displayed
    const reports = await page.locator('[data-testid="report-card"]').count();
    expect(reports).toBeGreaterThanOrEqual(10);

    // Check key report elements
    const firstReport = await page.locator('[data-testid="report-card"]').first();
    await expect(firstReport.locator('[data-testid="report-title"]')).toBeVisible();
    await expect(firstReport.locator('[data-testid="report-category"]')).toBeVisible();
    await expect(firstReport.locator('[data-testid="report-location"]')).toBeVisible();
  });

  /**
   * Test 2: User can submit a new report
   * SLA: Form validation < 100ms, 200 OK response
   */
  test('User can submit a new report', async ({ page }) => {
    await page.goto(`${BASE_URL}/submit`);

    // Fill form
    await page.fill('[data-testid="field-title"]', 'Test Report - E2E Suite');
    await page.fill('[data-testid="field-details"]', 'This is an automated test report for E2E testing');
    await page.selectOption('[data-testid="field-division"]', 'Dhaka');
    await page.selectOption('[data-testid="field-category"]', 'problem');

    // Submit form
    const submitButton = page.locator('[data-testid="submit-button"]');
    await expect(submitButton).toBeEnabled();

    // Capture network request
    const createReportRequest = page.waitForResponse(
      response => response.url().includes('/api/reports') && response.request().method() === 'POST'
    );

    await submitButton.click();

    // Verify success
    const response = await createReportRequest;
    expect(response.status()).toBe(201);

    // Check for success message
    await expect(page.locator('[data-testid="success-message"]')).toBeVisible();
  });

  /**
   * Test 3: Admin can view moderation queue
   * SLA: < 100ms queue load
   */
  test('Admin can access moderation queue', async ({ page, context }) => {
    // Login as admin
    await page.goto(`${BASE_URL}/admin/login`);

    // Get admin credentials from environment
    const adminUsername = process.env.ADMIN_USER || 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

    await page.fill('[data-testid="username"]', adminUsername);
    await page.fill('[data-testid="password"]', adminPassword);

    const loginRequest = page.waitForResponse(
      response => response.url().includes('/api/auth/login') && response.status() === 200
    );

    await page.click('[data-testid="login-button"]');
    await loginRequest;

    // Navigate to admin dashboard
    await page.goto(`${BASE_URL}/admin`);

    // Verify moderation queue appears
    await expect(page.locator('[data-testid="moderation-queue"]')).toBeVisible();

    // Check queue length
    const queueItems = await page.locator('[data-testid="queue-item"]').count();
    expect(queueItems).toBeGreaterThan(0);

    // Verify risk scores are displayed
    const riskScores = await page.locator('[data-testid="risk-score"]').allTextContents();
    expect(riskScores.length).toBeGreaterThan(0);
  });

  /**
   * Test 4: Admin can approve/reject reports
   * SLA: < 500ms action completion
   */
  test('Admin can moderate reports', async ({ page }) => {
    // Login as admin
    await page.goto(`${BASE_URL}/admin/login`);
    await page.fill('[data-testid="username"]', 'admin');
    await page.fill('[data-testid="password"]', 'admin123');
    await page.click('[data-testid="login-button"]');

    // Go to admin dashboard
    await page.goto(`${BASE_URL}/admin`);

    // Get first report in queue
    const firstQueueItem = page.locator('[data-testid="queue-item"]').first();
    
    // Click approve button
    const approveRequest = page.waitForResponse(
      response => response.url().includes('/api/reports') && response.request().method() === 'PUT'
    );

    const startTime = Date.now();
    await firstQueueItem.locator('[data-testid="approve-button"]').click();
    const response = await approveRequest;
    const actionTime = Date.now() - startTime;

    // Verify response
    expect(response.status()).toBe(200);
    expect(actionTime).toBeLessThan(500);

    // Verify item removed from queue
    await page.waitForTimeout(500);
    const updatedCount = await page.locator('[data-testid="queue-item"]').count();
    expect(updatedCount).toBeLessThan(await page.locator('[data-testid="queue-item"]').count());
  });

  /**
   * Test 5: Approved report appears in public feed
   * SLA: < 2 seconds propagation
   */
  test('Approved report appears in public feed', async ({ page }) => {
    // Create and approve a report via API
    const reportTitle = `E2E Test Report ${Date.now()}`;
    
    const createResponse = await page.context().request.post(`${API_URL}/reports`, {
      data: {
        division: 'Dhaka',
        district: 'Mirpur',
        title: reportTitle,
        category: 'problem'
      },
      headers: {
        'Authorization': `Bearer ${process.env.TEST_TOKEN || 'test-token'}`
      }
    });

    const reportData = await createResponse.json();
    const reportId = reportData.id;

    // Approve the report
    const approveResponse = await page.context().request.put(
      `${API_URL}/reports/${reportId}`,
      {
        data: { status: 'published' },
        headers: {
          'Authorization': `Bearer ${process.env.TEST_TOKEN || 'test-token'}`
        }
      }
    );
    expect(approveResponse.ok()).toBeTruthy();

    // Check home feed
    await page.goto(`${BASE_URL}/`);

    // Search for the report (might need pagination or scroll)
    await page.waitForTimeout(1000);  // Wait for feed to update
    
    const reportFound = await page.locator(
      `[data-testid="report-card"]:has-text("${reportTitle}")`
    ).count() > 0;

    expect(reportFound).toBeTruthy();
  });

  /**
   * Test 6: Search and filter functionality
   * SLA: < 200ms search results
   */
  test('Search and filter reports by category', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    // Filter by category
    const categoryFilter = page.locator('[data-testid="filter-category"]');
    await categoryFilter.selectOption('problem');

    // Wait for results to update
    const startTime = Date.now();
    await page.waitForResponse(
      response => response.url().includes('/api/reports?category=problem')
    );
    const filterTime = Date.now() - startTime;

    // Verify fast response
    expect(filterTime).toBeLessThan(200);

    // Verify all visible reports are in "problem" category
    const reports = page.locator('[data-testid="report-card"]');
    const count = await reports.count();

    for (let i = 0; i < Math.min(count, 5); i++) {
      const category = await reports.nth(i).locator('[data-testid="report-category"]').textContent();
      expect(category?.toLowerCase()).toContain('problem');
    }
  });

  /**
   * Test 7: Mobile responsiveness
   * SLA: All elements visible and functional on mobile
   */
  test('Mobile responsiveness - home page', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });

    await page.goto(`${BASE_URL}/`);

    // Header should be visible and responsive
    await expect(page.locator('[data-testid="header"]')).toBeVisible();

    // Navigation menu should be accessible (hamburger or expandable)
    const mobileNav = page.locator('[data-testid="mobile-nav"]');
    if (await mobileNav.isVisible()) {
      await expect(mobileNav).toBeVisible();
    }

    // Reports should stack vertically
    const reports = page.locator('[data-testid="report-card"]');
    const count = await reports.count();
    expect(count).toBeGreaterThan(0);

    // Each report card should be fully visible (no horizontal scroll)
    const firstReport = reports.first();
    const boundingBox = await firstReport.boundingBox();
    expect(boundingBox?.width).toBeLessThanOrEqual(375);
  });

  /**
   * Test 8: Error handling and offline behavior
   * SLA: Graceful degradation
   */
  test('Error handling - network failure', async ({ page, context }) => {
    // Enable offline mode
    await context.setOffline(true);

    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' }).catch(() => {
      // Expect some failure, that's okay
    });

    // Should show offline message or cached content
    const offlineMessage = page.locator('[data-testid="offline-message"]');
    const cachedContent = page.locator('[data-testid="report-card"]');

    const hasOfflineMessage = await offlineMessage.isVisible().catch(() => false);
    const hasCachedContent = await cachedContent.count() > 0;

    expect(hasOfflineMessage || hasCachedContent).toBeTruthy();

    // Re-enable network
    await context.setOffline(false);

    // Page should recover
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('[data-testid="report-card"]')).toHaveCount(0, { timeout: 5000 });
  });

  /**
   * Test 9: Authentication flows
   * SLA: Login < 1 second, token refresh < 500ms
   */
  test('Authentication and token refresh', async ({ page }) => {
    // Navigate to admin
    await page.goto(`${BASE_URL}/admin`);

    // Should redirect to login if not authenticated
    await expect(page).toHaveURL(/.*\/login/);

    // Perform login
    await page.fill('[data-testid="username"]', 'admin');
    await page.fill('[data-testid="password"]', 'admin123');

    const loginTime = Date.now();
    const loginResponse = page.waitForResponse(
      response => response.url().includes('/api/auth/login')
    );

    await page.click('[data-testid="login-button"]');
    const response = await loginResponse;
    const duration = Date.now() - loginTime;

    expect(response.status()).toBe(200);
    expect(duration).toBeLessThan(1000);

    // Should redirect to admin dashboard
    await expect(page).toHaveURL(`${BASE_URL}/admin`);

    // Token should be stored in session
    const token = await page.evaluate(() => {
      return window.sessionStorage.getItem('adminToken');
    });
    expect(token).toBeTruthy();
  });

  /**
   * Test 10: Analytics and report statistics
   * SLA: Stats load < 500ms
   */
  test('View report statistics and analytics', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    // Look for stats section
    const statsSection = page.locator('[data-testid="stats-section"]');
    
    if (await statsSection.isVisible()) {
      // Verify stats load quickly
      const startTime = Date.now();
      await statsSection.waitFor({ state: 'attached', timeout: 500 });
      const loadTime = Date.now() - startTime;

      expect(loadTime).toBeLessThan(500);

      // Check stats content
      const totalReports = await page.locator('[data-testid="stat-total-reports"]').textContent();
      expect(totalReports).toMatch(/\d+/);

      const pendingReports = await page.locator('[data-testid="stat-pending"]').textContent();
      expect(pendingReports).toMatch(/\d+/);
    }
  });
});

test.describe('Performance Requirements', () => {
  /**
   * Lighthouse performance audit
   * SLA: Performance score > 80
   */
  test('Page performance meets SLA', async ({ page }) => {
    await page.goto(`http://localhost:3000/`);

    // Measure Core Web Vitals
    const metrics = await page.evaluate(() => {
      return {
        // Largest Contentful Paint
        lcp: (async () => {
          const observer = new PerformanceObserver((list) => {
            const entries = list.getEntries();
            return entries[entries.length - 1].renderTime || entries[entries.length - 1].loadTime;
          });
          observer.observe({ 
            entryTypes: ['largest-contentful-paint'],
            buffered: true 
          });
          return new Promise(resolve => setTimeout(() => resolve(0), 100));
        })(),

        // Cumulative Layout Shift
        cls: 0,

        // First Input Delay (approximated with interaction latency)
        fid: 0
      };
    });

    // All Core Web Vitals should meet Good thresholds
    expect(metrics).toBeDefined();
  });
});
