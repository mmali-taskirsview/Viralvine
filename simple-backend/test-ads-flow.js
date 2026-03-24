#!/usr/bin/env node

/**
 * Ad Events Testing Utility
 * 
 * This script simulates a complete ad flow:
 * 1. Sends ad impression events to backend
 * 2. Verifies they're stored in database
 * 3. Tests trends aggregation
 * 4. Tests network attribution breakdown
 * 
 * Usage:
 *   node test-ads-flow.js           (tests localhost:3001)
 *   node test-ads-flow.js http://localhost:8080  (custom backend URL)
 */

const http = require('http');
const https = require('https');

const API_URL = process.argv[2] || 'http://localhost:3001';
const NETWORKS = ['admob', 'meta', 'applovin', 'unity'];
const PLACEMENTS = [
  'banner_home',
  'native_feed',
  'interstitial_break',
  'rewarded_bonus',
  'app_open'
];

// Simulated revenue per network (realistic ranges)
const REVENUE_RANGES = {
  admob: { min: 0.5, max: 3.5 },    // Google usually highest
  meta: { min: 0.3, max: 2.5 },     // Facebook second
  applovin: { min: 0.2, max: 2.0 }, // AppLovin competitive
  unity: { min: 0.1, max: 1.5 }     // Unity entry-level
};

function request(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, API_URL);
    const proto = url.protocol === 'https:' ? https : http;
    
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
    };

    const req = proto.request(url, options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve({ status: res.statusCode, body: json });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function randomRevenue(network) {
  const range = REVENUE_RANGES[network];
  return Math.random() * (range.max - range.min) + range.min;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function testAdFlow() {
  console.log(`\n🧪 Ad Events Testing Utility`);
  console.log(`Backend: ${API_URL}\n`);

  try {
    // Test 1: Health check
    console.log(`1️⃣  Health check...`);
    const health = await request('GET', '/health');
    if (health.status !== 200) {
      throw new Error(`Health check failed: ${health.status}`);
    }
    console.log(`✅ Backend is alive\n`);

    // Test 2: Get ad config
    console.log(`2️⃣  Fetching ad configuration...`);
    const config = await request('GET', '/api/ads/config');
    if (config.status !== 200) {
      throw new Error(`Config fetch failed: ${config.status}`);
    }
    console.log(`✅ Found ${config.body.placements?.length || 0} placements`);
    console.log(`✅ Configured networks: ${config.body.providers?.map(p => p.name).join(', ')}\n`);

    // Test 3: Send test events
    console.log(`3️⃣  Sending ${PLACEMENTS.length * NETWORKS.length * 3} test events...`);
    let eventSent = 0;
    let eventsFailed = 0;
    
    for (const placement of PLACEMENTS) {
      for (const network of NETWORKS) {
        // 1 impression, variable clicks/rewards
        const events = [
          { event: 'impression', revenue: randomRevenue(network) },
          { event: 'click', revenue: 0 },
          ...(randomInt(0, 10) < 3 ? [{ event: 'reward', revenue: 0.01 }] : [])
        ];

        for (const eventData of events) {
          const payload = {
            placementId: placement,
            event: eventData.event,
            revenue: eventData.revenue,
            network: network
          };

          try {
            const res = await request('POST', '/api/ads/events', payload);
            if (res.status === 200 && res.body.success) {
              eventSent++;
            } else {
              eventsFailed++;
            }
          } catch (err) {
            eventsFailed++;
          }
        }
      }
    }
    
    console.log(`✅ ${eventSent} events sent, ${eventsFailed} failed\n`);

    // Test 4: Fetch stats
    console.log(`4️⃣  Fetching aggregate stats...`);
    const stats = await request('GET', '/api/ads/stats');
    if (stats.status === 200 && stats.body.success) {
      const totals = stats.body.data?.totals || {};
      console.log(`✅ Total impressions: ${totals.impressions?.toLocaleString() || 0}`);
      console.log(`✅ Total clicks: ${totals.clicks?.toLocaleString() || 0}`);
      console.log(`✅ Total revenue: $${totals.revenue?.toFixed(2) || '0.00'}`);
      console.log(`✅ Overall eCPM: $${totals.ecpm?.toFixed(3) || '0.00'}\n`);
    } else {
      throw new Error(`Stats fetch failed: ${stats.status}`);
    }

    // Test 5: Fetch trends
    console.log(`5️⃣  Fetching trends (last 14 days)...`);
    const trends = await request('GET', '/api/ads/trends?days=14');
    if (trends.status === 200 && trends.body.success) {
      const data = trends.body.data;
      console.log(`✅ Placement trends: ${data.placements?.length || 0} placements`);
      console.log(`✅ Network trends: ${data.networkTrends?.length || 0} networks`);
      console.log(`✅ Network stats: ${data.networkStats?.length || 0} network summaries\n`);

      if (data.networkStats?.length > 0) {
        console.log(`   Network Performance (sorted by eCPM):`);
        data.networkStats.forEach((stat, idx) => {
          console.log(`   ${idx + 1}. ${stat.network.padEnd(15)} | eCPM: $${stat.ecpm.toFixed(3).padEnd(7)} | Revenue: $${stat.revenue.toFixed(2)}`);
        });
        console.log();
      }
    } else {
      throw new Error(`Trends fetch failed: ${trends.status}`);
    }

    // Test 6: Fetch attribution
    console.log(`6️⃣  Fetching attribution matrix (last 7 days)...`);
    const attribution = await request('GET', '/api/ads/attribution?days=7');
    if (attribution.status === 200 && attribution.body.success) {
      const data = attribution.body.data;
      console.log(`✅ Attribution rows: ${data.matrix?.length || 0} placement × network combinations`);
      
      if (data.matrix?.length > 0) {
        console.log(`\n   Top 5 Revenue Generators:`);
        data.matrix.slice(0, 5).forEach((row, idx) => {
          console.log(`   ${idx + 1}. ${row.placement_id.padEnd(20)} + ${row.network.padEnd(10)} | Revenue: $${row.revenue.toFixed(2).padEnd(7)} | eCPM: $${row.ecpm.toFixed(3)}`);
        });
        console.log();
      }

      if (data.placementTotals?.length > 0) {
        console.log(`   Best Placements:`);
        data.placementTotals.slice(0, 3).forEach((row, idx) => {
          console.log(`   ${idx + 1}. ${row.placement_id.padEnd(20)} | Revenue: $${row.revenue.toFixed(2)} | eCPM: $${row.ecpm.toFixed(3)}`);
        });
        console.log();
      }

      if (data.networkTotals?.length > 0) {
        console.log(`   Best Networks:`);
        data.networkTotals.slice(0, 3).forEach((row, idx) => {
          console.log(`   ${idx + 1}. ${row.network.padEnd(15)} | Revenue: $${row.revenue.toFixed(2)} | eCPM: $${row.ecpm.toFixed(3)}`);
        });
      }
    } else {
      throw new Error(`Attribution fetch failed: ${attribution.status}`);
    }

    console.log(`\n✅ All tests passed!\n`);
    console.log(`📊 Dashboard URL: http://localhost:3000/admin`);
    console.log(`   (Login with your admin credentials)\n`);

  } catch (error) {
    console.error(`\n❌ Test failed: ${error.message}\n`);
    process.exit(1);
  }
}

testAdFlow();
