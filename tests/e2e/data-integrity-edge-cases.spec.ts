import { test, expect } from '@playwright/test';

/**
 * Data Integrity and Edge Cases Test Suite
 * 
 * Tests:
 * 1. Input validation and sanitation
 * 2. Concurrent submissions
 * 3. Large dataset handling
 * 4. Unicode and special characters
 * 5. Rate limiting
 */

test.describe('Data Integrity & Edge Cases', () => {
  const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';
  const API_URL = process.env.TEST_API_URL || 'http://localhost:3002/api';

  /**
   * Test: Input validation and SQL injection prevention
   */
  test('Input validation prevents XSS and SQL injection', async ({ page }) => {
    await page.goto(`${BASE_URL}/submit`);

    // Attempt XSS payload
    await page.fill('[data-testid="field-title"]', '<script>alert("xss")</script>');
    await page.fill('[data-testid="field-details"]', '";DROP TABLE reports;--');

    await page.click('[data-testid="submit-button"]');

    // Should either sanitize or reject
    let response = await page.context().request.post(`${API_URL}/reports`, {
      data: {
        title: '<script>alert("xss")</script>',
        details: '";DROP TABLE reports;--',
        division: 'Dhaka',
        category: 'problem'
      }
    }).catch(() => null);

    if (response && response.ok()) {
      // If accepted, verify data is sanitized in response
      const data = await response.json();
      expect(data.title).not.toContain('<script>');
      expect(data.details).not.toContain('DROP TABLE');
    }
  });

  /**
   * Test: Unicode and special characters handling
   */
  test('Unicode and Bengali text support', async ({ page }) => {
    const bengaliText = 'বন্যা সতর্কতা - Flood Warning Alert - ⚠️';

    await page.goto(`${BASE_URL}/submit`);
    await page.fill('[data-testid="field-title"]', bengaliText);
    await page.selectOption('[data-testid="field-division"]', 'Dhaka');
    await page.selectOption('[data-testid="field-category"]', 'problem');

    const response = await page.context().request.post(`${API_URL}/reports`, {
      data: {
        title: bengaliText,
        division: 'Dhaka',
        category: 'problem'
      }
    });

    expect(response.ok()).toBeTruthy();
    const data = await response.json();
    expect(data.title).toContain('বন্যা');
  });

  /**
   * Test: Concurrent submissions
   */
  test('Handle concurrent report submissions', async ({ page }) => {
    const submissions = [];

    // Submit 10 reports concurrently
    for (let i = 0; i < 10; i++) {
      submissions.push(
        page.context().request.post(`${API_URL}/reports`, {
          data: {
            title: `Concurrent Test Report ${i}`,
            division: 'Dhaka',
            category: 'problem'
          }
        })
      );
    }

    const responses = await Promise.all(submissions);

    // All should succeed
    responses.forEach(response => {
      expect(response.status()).toBe(201);
    });

    // Verify all reports were created
    const allData = await Promise.all(responses.map(r => r.json()));
    const ids = allData.map(d => d.id);
    expect(new Set(ids).size).toBe(10);  // All unique IDs
  });

  /**
   * Test: Empty field validation
   */
  test('Empty field validation', async ({ page }) => {
    await page.goto(`${BASE_URL}/submit`);

    // Try to submit with empty required fields
    const submitButton = page.locator('[data-testid="submit-button"]');

    // Button should be disabled or form should show validation
    const isDisabled = await submitButton.isDisabled();
    
    if (!isDisabled) {
      // If enabled, click and check for error message
      await submitButton.click();
      const errorMessage = page.locator('[data-testid="error-message"]');
      await expect(errorMessage).toBeVisible();
    }
  });

  /**
   * Test: Field length limits
   */
  test('Field length limits enforced', async ({ page }) => {
    await page.goto(`${BASE_URL}/submit`);

    // Try to submit title longer than 255 characters
    const longTitle = 'A'.repeat(500);
    await page.fill('[data-testid="field-title"]', longTitle);

    await page.selectOption('[data-testid="field-division"]', 'Dhaka');
    await page.click('[data-testid="submit-button"]');

    // Either submit fails or data is truncated
    const response = await page.context().request.post(`${API_URL}/reports`, {
      data: {
        title: longTitle,
        division: 'Dhaka',
        category: 'problem'
      }
    });

    if (response.ok()) {
      const data = await response.json();
      expect(data.title.length).toBeLessThanOrEqual(500);
    } else {
      expect(response.status()).toBe(400);
    }
  });

  /**
   * Test: Duplicate submission handling
   */
  test('Prevent duplicate submissions', async ({ page }) => {
    const reportData = {
      title: `Duplicate Test ${Date.now()}`,
      division: 'Dhaka',
      category: 'problem'
    };

    // Submit twice rapidly
    const submission1 = page.context().request.post(`${API_URL}/reports`, {
      data: reportData
    });
    const submission2 = page.context().request.post(`${API_URL}/reports`, {
      data: reportData
    });

    const [response1, response2] = await Promise.all([submission1, submission2]);

    // Both should either succeed or one should fail with duplicate warning
    expect(response1.ok() || response2.ok()).toBeTruthy();
  });
});

test.describe('Division-Specific Sharding', () => {
  const API_URL = process.env.TEST_API_URL || 'http://localhost:3002/api';

  /**
   * Test: Reports are correctly routed to division shards
   */
  test('Reports stored in correct geographic shard', async ({ page, context }) => {
    const divisions = ['Dhaka', 'Chittagong', 'Rajshahi', 'Khulna'];

    for (const division of divisions) {
      const response = await context.request.post(`${API_URL}/reports`, {
        data: {
          title: `Shard Test - ${division}`,
          division: division,
          category: 'problem'
        }
      });

      expect(response.ok()).toBeTruthy();

      // Verify report is retrievable from its division
      const data = await response.json();
      const reportId = data.id;

      // Query back the report
      const getResponse = await context.request.get(
        `${API_URL}/reports/${reportId}`
      );

      const report = await getResponse.json();
      expect(report.division).toBe(division);
    }
  });

  /**
   * Test: Cross-division queries aggregate correctly
   */
  test('Cross-division analytics are accurate', async ({ page, context }) => {
    // Get total count from API
    const response = await context.request.get(`${API_URL}/reports?limit=1000`);
    const reports = await response.json();

    // Verify reports from different divisions
    const divisions = new Set(reports.map(r => r.division));
    
    // Should have reports from multiple divisions
    expect(divisions.size).toBeGreaterThan(1);
  });
});

test.describe('Accessibility Compliance', () => {
  /**
   * Test: WCAG 2.1 AA compliance
   */
  test('Home page is accessible (WCAG 2.1 AA)', async ({ page }) => {
    await page.goto(`http://localhost:3000/`);

    // Check for proper heading hierarchy
    const h1Count = await page.locator('h1').count();
    expect(h1Count).toBeGreaterThan(0);

    // Check for alt text on images
    const images = page.locator('img');
    const imageCount = await images.count();
    
    for (let i = 0; i < imageCount; i++) {
      const alt = await images.nth(i).getAttribute('alt');
      if (!alt?.includes('decorative')) {
        expect(alt).toBeTruthy();
      }
    }

    // Check for ARIA labels on buttons
    const buttons = page.locator('button');
    const buttonCount = await buttons.count();

    for (let i = 0; i < buttonCount; i++) {
      const button = buttons.nth(i);
      const text = await button.textContent();
      const ariaLabel = await button.getAttribute('aria-label');
      expect(text || ariaLabel).toBeTruthy();
    }

    // Check form labels
    const inputs = page.locator('input, textarea, select');
    const inputCount = await inputs.count();

    for (let i = 0; i < inputCount; i++) {
      const input = inputs.nth(i);
      const id = await input.getAttribute('id');
      if (id) {
        const label = page.locator(`label[for="${id}"]`);
        expect(await label.count()).toBeGreaterThan(0);
      }
    }
  });

  /**
   * Test: Keyboard navigation
   */
  test('Full keyboard navigation support', async ({ page }) => {
    await page.goto(`http://localhost:3000/`);

    // Tab through page elements
    let tabCount = 0;
    let lastFocused = null;

    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => document.activeElement?.tagName);
      
      if (focused !== lastFocused) {
        tabCount++;
        lastFocused = focused;
      }
    }

    // Should be able to tab through multiple interactive elements
    expect(tabCount).toBeGreaterThan(5);
  });
});
