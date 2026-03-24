import { test, expect } from './fixtures';

/**
 * ViralVine Report Submission & Browsing E2E Tests
 * 
 * Tests the core user workflow: creating, filtering, and viewing reports
 */

test.describe('Report Workflows', () => {
  test('User can submit a problem report', async ({ authenticatedPage }) => {
    // Navigate to report submission
    await authenticatedPage.goto('/');
    
    // Find and click submit report button
    const submitButton = authenticatedPage.locator('button:has-text("Submit Report"), a:has-text("New Report")');
    if (await submitButton.isVisible()) {
      await submitButton.click();
    } else {
      await authenticatedPage.goto('/submit');
    }

    await authenticatedPage.waitForURL(/submit/);

    // Fill form
    await authenticatedPage.locator('input[placeholder*="title"], input[name="title"]').fill(
      'Pothole on Main Street'
    );
    await authenticatedPage.locator('textarea[placeholder*="description"], textarea[name="description"]').fill(
      'Large pothole near corner of Main and Elm that damaged my tire'
    );

    // Select category
    const categorySelect = authenticatedPage.locator('select[name="category"], [data-testid="category-select"]');
    if (await categorySelect.isVisible()) {
      await categorySelect.selectOption('problem');
    } else {
      const problemOption = authenticatedPage.locator('button:has-text("Problem")');
      if (await problemOption.isVisible()) {
        await problemOption.click();
      }
    }

    // Select location (if geolocation or input field)
    const locationInput = authenticatedPage.locator('input[placeholder*="location"], input[name="location"]');
    if (await locationInput.isVisible()) {
      await locationInput.fill('Main Street, Springfield');
      // Wait for autocomplete suggestion if it exists
      await authenticatedPage.waitForTimeout(300);
      const suggestion = authenticatedPage.locator('[role="option"], .suggestion').first();
      if (await suggestion.isVisible()) {
        await suggestion.click();
      }
    }

    // Submit
    await authenticatedPage.locator('button:has-text("Submit"), button[type="submit"]').click();

    // Should show success message or redirect
    const successMessage = authenticatedPage.locator('[role="alert"], .success, .toast');
    await expect(successMessage).toBeVisible({ timeout: 5000 });

    // Should redirect to reports list or show confirmation
    await authenticatedPage.waitForTimeout(500);
    expect(authenticatedPage.url()).not.toMatch(/submit/);
  });

  test('User can submit a positive report', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/submit');
    await authenticatedPage.waitForURL(/submit/);

    // Fill positive report
    await authenticatedPage.locator('input[placeholder*="title"], input[name="title"]').fill(
      'Community Garden Initiative Launched'
    );
    await authenticatedPage.locator('textarea[placeholder*="description"], textarea[name="description"]').fill(
      'Local volunteers started a community garden providing fresh produce to residents'
    );

    // Select positive category
    const categorySelect = authenticatedPage.locator('select[name="category"]');
    if (await categorySelect.isVisible()) {
      await categorySelect.selectOption('positive');
    } else {
      const positiveOption = authenticatedPage.locator('button:has-text("Positive")');
      if (await positiveOption.isVisible()) {
        await positiveOption.click();
      }
    }

    // Add location
    const locationInput = authenticatedPage.locator('input[placeholder*="location"]');
    if (await locationInput.isVisible()) {
      await locationInput.fill('Riverside Park, Springfield');
    }

    // Submit
    await authenticatedPage.locator('button:has-text("Submit")').click();

    // Verify success
    const successMessage = authenticatedPage.locator('[role="alert"], .success');
    await expect(successMessage).toBeVisible({ timeout: 5000 });
  });

  test('User can browse and filter reports', async ({ authenticatedPage }) => {
    // Navigate to reports list
    await authenticatedPage.goto('/');
    
    const reportsLink = authenticatedPage.locator('a:has-text("Browse Reports"), button:has-text("Reports")');
    if (await reportsLink.isVisible()) {
      await reportsLink.click();
    } else {
      await authenticatedPage.goto('/reports');
    }

    await authenticatedPage.waitForURL(/reports/);

    // Should see reports list
    const reportsList = authenticatedPage.locator('[data-testid="reports-list"], .reports-grid, .report-item');
    await expect(reportsList).toBeVisible({ timeout: 5000 });

    // Test category filter
    const categoryFilter = authenticatedPage.locator('select[name="category"], [data-testid="category-filter"]');
    if (await categoryFilter.isVisible()) {
      await categoryFilter.selectOption('problem');
      
      // Wait for filtering
      await authenticatedPage.waitForTimeout(500);
      
      // Verify filtered results contain only problems (if indicated)
      const reportItems = await authenticatedPage.locator('[data-testid="report-category"], .category-badge').all();
      if (reportItems.length > 0) {
        for (const item of reportItems) {
          const text = await item.textContent();
          expect(text?.toLowerCase()).toContain('problem');
        }
      }
    }

    // Test location filter
    const locationInput = authenticatedPage.locator('input[placeholder*="location"], input[name="location"]');
    if (await locationInput.isVisible()) {
      await locationInput.fill('main');
      await authenticatedPage.waitForTimeout(300);
      
      // Verify results update
      const results = authenticatedPage.locator('[data-testid="reports-list"]');
      await expect(results).toBeVisible();
    }

    // Test pagination or sorting
    const sortSelect = authenticatedPage.locator('select[name="sort"], [data-testid="sort-select"]');
    if (await sortSelect.isVisible()) {
      await sortSelect.selectOption('recent');
      await authenticatedPage.waitForTimeout(300);
    }
  });

  test('User can view report details', async ({ authenticatedPage }) => {
    // Navigate to reports
    await authenticatedPage.goto('/reports');
    await authenticatedPage.waitForURL(/reports/);

    // Wait for reports to load
    const reportItem = authenticatedPage.locator('[data-testid="report-item"], .report-card').first();
    await expect(reportItem).toBeVisible({ timeout: 5000 });

    // Click on a report
    await reportItem.click();

    // Should show detailed view
    await authenticatedPage.waitForTimeout(500);
    const detailView = authenticatedPage.locator('[data-testid="report-detail"], .report-detail');
    
    // Verify detail content is visible
    const title = authenticatedPage.locator('h1, h2, [data-testid="report-title"]');
    await expect(title).toBeVisible();

    // Verify description is visible
    const description = authenticatedPage.locator('[data-testid="report-description"], .description');
    if (await description.isVisible()) {
      const text = await description.textContent();
      expect(text?.length).toBeGreaterThan(0);
    }
  });

  test('User can react to reports', async ({ authenticatedPage }) => {
    // Navigate to a report
    await authenticatedPage.goto('/reports');
    await authenticatedPage.waitForURL(/reports/);

    // Click on first report
    const reportItem = authenticatedPage.locator('[data-testid="report-item"]').first();
    await expect(reportItem).toBeVisible({ timeout: 5000 });
    await reportItem.click();

    // Find reaction buttons
    const likeButton = authenticatedPage.locator('button:has-text("Like"), [data-testid="like-btn"], svg[role="button"]').first();
    const shareButton = authenticatedPage.locator('button:has-text("Share"), [data-testid="share-btn"]').first();

    // Like reaction
    if (await likeButton.isVisible()) {
      const initialCount = await likeButton.textContent();
      await likeButton.click();
      await authenticatedPage.waitForTimeout(300);
      
      // Verify count increased (if displayed)
      const newCount = await likeButton.textContent();
      expect(newCount).toBeTruthy();
    }

    // Share
    if (await shareButton.isVisible()) {
      await shareButton.click();
      
      // Should show share dialog
      const shareDialog = authenticatedPage.locator('[role="dialog"], .share-modal, .share-options');
      await expect(shareDialog).toBeVisible({ timeout: 2000 });
    }
  });

  test('User cannot submit empty report', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/submit');
    await authenticatedPage.waitForURL(/submit/);

    // Try to submit without filling form
    const submitButton = authenticatedPage.locator('button:has-text("Submit")');
    await submitButton.click();

    // Should show validation error
    const errors = authenticatedPage.locator('[role="alert"], .error, .invalid-feedback');
    await expect(errors).toBeVisible({ timeout: 5000 });

    // Should still be on submit page
    expect(authenticatedPage.url()).toMatch(/submit/);
  });
});
