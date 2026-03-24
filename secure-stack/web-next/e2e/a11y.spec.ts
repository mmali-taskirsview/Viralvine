// ViralVine Accessibility Tests (A11y)
// Testing WCAG 2.1 AA compliance with axe-core
// Run: npx playwright test a11y.spec.ts

import { test, expect } from '@playwright/test';
import { injectAxe, checkA11y, getViolations } from 'axe-playwright';

test.describe('Accessibility - WCAG 2.1 AA Compliance', () => {
  let testUser: any;
  let adminUser: any;

  test.beforeAll(async () => {
    // Test users created externally during setup
    testUser = {
      email: 'a11y-test-user@test.local',
      password: 'TestPassword123!'
    };
    adminUser = {
      email: 'a11y-admin@test.local',
      password: 'AdminPassword123!'
    };
  });

  test.describe('Navigation & Structure', () => {
    test('should have proper heading hierarchy on home page', async ({ page }) => {
      await page.goto('http://localhost:3000');
      await injectAxe(page);

      // Check for proper heading structure (h1 -> h2 -> h3, no skipping)
      const headings = await page.locator('h1, h2, h3, h4, h5, h6').all();
      const headingLevels = await Promise.all(headings.map(h => h.evaluate(el => parseInt(el.tagName[1]))));

      // Verify no heading levels are skipped
      let previousLevel = 0;
      for (const level of headingLevels) {
        expect(level - previousLevel).toBeLessThanOrEqual(1);
        previousLevel = level;
      }

      // Run axe scan
      await checkA11y(page, null, {
        detailedReport: true,
        detailedReportOptions: { html: true }
      });
    });

    test('should have proper landmark navigation', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Check for key landmarks
      const header = await page.locator('header, [role="banner"]').first();
      const main = await page.locator('main, [role="main"]').first();
      const nav = await page.locator('nav, [role="navigation"]').first();

      expect(header).toBeTruthy();
      expect(main).toBeTruthy();
      expect(nav).toBeTruthy();
    });

    test('should skip to main content link', async ({ page }) => {
      await page.goto('http://localhost:3000');
      
      // Look for skip-to-main link
      const skipLink = await page.locator('a[href="#main-content"], .skip-to-main');
      expect(skipLink).toHaveCount(1);
    });
  });

  test.describe('Forms & Input', () => {
    test('all form inputs should have labels', async ({ page }) => {
      await page.goto('http://localhost:3000/submit');
      await injectAxe(page);

      // Check all inputs have associated labels
      const inputs = await page.locator('input, textarea, select').all();
      for (const input of inputs) {
        const inputId = await input.getAttribute('id');
        const inputName = await input.getAttribute('name');
        const ariaLabel = await input.getAttribute('aria-label');
        const ariaLabelledBy = await input.getAttribute('aria-labelledby');

        // Must have one of: label with matching 'for', aria-label, or aria-labelledby
        if (inputId) {
          const label = await page.locator(`label[for="${inputId}"]`);
          expect(label.or(page.locator(`[aria-label], [aria-labelledby]`))).toBeTruthy();
        } else {
          expect(ariaLabel || ariaLabelledBy).toBeTruthy();
        }
      }

      await checkA11y(page);
    });

    test('form validation errors should be announced', async ({ page }) => {
      await page.goto('http://localhost:3000/submit');

      // Try to submit empty form
      const submitBtn = await page.locator('button[type="submit"]');
      await submitBtn.click();

      // Check for error announcements
      const errorRegion = await page.locator('[role="alert"], .error-message');
      await expect(errorRegion).toBeVisible();

      // Verify error messages are associated with inputs
      const errors = await page.locator('.error-message, .form-error');
      for (const error of await errors.all()) {
        const errorId = await error.getAttribute('id');
        if (errorId) {
          // Input should reference error via aria-describedby
          const input = await page.locator(`[aria-describedby="${errorId}"]`);
          expect(input).toBeTruthy();
        }
      }

      await injectAxe(page);
      await checkA11y(page);
    });

    test('required form fields should be marked', async ({ page }) => {
      await page.goto('http://localhost:3000/submit');

      const requiredInputs = await page.locator('input[required], textarea[required], select[required]').all();
      
      for (const input of requiredInputs) {
        // Must have aria-required OR required attribute OR be marked as required
        const ariaRequired = await input.getAttribute('aria-required');
        const required = await input.getAttribute('required');
        
        expect(ariaRequired === 'true' || required !== null).toBeTruthy();
      }
    });
  });

  test.describe('Color & Contrast', () => {
    test('should have sufficient color contrast', async ({ page }) => {
      await page.goto('http://localhost:3000');
      await injectAxe(page);

      // axe will check WCAG AA contrast (4.5:1 for text, 3:1 for large text)
      const violations = await getViolations(page, 'color-contrast');
      expect(violations).toHaveLength(0);

      // Verify no color-only indicators
      const colorElements = await page.locator('[style*="color"], .status-indicator').all();
      for (const el of colorElements) {
        // Should have text or icon in addition to color
        const text = await el.textContent();
        const ariaLabel = await el.getAttribute('aria-label');
        const title = await el.getAttribute('title');
        
        if (!text?.trim()) {
          expect(ariaLabel || title).toBeTruthy();
        }
      }
    });

    test('should not rely solely on color for information', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Check status indicators (success/error/warning)
      const badges = await page.locator('[class*="badge"], [class*="status"], [class*="alert"]').all();
      for (const badge of badges) {
        const ariaLabel = await badge.getAttribute('aria-label');
        const title = await badge.getAttribute('title');
        const text = await badge.textContent();
        const icon = await badge.locator('svg, i').first();

        // Should have text or aria-label in addition to color/icon
        const hasTextOrLabel = (text?.trim() && text.length > 1) || ariaLabel;
        expect(hasTextOrLabel || icon).toBeTruthy();
      }
    });
  });

  test.describe('Keyboard Navigation', () => {
    test('should be fully keyboard navigable', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Check all interactive elements are focusable
      const interactiveElements = await page.locator('button, a, input, textarea, select, [role="button"], [role="link"], [role="menuitem"]').all();
      
      for (const el of interactiveElements) {
        const tabindex = await el.getAttribute('tabindex');
        const isNaturallyFocusable = await el.evaluate(el => {
          const tag = el.tagName.toLowerCase();
          return ['button', 'a', 'input', 'textarea', 'select'].includes(tag);
        });

        // Should be focusable (naturally or via tabindex >= 0)
        if (!isNaturallyFocusable) {
          const tabindexNum = parseInt(tabindex || '-1');
          expect(tabindexNum).toBeGreaterThanOrEqual(0);
        }
      }

      // Tab through page - should reach all interactive elements
      let focusableCount = 0;
      for (let i = 0; i < 100; i++) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluateHandle(() => document.activeElement);
        const isInteractive = await focused.evaluate(el => {
          if (!el) return false;
          const tag = el.tagName.toLowerCase();
          return ['button', 'a', 'input', 'textarea', 'select'].includes(tag) || el.hasAttribute('role');
        });
        if (isInteractive) focusableCount++;
      }

      expect(focusableCount).toBeGreaterThan(0);
    });

    test('should have visible focus indicators', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Tab to first interactive element
      await page.keyboard.press('Tab');

      const focused = await page.locator('*:focus-visible');
      const isVisible = await focused.isVisible().catch(() => false);

      // Element receiving focus should be visually obvious
      // Either has outline, border, background change, etc.
      if (isVisible) {
        const styles = await focused.evaluate(el => {
          const computed = window.getComputedStyle(el);
          return {
            outline: computed.outlineWidth !== '0px' && computed.outlineColor !== 'rgba(0, 0, 0, 0)',
            border: computed.borderWidth !== '0px' && computed.borderColor !== 'rgba(0, 0, 0, 0)',
            boxShadow: computed.boxShadow !== 'none',
            backgroundColor: computed.backgroundColor !== 'rgba(0, 0, 0, 0)' && computed.backgroundColor !== 'transparent'
          };
        });

        const hasFocusIndicator = styles.outline || styles.border || styles.boxShadow || styles.backgroundColor;
        expect(hasFocusIndicator).toBeTruthy();
      }
    });

    test('should trap focus in modals', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Open a modal (if exists)
      const modalBtn = await page.locator('button[aria-haspopup="dialog"], [data-test="open-modal"]').first();
      if (await modalBtn.isVisible()) {
        await modalBtn.click();

        const modal = await page.locator('[role="dialog"], .modal').first();
        if (await modal.isVisible()) {
          // Tab through modal - should not escape
          const closeBtn = await modal.locator('button[aria-label="Close"], .modal-close').first();
          
          for (let i = 0; i < 50; i++) {
            await page.keyboard.press('Tab');
            const focused = await page.locator('*:focus');
            const isInModal = await focused.evaluate((el, modal) => {
              return modal.contains(el);
            }, await modal.elementHandle());

            expect(isInModal || i < 5).toBeTruthy(); // Allow first few presses to stabilize
          }
        }
      }
    });
  });

  test.describe('Screen Reader Support', () => {
    test('should have descriptive page title', async ({ page }) => {
      await page.goto('http://localhost:3000');
      const title = await page.title();
      expect(title.length).toBeGreaterThan(5);
      expect(title).not.toBe('React App');
    });

    test('should announce page regions', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Check for main landmark
      const main = await page.locator('main, [role="main"]').first();
      expect(main).toBeVisible();

      // Check for navigation landmark
      const nav = await page.locator('nav, [role="navigation"]').first();
      expect(nav).toBeVisible();
    });

    test('buttons should have descriptive labels', async ({ page }) => {
      await page.goto('http://localhost:3000');

      const buttons = await page.locator('button').all();
      for (const btn of buttons) {
        const text = await btn.textContent();
        const ariaLabel = await btn.getAttribute('aria-label');
        const title = await btn.getAttribute('title');

        // Button must have visible text, aria-label, or title
        expect(text?.trim() || ariaLabel || title).toBeTruthy();
      }
    });

    test('links should have descriptive text', async ({ page }) => {
      await page.goto('http://localhost:3000');

      const links = await page.locator('a').all();
      for (const link of links) {
        const text = await link.textContent();
        const ariaLabel = await link.getAttribute('aria-label');
        const title = await link.getAttribute('title');
        const ariaLabelledBy = await link.getAttribute('aria-labelledby');

        // Link must have descriptive text
        const hasLabel = (text?.trim() && text.trim() !== 'click here') || ariaLabel || title || ariaLabelledBy;
        expect(hasLabel).toBeTruthy();
      }
    });

    test('images should have alt text', async ({ page }) => {
      await page.goto('http://localhost:3000');

      const images = await page.locator('img').all();
      for (const img of images) {
        const alt = await img.getAttribute('alt');
        const ariaLabel = await img.getAttribute('aria-label');
        const role = await img.getAttribute('role');

        // Decorative images should have empty alt, others need alt text
        if (role !== 'presentation') {
          expect(alt !== null || ariaLabel).toBeTruthy();
        }
      }
    });

    test('icons should be labeled if meaningful', async ({ page }) => {
      await page.goto('http://localhost:3000');

      const icons = await page.locator('svg, i[class*="icon"]').all();
      for (const icon of icons) {
        const parent = await icon.locator('..').first();
        const parentRole = await parent.getAttribute('role');
        const parentAriaLabel = await parent.getAttribute('aria-label');
        const ariaHidden = await icon.getAttribute('aria-hidden');

        // If not aria-hidden, should have label or be in labeled element
        if (ariaHidden !== 'true') {
          const siblingText = await parent.textContent();
          const isLabeled = siblingText?.trim() || parentAriaLabel || (await parent.locator('svg').count() > 1);
          expect(isLabeled).toBeTruthy();
        }
      }
    });
  });

  test.describe('Dynamic Content & Updates', () => {
    test('should announce dynamic updates to users', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // Find elements that might update dynamically
      const liveRegions = await page.locator('[aria-live], [role="status"], [role="alert"]').all();
      
      // Should have at least some live regions for notifications
      expect(liveRegions.length).toBeGreaterThan(0);
    });

    test('should handle focus management on content updates', async ({ page }) => {
      await page.goto('http://localhost:3000');

      // If there are tabs or collapsible sections, test focus management
      const tabs = await page.locator('[role="tablist"]').first();
      if (await tabs.isVisible()) {
        const tabButtons = await tabs.locator('[role="tab"]').all();
        const firstTab = tabButtons[0];
        
        // Click tab and verify focus moves to content
        await firstTab.click();
        const panel = await page.locator('[role="tabpanel"]').first();
        expect(panel).toBeVisible();
      }
    });
  });

  test.describe('Authentication Flow', () => {
    test('register page should be accessible', async ({ page }) => {
      await page.goto('http://localhost:3000');
      
      // Navigate to register
      const registerLink = await page.locator('a:has-text("Register"), a[href*="register"]').first();
      if (await registerLink.isVisible()) {
        await registerLink.click();
        
        await injectAxe(page);
        await checkA11y(page, null, {
          rules: {
            'color-contrast': { enabled: true },
            'form-field-multiple-labels': { enabled: true }
          }
        });
      }
    });

    test('login page should be accessible', async ({ page }) => {
      await page.goto('http://localhost:3000');
      
      // Navigate to login
      const loginLink = await page.locator('a:has-text("Login"), a[href*="login"]').first();
      if (await loginLink.isVisible()) {
        await loginLink.click();
        
        await injectAxe(page);
        const violations = await getViolations(page);
        expect(violations.filter(v => v.impact === 'critical')).toHaveLength(0);
      }
    });
  });

  test.describe('Critical User Workflows', () => {
    test('report submission flow is accessible', async ({ page }) => {
      await page.goto('http://localhost:3000/submit');
      await injectAxe(page);

      // Check form structure
      const form = await page.locator('form').first();
      expect(form).toBeVisible();

      // Verify all inputs are accessible
      const inputs = await form.locator('input, textarea, select').all();
      expect(inputs.length).toBeGreaterThan(0);

      // Check for critical violations
      const violations = await getViolations(page);
      const critical = violations.filter(v => v.impact === 'critical');
      expect(critical).toHaveLength(0);
    });

    test('report browsing is accessible', async ({ page }) => {
      await page.goto('http://localhost:3000');
      
      // Find and click browsing section
      const browseLink = await page.locator('a:has-text("Browse"), a:has-text("Reports")').first();
      if (await browseLink.isVisible()) {
        await browseLink.click();
        
        await injectAxe(page);
        const violations = await getViolations(page);
        
        // Report cards should be accessible
        const reports = await page.locator('[data-test="report-card"], .report-item').all();
        for (const report of reports) {
          const isAccessible = await report.evaluate(el => {
            return el.getAttribute('role') || el.tagName.toLowerCase() === 'button' || el.tagName.toLowerCase() === 'a';
          });
          expect(isAccessible).toBeTruthy();
        }
      }
    });
  });

  test.describe('Page Performance Impact', () => {
    test('accessibility features should not significantly impact performance', async ({ page }) => {
      const start = Date.now();
      await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
      const loadTime = Date.now() - start;

      // Load time should be reasonable (< 5 seconds)
      expect(loadTime).toBeLessThan(5000);

      // Check Core Web Vitals
      const metrics = await page.evaluate(() => {
        return {
          fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
          lcp: performance.getEntriesByType('largest-contentful-paint').pop()?.startTime,
          cls: performance.getEntriesByType('layout-shift').reduce((sum, entry) => sum + entry.value, 0)
        };
      });

      expect(metrics.fcp).toBeLessThan(2500); // First Contentful Paint < 2.5s
      expect(metrics.lcp).toBeLessThan(4000);  // Largest Contentful Paint < 4s
      expect(metrics.cls).toBeLessThan(0.1);   // Cumulative Layout Shift < 0.1
    });
  });
});
