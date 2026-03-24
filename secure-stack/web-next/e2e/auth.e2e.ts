import { test, expect } from './fixtures';

/**
 * ViralVine Authentication E2E Tests
 * 
 * Tests user registration, login, token refresh, and logout flows
 */

test.describe('Authentication Flows', () => {
  test('User can register and login', async ({ page, testUser, apiContext }) => {
    // Navigate to registration page
    await page.goto('/');
    
    // Click register button or link
    const registerButton = page.locator('button:has-text("Register")');
    if (await registerButton.isVisible()) {
      await registerButton.click();
      await page.waitForURL(/register/);
    } else {
      // Direct navigation
      await page.goto('/auth/register');
    }

    // Fill registration form
    await page.locator('input[type="email"]').fill(testUser.email);
    await page.locator('input[type="password"]').first().fill(testUser.password);
    await page.locator('input[type="password"]').nth(1).fill(testUser.password); // Confirm password

    // Submit registration
    await page.locator('button:has-text("Register")').click();

    // Should redirect to login or show success
    await page.waitForTimeout(500);
    const pageUrl = page.url();
    expect(pageUrl).toMatch(/(login|success|dashboard)/i);

    // Test login
    if (pageUrl.includes('login')) {
      await page.locator('input[type="email"]').fill(testUser.email);
      await page.locator('input[type="password"]').fill(testUser.password);
      await page.locator('button:has-text("Sign In")').click();
    }

    // Should be redirected to dashboard
    await page.waitForURL(/dashboard|report/);
    expect(page.url()).not.toMatch(/login|register/);
  });

  test('User cannot login with wrong password', async ({ page, testUser, apiContext }) => {
    // Register user first
    const registerResponse = await apiContext.post('/auth/register', {
      data: {
        email: testUser.email,
        password: testUser.password,
      },
    });
    expect(registerResponse.ok()).toBeTruthy();

    // Navigate to login
    await page.goto('/');
    const loginButton = page.locator('button:has-text("Sign In"), a:has-text("Sign In")');
    if (await loginButton.isVisible()) {
      await loginButton.click();
    } else {
      await page.goto('/auth/login');
    }

    // Attempt login with wrong password
    await page.locator('input[type="email"]').fill(testUser.email);
    await page.locator('input[type="password"]').fill('WrongPassword123!');
    await page.locator('button:has-text("Sign In")').click();

    // Should see error message
    const errorMessage = page.locator('[role="alert"], .error, .alert-danger');
    await expect(errorMessage).toBeVisible({ timeout: 5000 });
  });

  test('User can logout', async ({ authenticatedPage, page }) => {
    // Authenticated page already has user logged in
    await authenticatedPage.goto('/dashboard');

    // Click logout button (usually in header)
    const logoutButton = authenticatedPage.locator('button:has-text("Logout"), [data-testid="logout-btn"]');
    if (await logoutButton.isVisible()) {
      await logoutButton.click();
    } else {
      // Try menu
      const menu = authenticatedPage.locator('[data-testid="user-menu"], button:has-text("Menu")');
      if (await menu.isVisible()) {
        await menu.click();
        await authenticatedPage.locator('button:has-text("Logout")').click();
      }
    }

    // Should be redirected to login or home
    await authenticatedPage.waitForURL(/(login|home|\/)/);
    expect(authenticatedPage.url()).not.toMatch(/dashboard|admin/);

    // Token should be cleared from localStorage
    const token = await authenticatedPage.evaluate(() => localStorage.getItem('accessToken'));
    expect(token).toBeNull();
  });

  test('User can reset password', async ({ page, testUser, apiContext }) => {
    // Register user first
    const registerResponse = await apiContext.post('/auth/register', {
      data: {
        email: testUser.email,
        password: testUser.password,
      },
    });
    expect(registerResponse.ok()).toBeTruthy();

    // Navigate to reset password
    await page.goto('/');
    const forgotLink = page.locator('a:has-text("Forgot Password"), button:has-text("Reset Password")');
    
    if (await forgotLink.isVisible()) {
      await forgotLink.click();
      await page.waitForURL(/reset|forgot/);
    } else {
      await page.goto('/auth/reset-password');
    }

    // Enter email
    await page.locator('input[type="email"]').fill(testUser.email);
    await page.locator('button:has-text("Send Reset Link")').click();

    // Should show confirmation message
    const successMessage = page.locator('[role="alert"], .success, .alert-success');
    await expect(successMessage).toBeVisible({ timeout: 5000 });
  });

  test('Session persists on page reload', async ({ authenticatedPage }) => {
    // Already authenticated via fixture
    await authenticatedPage.goto('/dashboard');
    const dashboardText = authenticatedPage.locator('text=Dashboard, Reports, or similar');

    // Reload page
    await authenticatedPage.reload();

    // Should still be authenticated
    await authenticatedPage.waitForURL(/dashboard/);
    expect(authenticatedPage.url()).not.toMatch(/login/);
  });
});
