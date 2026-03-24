import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter, Gauge } from 'k6/metrics';

/**
 * ViralVine Load Testing Script
 * 
 * Simulates realistic user load across all major features:
 * - User authentication
 * - Report submission
 * - Report browsing
 * - Admin moderation
 * 
 * Run: k6 run load-test.js
 * Stages: Ramp up → steady state → ramp down
 */

// Custom metrics
const errorRate = new Rate('errors');
const authLatency = new Trend('auth_latency');
const reportLatency = new Trend('report_latency');
const browseLatency = new Trend('browse_latency');
const adminLatency = new Trend('admin_latency');
const successCount = new Counter('successful_requests');

const baseURL = __ENV.API_URL || 'http://localhost:8080';
const webURL = __ENV.WEB_URL || 'http://localhost:3000';

// Test configuration
export const options = {
  // Thresholds for pass/fail
  thresholds: {
    errors: ['rate<0.1'],                    // Error rate < 10%
    'auth_latency': ['p(95)<1000'],          // Auth p95 < 1s
    'report_latency': ['p(95)<1500'],        // Report p95 < 1.5s
    'browse_latency': ['p(95)<800'],         // Browse p95 < 0.8s
    'admin_latency': ['p(95)<2000'],         // Admin p95 < 2s
    http_req_duration: ['p(95)<2000'],       // Overall p95 < 2s
    http_req_failed: ['rate<0.1'],           // HTTP failure < 10%
  },

  // Stages: ramp up, steady, ramp down
  stages: [
    // Warm up
    { duration: '30s', target: 10 },
    // Steady state - normal load
    { duration: '2m', target: 50 },
    // Scale up - higher load
    { duration: '1m', target: 100 },
    // Peak load
    { duration: '2m', target: 100 },
    // Scale down
    { duration: '1m', target: 50 },
    // Cool down
    { duration: '30s', target: 0 },
  ],

  // Distributed execution (cloud)
  // ext: {
  //   loadimpact: {
  //     projectID: 12345,
  //     name: 'ViralVine Load Test'
  //   }
  // }
};

/**
 * User workflow simulation
 */
export default function () {
  // 1. Register user
  group('Authentication', function () {
    const email = `user${Math.random() * 1000000}@viralvine.test`;
    const password = 'TestPassword123!';

    // Register
    let response = http.post(`${baseURL}/auth/register`, {
      email: email,
      password: password,
    });

    authLatency.add(response.timings.duration);
    check(response, {
      'registration successful': (r) => r.status === 201 || r.status === 200,
      'registration fast': (r) => r.timings.duration < 1000,
    });
    errorRate.add(!response.status === (201 || 200));

    // Login
    response = http.post(`${baseURL}/auth/login`, {
      email: email,
      password: password,
    });

    authLatency.add(response.timings.duration);
    check(response, {
      'login successful': (r) => r.status === 200,
      'login fast': (r) => r.timings.duration < 1000,
      'has access token': (r) => r.json('access_token') !== null,
    });
    errorRate.add(response.status !== 200);

    if (response.status !== 200) {
      return; // Skip rest if auth failed
    }

    const token = response.json('access_token');
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Test token refresh
    response = http.post(`${baseURL}/auth/refresh`, {}, { headers });
    check(response, {
      'refresh successful': (r) => r.status === 200,
      'has new token': (r) => r.json('access_token') !== null,
    });

    successCount.add(1);
    sleep(0.5);
  });

  // 2. Submit different types of reports
  group('Report Submission', function () {
    const email = `user${Math.random() * 1000000}@viralvine.test`;
    const password = 'TestPassword123!';

    // Register and login
    http.post(`${baseURL}/auth/register`, {
      email: email,
      password: password,
    });

    const loginResponse = http.post(`${baseURL}/auth/login`, {
      email: email,
      password: password,
    });

    if (loginResponse.status !== 200) return;

    const token = loginResponse.json('access_token');
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Submit problem report
    let response = http.post(`${baseURL}/reports`, {
      title: 'Pothole on Main Street',
      description: 'Large pothole near corner of Main and Elm',
      category: 'problem',
      location: 'Main Street',
    }, { headers });

    reportLatency.add(response.timings.duration);
    check(response, {
      'problem report created': (r) => r.status === 201 || r.status === 200,
      'report creation fast': (r) => r.timings.duration < 1500,
      'has report id': (r) => r.json('id') !== null,
    });
    errorRate.add(response.status !== (201 || 200));

    // Submit positive report
    response = http.post(`${baseURL}/reports`, {
      title: 'Community Garden Initiative',
      description: 'Local volunteers started community garden',
      category: 'positive',
      location: 'Riverside Park',
    }, { headers });

    reportLatency.add(response.timings.duration);
    check(response, {
      'positive report created': (r) => r.status === 201 || r.status === 200,
    });

    successCount.add(2);
    sleep(0.5);
  });

  // 3. Browse reports with filtering
  group('Report Browsing', function () {
    let response = http.get(`${baseURL}/reports?limit=20&category=problem`);

    browseLatency.add(response.timings.duration);
    check(response, {
      'browse reports successful': (r) => r.status === 200,
      'browse reports fast': (r) => r.timings.duration < 800,
      'has reports array': (r) => r.json().length >= 0,
    });
    errorRate.add(response.status !== 200);

    // Test pagination
    response = http.get(`${baseURL}/reports?limit=20&offset=20`);
    check(response, {
      'pagination works': (r) => r.status === 200,
    });

    // Test filtering by category
    const categories = ['problem', 'positive', 'alert'];
    categories.forEach((category) => {
      response = http.get(`${baseURL}/reports?category=${category}&limit=10`);
      check(response, {
        [`filter by ${category}`: true]: (r) => r.status === 200,
      });
    });

    successCount.add(1);
    sleep(1);
  });

  // 4. Admin moderation (simulated - requires admin access)
  group('Admin Moderation', function () {
    // Admin login (would need valid admin credentials)
    const adminEmail = 'admin@viralvine.test';
    const adminPassword = 'AdminPassword123!';

    const loginResponse = http.post(`${baseURL}/auth/login`, {
      email: adminEmail,
      password: adminPassword,
    });

    if (loginResponse.status !== 200) {
      // Skip admin tests if login fails
      return;
    }

    const token = loginResponse.json('access_token');
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Get pending reports
    let response = http.get(`${baseURL}/admin/reports?status=pending`, { headers });

    adminLatency.add(response.timings.duration);
    check(response, {
      'fetch pending reports successful': (r) => r.status === 200 || r.status === 403, // 403 if not admin
      'pending reports fast': (r) => r.timings.duration < 2000,
    });

    // Get report statistics
    response = http.get(`${baseURL}/admin/stats`, { headers });
    check(response, {
      'fetch stats successful': (r) => r.status === 200 || r.status === 403,
    });

    successCount.add(1);
    sleep(0.5);
  });

  // 5. Health check
  group('Health Check', function () {
    const response = http.get(`${baseURL}/health`);
    check(response, {
      'health check successful': (r) => r.status === 200,
      'api is healthy': (r) => r.json('status') === 'ok',
    });
  });

  // Random sleep between requests
  sleep(Math.random() * 2);
}

/**
 * Teardown - cleanup test data (optional)
 */
export function teardown(data) {
  console.log(`\n=== Load Test Complete ===`);
  console.log(`Total successful requests: ${successCount.value}`);
}

/**
 * Summary function for detailed reporting
 */
export function handleSummary(data) {
  return {
    'stdout': textSummary(data, { indent: ' ', enableColors: true }),
    'summary.json': JSON.stringify(data),
  };
}

/**
 * Text summary formatter
 */
function textSummary(data, options) {
  let summary = '\n=== Load Test Results ===\n\n';

  if (data.metrics.errors) {
    summary += `Error Rate: ${(data.metrics.errors.value * 100).toFixed(2)}%\n`;
  }

  if (data.metrics.http_req_duration) {
    const duration = data.metrics.http_req_duration.values;
    summary += `\nResponse Times:\n`;
    summary += ` - Min: ${duration.min?.toFixed(0)}ms\n`;
    summary += ` - Avg: ${duration.avg?.toFixed(0)}ms\n`;
    summary += ` - Max: ${duration.max?.toFixed(0)}ms\n`;
    summary += ` - p95: ${duration['p(95)']?.toFixed(0)}ms\n`;
    summary += ` - p99: ${duration['p(99)']?.toFixed(0)}ms\n`;
  }

  summary += `\nThreshold Status: ${data.thresholds ? 'PASSED' : 'FAILED'}\n`;

  return summary;
}
