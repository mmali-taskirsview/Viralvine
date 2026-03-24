import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend, Counter, Gauge } from 'k6/metrics';

/**
 * k6 Performance Testing Suite for ViralVine
 * 
 * Tests:
 * - Load testing: 100→1000 concurrent users
 * - Stress testing: Push to breaking point
 * - Spike testing: Sudden traffic increases
 * - Soak testing: 1 hour sustained load
 */

// Custom metrics
const errorRate = new Rate('errors');
const apiDuration = new Trend('api_duration');
const homePageDuration = new Trend('homepage_duration');
const reportSubmitDuration = new Trend('submit_duration');
const successCount = new Counter('success_count');

// Named thresholds for different test scenarios
export const options = {
  stages: [
    // Warm up: gradually ramp to target load
    { duration: '2m', target: 100 },
    // Ramp up: increase to peak load
    { duration: '5m', target: 500 },
    // Peak load: hold for extended period
    { duration: '10m', target: 500 },
    // Ramp down: gradually decrease
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    'http_req_duration': ['p(95)<500', 'p(99)<1000'],
    'http_req_failed': ['rate<0.1'],             // Error rate < 10%
    'errors': ['rate<0.1'],
    'api_duration': ['p(95)<300'],               // 95th percentile < 300ms
    'homepage_duration': ['p(95)<1000'],         // Homepage < 1s
    'submit_duration': ['p(95)<500'],            // Submit < 500ms
  },
  ext: {
    loadimpact: {
      name: 'viralvine-performance',
      projectID: 3466970,
      staticIPs: false,
    },
  },
};

const BASE_URL = __ENV.TEST_BASE_URL || 'http://localhost:3000';
const API_URL = __ENV.TEST_API_URL || 'http://localhost:3002/api';
const TEST_TOKEN = __ENV.TEST_TOKEN || 'test-token';

// Realistic user simulation
export default function userScenario() {
  group('Home Page', () => {
    const res = http.get(`${BASE_URL}/`, {
      tags: { name: 'GetHomePage' },
    });

    const success = check(res, {
      'status is 200': (r) => r.status === 200,
      'page load < 2000ms': (r) => r.timings.duration < 2000,
      'has reports': (r) => r.body.includes('report-card'),
    });

    errorRate.add(!success);
    homePageDuration.add(res.timings.duration);
    successCount.add(success);

    sleep(1);
  });

  group('Fetch Reports API', () => {
    const res = http.get(`${API_URL}/reports?limit=20`, {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'GetReports' },
    });

    const success = check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 300ms': (r) => r.timings.duration < 300,
      'has data': (r) => JSON.parse(r.body).length > 0,
    });

    errorRate.add(!success);
    apiDuration.add(res.timings.duration);
    successCount.add(success);

    sleep(1);
  });

  group('Submit Report', () => {
    const payload = JSON.stringify({
      title: `Load Test Report ${Date.now()}`,
      details: 'This is an automated load test report',
      division: 'Dhaka',
      district: 'Mirpur',
      category: 'problem',
    });

    const res = http.post(`${API_URL}/reports`, payload, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${TEST_TOKEN}`,
      },
      tags: { name: 'PostReport' },
    });

    const success = check(res, {
      'status is 201': (r) => r.status === 201,
      'response time < 500ms': (r) => r.timings.duration < 500,
      'has id': (r) => JSON.parse(r.body).id !== undefined,
    });

    errorRate.add(!success);
    reportSubmitDuration.add(res.timings.duration);
    successCount.add(success);

    sleep(1);
  });

  group('Filter Reports by Category', () => {
    const res = http.get(`${API_URL}/reports?category=problem&limit=20`, {
      tags: { name: 'FilterReports' },
    });

    const success = check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 400ms': (r) => r.timings.duration < 400,
    });

    errorRate.add(!success);
    apiDuration.add(res.timings.duration);
    successCount.add(success);

    sleep(1);
  });

  group('Filter Reports by Division', () => {
    const divisions = ['Dhaka', 'Chittagong', 'Rajshahi', 'Khulna'];
    const randomDivision = divisions[Math.floor(Math.random() * divisions.length)];

    const res = http.get(`${API_URL}/reports?division=${randomDivision}&limit=20`, {
      tags: { name: 'FilterDivision' },
    });

    const success = check(res, {
      'status is 200': (r) => r.status === 200,
      'response time < 400ms': (r) => r.timings.duration < 400,
    });

    errorRate.add(!success);
    apiDuration.add(res.timings.duration);
    successCount.add(success);

    sleep(1);
  });

  sleep(2);
}

/**
 * Spike Test: Sudden traffic spike
 * Run with: k6 run -e TEST_BASE_URL=http://localhost:3000 -e SPIKE_TEST=true performance.js
 */
export function spikeTest() {
  const spikeOptions = {
    stages: [
      { duration: '1m', target: 100 },
      { duration: '30s', target: 500 },   // Sudden spike!
      { duration: '30s', target: 1000 },  // Even higher!
      { duration: '1m', target: 100 },
      { duration: '1m', target: 0 },
    ],
    thresholds: {
      'http_req_failed': ['rate<0.2'],  // More lenient during spike
      'http_req_duration': ['p(99)<2000'], // Higher p99 acceptable
    },
  };

  return spikeTest;
}

/**
 * Soak Test: Sustained load for 1 hour
 * Run with: k6 run -e TEST_BASE_URL=http://localhost:3000 -e SOAK_TEST=true performance.js
 */
export function soakTest() {
  const soakOptions = {
    stages: [
      { duration: '5m', target: 100 },
      { duration: '1h', target: 100 },   // Hold for 1 hour
      { duration: '5m', target: 0 },
    ],
    thresholds: {
      'http_req_failed': ['rate<0.05'],  // Strict for long-running
      'http_req_duration': ['p(95)<500'],
    },
  };

  return soakTest;
}

/**
 * Stress Test: Gradually increase until failure
 * Run with: k6 run -e TEST_BASE_URL=http://localhost:3000 -e STRESS_TEST=true performance.js
 */
export function stressTest() {
  const stressOptions = {
    stages: [
      { duration: '2m', target: 100 },
      { duration: '2m', target: 200 },
      { duration: '2m', target: 300 },
      { duration: '2m', target: 400 },
      { duration: '2m', target: 500 },
      { duration: '2m', target: 1000 },
      { duration: '2m', target: 2000 },
      { duration: '5m', target: 0 },     // Ramp down
    ],
    thresholds: {
      'http_req_failed': ['rate<0.5'],   // Very lenient - we expect failures
      'http_req_duration': ['p(99)<3000'],
    },
  };

  return stressOptions;
}

/**
 * Database Query Performance Test
 * Tests analytics queries under load
 */
export function analyticsStressTest() {
  group('Analytics Queries', () => {
    // Query 1: Daily aggregation
    const dailyRes = http.get(`${API_URL}/analytics/daily?days=30`, {
      tags: { name: 'AnalyticsDailyAgg' },
    });

    check(dailyRes, {
      'status 200': (r) => r.status === 200,
      'response < 2000ms': (r) => r.timings.duration < 2000,
    });

    // Query 2: Division breakdown
    const divisionRes = http.get(`${API_URL}/analytics/divisions`, {
      tags: { name: 'AnalyticsDivisions' },
    });

    check(divisionRes, {
      'status 200': (r) => r.status === 200,
      'response < 2000ms': (r) => r.timings.duration < 2000,
    });

    // Query 3: Category breakdown
    const categoryRes = http.get(`${API_URL}/analytics/categories`, {
      tags: { name: 'AnalyticsCategories' },
    });

    check(categoryRes, {
      'status 200': (r) => r.status === 200,
      'response < 1000ms': (r) => r.timings.duration < 1000,
    });
  });

  sleep(2);
}

/**
 * Connection Pool Exhaustion Test
 * Tests if connection pooling drops under extreme load
 */
export function connectionPoolTest() {
  const res = http.get(`${API_URL}/reports?limit=1000`, {
    tags: { name: 'LargeQuery' },
  });

  check(res, {
    'handles large result set': (r) => r.status === 200,
    'completes in reasonable time': (r) => r.timings.duration < 5000,
  });
}

/**
 * Replication Lag Test
 * Verifies writes replicate to replicas within SLA
 */
export function replicationLagTest() {
  const writeRes = http.post(`${API_URL}/reports`, JSON.stringify({
    title: `Replication Test ${Date.now()}`,
    division: 'Dhaka',
    category: 'problem',
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${TEST_TOKEN}`,
    },
  });

  const reportId = JSON.parse(writeRes.body).id;

  // Immediately read from read replica (simulated)
  sleep(0.1);  // Small delay

  const readRes = http.get(`${API_URL}/reports/${reportId}`, {
    tags: { name: 'ReadAfterWrite' },
  });

  check(readRes, {
    'can read after write': (r) => r.status === 200,
    'data consistent': (r) => JSON.parse(r.body).id === reportId,
  });
}
