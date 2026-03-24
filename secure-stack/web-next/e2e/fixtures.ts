import { test as baseTest, APIRequestContext, BrowserContext } from '@playwright/test';

/**
 * ViralVine E2E Test Fixtures
 * Provides authenticated context and API helpers
 */

interface E2EFixtures {
  authenticatedPage: any;
  apiContext: APIRequestContext;
  testUser: {
    email: string;
    password: string;
    token?: string;
  };
  adminUser: {
    email: string;
    password: string;
    token?: string;
  };
}

export const test = baseTest.extend<E2EFixtures>({
  // Test user fixture
  testUser: async ({}, use) => {
    const testUser = {
      email: `test-${Date.now()}@viralvine.test`,
      password: 'TestPassword123!',
      token: undefined,
    };
    await use(testUser);
  },

  // Admin user fixture
  adminUser: async ({}, use) => {
    const adminUser = {
      email: `admin-${Date.now()}@viralvine.test`,
      password: 'AdminPassword123!',
      token: undefined,
    };
    await use(adminUser);
  },

  // API request context
  apiContext: async ({ playwright }, use) => {
    const context = await playwright.request.newContext({
      baseURL: process.env.API_URL || 'http://localhost:8080',
    });
    await use(context);
    await context.dispose();
  },

  // Authenticated page with logged-in user
  authenticatedPage: async ({ page, testUser, apiContext }, use) => {
    // Register user via API
    const registerResponse = await apiContext.post('/auth/register', {
      data: {
        email: testUser.email,
        password: testUser.password,
      },
    });
    
    if (registerResponse.ok()) {
      // Login via API to get token
      const loginResponse = await apiContext.post('/auth/login', {
        data: {
          email: testUser.email,
          password: testUser.password,
        },
      });

      if (loginResponse.ok()) {
        const loginData = await loginResponse.json();
        testUser.token = loginData.access_token;

        // Store token in localStorage for page
        await page.goto('/');
        await page.evaluate((token) => {
          localStorage.setItem('accessToken', token);
        }, testUser.token);
      }
    }

    await use(page);
  },
});

export { expect } from '@playwright/test';
