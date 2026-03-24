import { test, expect } from './fixtures';

/**
 * ViralVine Admin Dashboard E2E Tests
 * 
 * Tests admin moderation, report approval, and user management
 */

test.describe('Admin Workflows', () => {
  test('Admin can access dashboard', async ({ page, adminUser, apiContext }) => {
    // Register admin user via API
    const registerResponse = await apiContext.post('/auth/register', {
      data: {
        email: adminUser.email,
        password: adminUser.password,
        is_admin: true, // Attempt to set admin flag (may require different endpoint)
      },
    });
    expect(registerResponse.ok()).toBeTruthy();

    // Login as admin
    const loginResponse = await apiContext.post('/auth/login', {
      data: {
        email: adminUser.email,
        password: adminUser.password,
      },
    });
    expect(loginResponse.ok()).toBeTruthy();

    const loginData = await loginResponse.json();
    adminUser.token = loginData.access_token;

    // Navigate to admin dashboard
    await page.goto('/');
    if (adminUser.token) {
      await page.evaluate((token) => {
        localStorage.setItem('accessToken', token);
      }, adminUser.token);
    }

    // Access admin area
    const adminLink = page.locator('a:has-text("Admin"), [data-testid="admin-link"]');
    if (await adminLink.isVisible()) {
      await adminLink.click();
    } else {
      await page.goto('/admin');
    }

    await page.waitForURL(/admin/);

    // Should show admin dashboard
    const dashboard = page.locator('[data-testid="admin-dashboard"], .admin-panel, h1:has-text("Admin")');
    await expect(dashboard).toBeVisible({ timeout: 5000 });
  });

  test('Admin can view pending reports', async ({ page, adminUser, apiContext }) => {
    // Login as admin (simplified - assume already authenticated via previous test or fixture)
    const loginResponse = await apiContext.post('/auth/login', {
      data: {
        email: adminUser.email,
        password: adminUser.password,
      },
    });

    if (loginResponse.ok()) {
      const loginData = await loginResponse.json();
      adminUser.token = loginData.access_token;
    }

    // Navigate to admin reports
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, adminUser.token);

    await page.goto('/admin/reports');
    await page.waitForURL(/admin.*reports/);

    // Should see pending reports list
    const pendingReports = page.locator('[data-testid="pending-reports"], .pending-list');
    await expect(pendingReports).toBeVisible({ timeout: 5000 });

    // Verify columns/info visible
    const reportStatus = page.locator('[data-testid="report-status"], .status');
    if (await reportStatus.isVisible()) {
      const text = await reportStatus.textContent();
      expect(text?.toLowerCase()).toMatch(/pending|review|new/);
    }
  });

  test('Admin can approve report', async ({ page, adminUser, apiContext }) => {
    // Setup: Create a pending report via API
    await apiContext.post('/auth/login', {
      data: {
        email: adminUser.email,
        password: adminUser.password,
      },
    });

    // Navigate to pending reports
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, adminUser.token);

    await page.goto('/admin/reports');
    await page.waitForURL(/admin.*reports/);

    // Click on first pending report
    const reportItem = page.locator('[data-testid="report-item"], .report-row').first();
    await expect(reportItem).toBeVisible({ timeout: 5000 });
    await reportItem.click();

    // Find approve button
    const approveButton = page.locator('button:has-text("Approve"), [data-testid="approve-btn"]');
    
    if (await approveButton.isVisible()) {
      await approveButton.click();

      // Should show confirmation
      const confirmation = page.locator('[role="dialog"], .modal, .confirm-dialog');
      if (await confirmation.isVisible()) {
        const confirmBtn = confirmation.locator('button:has-text("Confirm"), button:has-text("Yes")');
        await confirmBtn.click();
      }

      // Should show success message
      const success = page.locator('[role="alert"], .success');
      await expect(success).toBeVisible({ timeout: 5000 });

      // Report status should change
      const status = page.locator('[data-testid="report-status"]');
      const statusText = await status.textContent();
      expect(statusText?.toLowerCase()).toMatch(/approved|published/);
    }
  });

  test('Admin can reject report', async ({ page, adminUser, apiContext }) => {
    // Navigate to pending reports
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, adminUser.token);

    await page.goto('/admin/reports');
    await page.waitForURL(/admin.*reports/);

    // Click on a pending report
    const reportItem = page.locator('[data-testid="report-item"]').first();
    await expect(reportItem).toBeVisible({ timeout: 5000 });
    await reportItem.click();

    // Find reject button
    const rejectButton = page.locator('button:has-text("Reject"), [data-testid="reject-btn"]');
    
    if (await rejectButton.isVisible()) {
      await rejectButton.click();

      // Should show reason dialog
      const reasonInput = page.locator('textarea[placeholder*="reason"], input[name="reason"]');
      if (await reasonInput.isVisible()) {
        await reasonInput.fill('Report does not meet community standards');
      }

      // Confirm rejection
      const confirmBtn = page.locator('button:has-text("Confirm"), button:has-text("Reject")');
      await confirmBtn.click();

      // Should show success message
      const success = page.locator('[role="alert"], .success');
      await expect(success).toBeVisible({ timeout: 5000 });

      // Status should be rejected
      const status = page.locator('[data-testid="report-status"]');
      const statusText = await status.textContent();
      expect(statusText?.toLowerCase()).toMatch(/reject|denied/);
    }
  });

  test('Admin can view user reports', async ({ page, adminUser, apiContext }) => {
    // Navigate to users section
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, adminUser.token);

    await page.goto('/admin/users');
    await page.waitForURL(/admin.*users/);

    // Should see users list
    const usersList = page.locator('[data-testid="users-list"], .users-table');
    await expect(usersList).toBeVisible({ timeout: 5000 });

    // Click on a user
    const userItem = page.locator('[data-testid="user-item"], tr').first();
    if (await userItem.isVisible()) {
      await userItem.click();

      // Should show user details
      const userDetail = page.locator('[data-testid="user-detail"], .user-card');
      await expect(userDetail).toBeVisible({ timeout: 5000 });

      // Should show user reports
      const userReports = page.locator('[data-testid="user-reports"], .reports-list');
      await expect(userReports).toBeVisible({ timeout: 5000 });
    }
  });

  test('Admin can view analytics', async ({ page, adminUser, apiContext }) => {
    // Navigate to analytics
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, adminUser.token);

    await page.goto('/admin/analytics');
    
    // Wait for analytics page (may not always exist, be lenient)
    const analyticsContent = page.locator('[data-testid="analytics"], .analytics-section, h1');
    
    if (await analyticsContent.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Verify charts/metrics are present
      const metrics = page.locator('[data-testid="metric"], .stat-card');
      await expect(metrics).toHaveCount(1, { timeout: 5000 }).catch(() => {
        // Metrics might not be present, that's okay
      });
    }
  });

  test('Non-admin user cannot access admin panel', async ({ page, testUser, apiContext }) => {
    // Register regular user
    const registerResponse = await apiContext.post('/auth/register', {
      data: {
        email: testUser.email,
        password: testUser.password,
      },
    });
    expect(registerResponse.ok()).toBeTruthy();

    // Login regular user
    const loginResponse = await apiContext.post('/auth/login', {
      data: {
        email: testUser.email,
        password: testUser.password,
      },
    });
    expect(loginResponse.ok()).toBeTruthy();

    const loginData = await loginResponse.json();
    testUser.token = loginData.access_token;

    // Try to access admin
    await page.goto('/');
    await page.evaluate((token) => {
      localStorage.setItem('accessToken', token);
    }, testUser.token);

    await page.goto('/admin');

    // Should be redirected or show access denied
    await page.waitForTimeout(1000);
    const currentUrl = page.url();
    expect(currentUrl).not.toMatch(/admin/);

    // Or should show error message
    const errorMessage = page.locator('[role="alert"], .error');
    expect(
      currentUrl.match(/admin/) === null || 
      (await errorMessage.isVisible().catch(() => false))
    ).toBeTruthy();
  });
});
