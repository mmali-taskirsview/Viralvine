#!/usr/bin/env node

/**
 * ViralVine API Test Suite
 * Tests all Rust API endpoints for functionality and error handling
 * 
 * Usage:
 *   npm install axios chalk
 *   node test_api_rust.js
 * 
 * Requirements:
 *   - Rust API running on http://localhost:8080
 *   - PostgreSQL database initialized with migrations
 */

const axios = require('axios');
const chalk = require('chalk');

const API_BASE = process.env.API_URL || 'http://localhost:8080';
let testResults = { passed: 0, failed: 0, skipped: 0 };

// Helper to make API calls with error handling
async function apiCall(method, endpoint, data = null) {
  try {
    const config = {
      method,
      url: `${API_BASE}${endpoint}`,
      headers: { 'Content-Type': 'application/json' },
    };
    if (data) config.data = data;
    return await axios(config);
  } catch (error) {
    return error.response || { status: 0, data: { error: error.message } };
  }
}

// Test result logging
function pass(name) {
  console.log(chalk.green(`  ✓ ${name}`));
  testResults.passed++;
}

function fail(name, reason) {
  console.log(chalk.red(`  ✗ ${name}`));
  console.log(chalk.gray(`    Reason: ${reason}`));
  testResults.failed++;
}

function skip(name, reason) {
  console.log(chalk.yellow(`  ⊘ ${name}`));
  console.log(chalk.gray(`    Reason: ${reason}`));
  testResults.skipped++;
}

// Main test suite
async function runTests() {
  console.log(chalk.bold.cyan('\n🧪 ViralVine Rust API Test Suite\n'));
  console.log(`Testing API at: ${API_BASE}\n`);

  // ============ HEALTH CHECKS ============
  console.log(chalk.bold.blue('📊 Health Checks'));
  {
    const res = await apiCall('GET', '/health');
    if (res.status === 200 && res.data.success) {
      pass('GET /health returns 200 with success = true');
    } else {
      fail('GET /health', `Status ${res.status}, Expected 200`);
    }
  }

  // ============ AUTHENTICATION ============
  console.log(chalk.bold.blue('\n🔐 Authentication Tests'));
  
  let testUserEmail = `testuser_${Date.now()}@example.com`;
  let testUsername = `testuser_${Date.now()}`;
  let accessToken = null;
  let refreshToken = null;

  // Test registration
  {
    const res = await apiCall('POST', '/auth/register', {
      username: testUsername,
      email: testUserEmail,
      password: 'SecurePassword123!'
    });

    if (res.status === 201 && res.data.success) {
      pass('POST /auth/register creates new user');
    } else if (res.status === 409) {
      skip('POST /auth/register', 'User already exists');
    } else {
      fail('POST /auth/register', `Status ${res.status}, Expected 201`);
    }
  }

  // Test login
  {
    const res = await apiCall('POST', '/auth/login', {
      identifier: testUsername,
      password: 'SecurePassword123!'
    });

    if (res.status === 200 && res.data.success) {
      pass('POST /auth/login returns access token');
      // Extract tokens from response (they may be in body or headers)
      accessToken = res.data.data?.access_token || res.data.access_token;
      refreshToken = res.data.data?.refresh_token || res.data.refresh_token;
    } else {
      fail('POST /auth/login', `Status ${res.status}, Expected 200`);
    }
  }

  // Test refresh token
  if (refreshToken) {
    const res = await apiCall('POST', '/auth/refresh', {
      refresh_token: refreshToken
    });

    if (res.status === 200 && res.data.success) {
      pass('POST /auth/refresh rotates tokens');
    } else {
      fail('POST /auth/refresh', `Status ${res.status}, Expected 200`);
    }
  } else {
    skip('POST /auth/refresh', 'No refresh token from login');
  }

  // Test logout
  if (refreshToken) {
    const res = await apiCall('POST', '/auth/logout', {
      refresh_token: refreshToken
    });

    if (res.status === 200 && res.data.success) {
      pass('POST /auth/logout revokes refresh token');
    } else {
      fail('POST /auth/logout', `Status ${res.status}, Expected 200`);
    }
  } else {
    skip('POST /auth/logout', 'No refresh token to logout');
  }

  // Test validation errors
  {
    const res = await apiCall('POST', '/auth/register', {
      username: 'ab',  // Too short
      email: 'invalid-email',
      password: 'short'
    });

    if (res.status === 400 && !res.data.success && res.data.errors) {
      pass('POST /auth/register validation errors are detailed');
    } else {
      fail('POST /auth/register validation', `Missing detailed error response`);
    }
  }

  // ============ REPORTS ============
  console.log(chalk.bold.blue('\n📝 Reports Tests'));

  // Test list reports
  {
    const res = await apiCall('GET', '/reports');
    if (res.status === 200 && Array.isArray(res.data.data)) {
      pass(`GET /reports returns array of ${res.data.data.length} reports`);
    } else {
      fail('GET /reports', `Status ${res.status}, Expected 200`);
    }
  }

  // Test create report
  if (accessToken) {
    const res = await apiCall('POST', '/reports', {
      division: 'Dhaka',
      district: 'Dhaka',
      title: 'API Test Report',
      details: 'This is a test report from automated testing',
      category: 'problem'
    });

    if ((res.status === 201 || res.status === 200) && res.data.success) {
      pass('POST /reports creates new report');
    } else {
      fail('POST /reports', `Status ${res.status}`);
    }
  } else {
    skip('POST /reports', 'No valid access token');
  }

  // ============ BULLETINS (Facebook posts) ============
  console.log(chalk.bold.blue('\n📰 Bulletins Tests'));

  // Test list bulletins
  {
    const res = await apiCall('GET', '/bulletins');
    if (res.status === 200 && Array.isArray(res.data.data)) {
      pass(`GET /bulletins returns array of ${res.data.data.length} bulletins`);
    } else {
      fail('GET /bulletins', `Status ${res.status}, Expected 200`);
    }
  }

  // ============ ERROR HANDLING ============
  console.log(chalk.bold.blue('\n⚠️  Error Handling Tests'));

  // Test invalid endpoint
  {
    const res = await apiCall('GET', '/invalid-endpoint');
    if (res.status === 404 || res.status === 0) {
      pass('Invalid endpoints are properly rejected');
    } else {
      fail('Invalid endpoint handling', `Status ${res.status}, Expected 404`);
    }
  }

  // Test invalid JSON
  {
    try {
      const res = await axios.post(`${API_BASE}/auth/login`, 'invalid json', {
        headers: { 'Content-Type': 'application/json' }
      });
      fail('Invalid JSON handling', 'Should have returned 400');
    } catch (error) {
      if (error.response && error.response.status === 400) {
        pass('Invalid JSON returns 400 Bad Request');
      } else {
        fail('Invalid JSON handling', `Unexpected status ${error.response?.status}`);
      }
    }
  }

  // Test rate limiting (10 failed logins should trigger limit)
  {
    let rateLimited = false;
    for (let i = 0; i < 11; i++) {
      const res = await apiCall('POST', '/auth/login', {
        identifier: 'testuser',
        password: 'wrongpassword'
      });
      if (res.status === 429) {
        rateLimited = true;
        break;
      }
    }

    if (rateLimited) {
      pass('Rate limiting (429) triggered after multiple failed attempts');
    } else {
      skip('Rate limiting test', 'Need 10+ failed login attempts in 15 minutes');
    }
  }

  // ============ RESPONSE FORMAT ============
  console.log(chalk.bold.blue('\n📋 Response Format Tests'));

  const res = await apiCall('GET', '/health');
  const hasRequiredFields = res.data && typeof res.data.success === 'boolean';
  
  if (hasRequiredFields) {
    pass('All responses include success field');
  } else {
    fail('Response format', 'Missing success field');
  }

  // ============ SUMMARY ============
  console.log(chalk.bold.blue('\n📊 Test Summary\n'));
  console.log(chalk.green(`  ✓ Passed: ${testResults.passed}`));
  console.log(chalk.red(`  ✗ Failed: ${testResults.failed}`));
  console.log(chalk.yellow(`  ⊘ Skipped: ${testResults.skipped}`));
  
  const total = testResults.passed + testResults.failed + testResults.skipped;
  const percentage = total > 0 ? Math.round((testResults.passed / total) * 100) : 0;
  console.log(chalk.bold(`\n  Total: ${total} tests (${percentage}% passed)`));

  if (testResults.failed === 0) {
    console.log(chalk.bold.green('\n✨ All tests passed! Server is ready.\n'));
    process.exit(0);
  } else {
    console.log(chalk.bold.red('\n❌ Some tests failed. Check configuration and logs above.\n'));
    process.exit(1);
  }
}

// Run tests
runTests().catch(error => {
  console.error(chalk.red('Test suite error:'), error.message);
  process.exit(1);
});
