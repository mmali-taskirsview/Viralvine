// Performance Optimization Guide & Baseline Tests
// Establishes performance benchmarks and identifies optimization opportunities
// Uses data from load testing (k6) and monitoring (Prometheus)

import http from 'k6/http';
import { check, sleep } from 'k6';

// Performance baseline thresholds (from load testing phase 8)
const PERFORMANCE_THRESHOLDS = {
  // API Response Times (p95)
  auth: 1000,           // 1 second
  reports: 1500,        // 1.5 seconds
  browse: 800,          // 0.8 seconds
  admin: 2000,          // 2 seconds
  
  // HTTP Status
  errorRate: 0.05,      // 5% max
  
  // Page Load
  firstContentfulPaint: 2500,  // 2.5s
  largestContentfulPaint: 4000, // 4s
  cumulativeLayoutShift: 0.1,   // 0.1
  
  // Database
  dbQueryP95: 2000,     // 2 seconds
  dbConnectionPool: 0.9, // 90% utilization threshold
};

export const options = {
  stages: [
    { duration: '30s', target: 5 },   // Ramp-up: 5 users
    { duration: '2m', target: 20 },   // Steady: 20 users
    { duration: '1m', target: 50 },   // Scale: 50 users
  ],
  thresholds: {
    'http_req_duration{type:auth}': [`p(95)<${PERFORMANCE_THRESHOLDS.auth}`],
    'http_req_duration{type:reports}': [`p(95)<${PERFORMANCE_THRESHOLDS.reports}`],
    'http_req_duration{type:browse}': [`p(95)<${PERFORMANCE_THRESHOLDS.browse}`],
    'http_req_duration{type:admin}': [`p(95)<${PERFORMANCE_THRESHOLDS.admin}`],
    http_req_failed: [`rate<${PERFORMANCE_THRESHOLDS.errorRate}`],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000';
const FRONTEND_URL = __ENV.FRONTEND_URL || 'http://localhost:3000';

// Test users
const testUser = {
  email: 'perf-test@example.com',
  password: 'TestPassword123!',
};

const adminUser = {
  email: 'perf-admin@example.com',
  password: 'AdminPassword123!',
};

// Metrics
const metrics = {
  authDuration: [],
  reportsDuration: [],
  browseDuration: [],
  adminDuration: [],
  dbQueryTimes: [],
  cacheHitRate: 0,
  cacheRequests: 0,
};

export function setup() {
  console.log('=== ViralVine Performance Baseline Test ===');
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Frontend URL: ${FRONTEND_URL}`);
}

export default function () {
  // Test 1: Authentication Performance
  testAuthPerformance();
  
  // Test 2: Report Submission Performance
  testReportSubmissionPerformance();
  
  // Test 3: Report Browsing Performance
  testReportBrowsingPerformance();
  
  // Test 4: Admin Panel Performance
  testAdminPerformance();
  
  // Test 5: Cache effectiveness
  testCachePerformance();
  
  sleep(1);
}

function testAuthPerformance() {
  // Register new user
  const registerRes = http.post(`${BASE_URL}/api/auth/register`, JSON.stringify({
    email: `perf-user-${Date.now()}@test.local`,
    password: 'TestPassword123!',
  }), {
    headers: { 'Content-Type': 'application/json' },
  });

  check(registerRes, {
    'register status 201': (r) => r.status === 201,
    'register response < 1s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.auth,
  });

  metrics.authDuration.push(registerRes.timings.duration);

  // Login
  const loginRes = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({
    email: testUser.email,
    password: testUser.password,
  }), {
    headers: { 'Content-Type': 'application/json' },
  });

  check(loginRes, {
    'login status 200': (r) => r.status === 200,
    'login response < 1s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.auth,
  });

  metrics.authDuration.push(loginRes.timings.duration);
  
  return loginRes.json('access_token');
}

function testReportSubmissionPerformance() {
  const token = testAuthPerformance();

  const reportPayload = {
    title: `Performance Test Report ${Date.now()}`,
    description: 'Testing report submission performance',
    location: '123 Main St, City, State',
    latitude: 40.7128,
    longitude: -74.0060,
    category: 'suspicious-activity',
    images: [],
  };

  const res = http.post(`${BASE_URL}/api/reports`, JSON.stringify(reportPayload), {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  });

  check(res, {
    'submit report status 201': (r) => r.status === 201,
    'submit report < 1.5s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.reports,
  });

  metrics.reportsDuration.push(res.timings.duration);
}

function testReportBrowsingPerformance() {
  // Test pagination performance
  const page1 = http.get(`${BASE_URL}/api/reports?page=1&limit=20`, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(page1, {
    'browse page 1 status 200': (r) => r.status === 200,
    'browse page 1 < 0.8s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.browse,
  });

  metrics.browseDuration.push(page1.timings.duration);
  checkCacheHeaders(page1);

  // Test with filters
  const filtered = http.get(`${BASE_URL}/api/reports?category=spam&status=pending&limit=20`, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(filtered, {
    'browse filtered status 200': (r) => r.status === 200,
    'browse filtered < 0.8s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.browse,
  });

  metrics.browseDuration.push(filtered.timings.duration);
  checkCacheHeaders(filtered);
}

function testAdminPerformance() {
  const token = loginAsAdmin();

  // Fetch pending reports
  const pendingRes = http.get(`${BASE_URL}/api/admin/reports?status=pending`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  check(pendingRes, {
    'admin pending reports status 200': (r) => r.status === 200,
    'admin pending reports < 2s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.admin,
  });

  metrics.adminDuration.push(pendingRes.timings.duration);
  checkCacheHeaders(pendingRes);

  // Fetch stats
  const statsRes = http.get(`${BASE_URL}/api/admin/stats`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  check(statsRes, {
    'admin stats status 200': (r) => r.status === 200,
    'admin stats < 2s': (r) => r.timings.duration < PERFORMANCE_THRESHOLDS.admin,
  });

  metrics.adminDuration.push(statsRes.timings.duration);
}

function testCachePerformance() {
  // First request (cache miss)
  const firstReq = http.get(`${BASE_URL}/api/reports?page=1&limit=10`, {
    headers: { 'Content-Type': 'application/json' },
  });

  const firstDuration = firstReq.timings.duration;

  // Second request (cache hit)
  sleep(0.1);
  const secondReq = http.get(`${BASE_URL}/api/reports?page=1&limit=10`, {
    headers: { 'Content-Type': 'application/json' },
  });

  const secondDuration = secondReq.timings.duration;

  // Cache is effective if second request is significantly faster
  const cacheImprovement = ((firstDuration - secondDuration) / firstDuration) * 100;

  check({}, {
    'cache improves performance': () => cacheImprovement > 20, // 20%+ improvement
  });

  checkCacheHeaders(firstReq);
  checkCacheHeaders(secondReq);

  metrics.cacheRequests += 2;
  if (secondDuration < firstDuration * 0.8) {
    metrics.cacheHitRate++; // Count as effective cache hit
  }
}

function loginAsAdmin() {
  const res = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({
    email: adminUser.email,
    password: adminUser.password,
  }), {
    headers: { 'Content-Type': 'application/json' },
  });

  return res.json('access_token');
}

function checkCacheHeaders(response) {
  const cacheControl = response.headers['Cache-Control'];
  const eTag = response.headers['ETag'];
  const lastModified = response.headers['Last-Modified'];

  // Log cache-related headers
  if (cacheControl && cacheControl.includes('max-age')) {
    metrics.cacheHitRate++;
  }
}

export function teardown(data) {
  console.log('\n=== Performance Baseline Results ===\n');

  const avgAuth = metrics.authDuration.reduce((a, b) => a + b, 0) / metrics.authDuration.length;
  const avgReports = metrics.reportsDuration.reduce((a, b) => a + b, 0) / metrics.reportsDuration.length;
  const avgBrowse = metrics.browseDuration.reduce((a, b) => a + b, 0) / metrics.browseDuration.length;
  const avgAdmin = metrics.adminDuration.reduce((a, b) => a + b, 0) / metrics.adminDuration.length;

  console.log(`Authentication (avg): ${avgAuth.toFixed(0)}ms (threshold: ${PERFORMANCE_THRESHOLDS.auth}ms)`);
  console.log(`Report Submission (avg): ${avgReports.toFixed(0)}ms (threshold: ${PERFORMANCE_THRESHOLDS.reports}ms)`);
  console.log(`Browse Reports (avg): ${avgBrowse.toFixed(0)}ms (threshold: ${PERFORMANCE_THRESHOLDS.browse}ms)`);
  console.log(`Admin Operations (avg): ${avgAdmin.toFixed(0)}ms (threshold: ${PERFORMANCE_THRESHOLDS.admin}ms)`);
  console.log(`Cache Effectiveness: ${((metrics.cacheHitRate / metrics.cacheRequests) * 100).toFixed(1)}%\n`);

  // Identify optimization opportunities
  const optimizations = [];
  
  if (avgAuth > PERFORMANCE_THRESHOLDS.auth * 0.8) {
    optimizations.push('- Auth response time near threshold - consider connection pooling');
  }
  if (avgReports > PERFORMANCE_THRESHOLDS.reports * 0.8) {
    optimizations.push('- Report submission near threshold - consider image processing optimization');
  }
  if (avgBrowse > PERFORMANCE_THRESHOLDS.browse * 0.8) {
    optimizations.push('- Browse performance near threshold - consider pagination or indexing');
  }
  if ((metrics.cacheHitRate / metrics.cacheRequests) < 0.7) {
    optimizations.push('- Cache effectiveness < 70% - review cache headers and strategy');
  }

  if (optimizations.length > 0) {
    console.log('=== Optimization Opportunities ===\n');
    optimizations.forEach(opt => console.log(opt));
    console.log();
  } else {
    console.log('✅ All performance metrics within acceptable ranges\n');
  }

  console.log('=== Recommendations ===\n');
  console.log('1. Deploy CDN for static assets (images, CSS, JS)');
  console.log('2. Implement Redis caching for frequently-accessed data');
  console.log('3. Add database query result caching');
  console.log('4. Enable gzip compression on all responses');
  console.log('5. Implement lazy loading on report images');
  console.log('6. Use connection pooling for database');
  console.log('7. Monitor and log slow queries (> 1 second)\n');
}
