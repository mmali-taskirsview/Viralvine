#!/usr/bin/env node

/**
 * ViralVine Database Seeding Script
 * 
 * Usage:
 *   npm run seed                 # Run with default Docker Compose connection
 *   npm run seed -- --fresh      # Clear existing data first
 *   npm run seed -- --prod       # Use production database (requires env vars)
 */

const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

// Configuration
const config = {
  fresh: process.argv.includes('--fresh'),
  isProd: process.argv.includes('--prod'),
};

// Database connection
const pool = new Pool({
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'viralvine',
});

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  blue: '\x1b[34m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

async function clearData() {
  log('\n[CLEARING] Removing existing data...', 'yellow');
  try {
    await pool.query('TRUNCATE TABLE ad_events CASCADE');
    log('  ✓ Cleared ad_events', 'green');
    
    await pool.query('TRUNCATE TABLE campaigns CASCADE');
    log('  ✓ Cleared campaigns', 'green');
    
    await pool.query('TRUNCATE TABLE users CASCADE');
    log('  ✓ Cleared users', 'green');
    
    await pool.query('TRUNCATE TABLE refresh_tokens CASCADE');
    log('  ✓ Cleared refresh_tokens', 'green');
  } catch (err) {
    log(`✗ Error clearing data: ${err.message}`, 'red');
    if (!config.fresh) {
      log('  (continuing with INSERT or UPDATE)', 'blue');
    }
  }
}

async function seedUsers() {
  log('\n[SEEDING] Users...', 'blue');
  
  const users = [
    {
      email: 'admin@viralvine.com',
      name: 'Admin User',
      password: 'Admin123!@#',
      role: 'admin',
    },
    {
      email: 'operator@viralvine.com',
      name: 'Campaign Operator',
      password: 'Operator123!@#',
      role: 'operator',
    },
    {
      email: 'analyst@viralvine.com',
      name: 'Data Analyst',
      password: 'Analyst123!@#',
      role: 'analyst',
    },
    {
      email: 'viewer@viralvine.com',
      name: 'Viewer User',
      password: 'Viewer123!@#',
      role: 'viewer',
    },
  ];

  for (const user of users) {
    try {
      const hashedPassword = await bcrypt.hash(user.password, 10);
      
      await pool.query(
        `INSERT INTO users (email, name, password_hash, role, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT (email) DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         updated_at = NOW()`,
        [user.email, user.name, hashedPassword, user.role]
      );
      
      log(`  ✓ Seeded ${user.role}: ${user.email}`, 'green');
    } catch (err) {
      log(`  ✗ Error seeding ${user.email}: ${err.message}`, 'red');
    }
  }
}

async function seedCampaigns() {
  log('\n[SEEDING] Campaigns...', 'blue');
  
  const campaigns = [
    {
      name: 'Summer Mobile Promo 2024',
      description: 'Mobile game ads for summer audience',
      start_date: '2024-06-01',
      end_date: '2024-08-31',
      budget: 5000.00,
      status: 'active',
      placements: JSON.stringify(['mobile_app_1', 'mobile_app_2', 'mobile_game_banner']),
    },
    {
      name: 'Q3 Brand Awareness Campaign',
      description: 'Brand awareness across social platforms',
      start_date: '2024-07-01',
      end_date: '2024-09-30',
      budget: 15000.00,
      status: 'active',
      placements: JSON.stringify(['facebook_feed', 'instagram_feed', 'tiktok_feed']),
    },
    {
      name: 'Holiday Season Campaign (Planning)',
      description: 'Planned campaign for holiday season',
      start_date: '2024-11-01',
      end_date: '2024-12-31',
      budget: 25000.00,
      status: 'planned',
      placements: JSON.stringify(['facebook_carousel', 'instagram_story', 'youtube_preroll']),
    },
    {
      name: 'Spring Product Launch',
      description: 'Launch new product line',
      start_date: '2024-04-01',
      end_date: '2024-05-31',
      budget: 8000.00,
      status: 'completed',
      placements: JSON.stringify(['google_display', 'facebook_lead_ads', 'linkedin_sponsored']),
    },
    {
      name: 'Black Friday Mega Sale',
      description: 'Black Friday and Cyber Monday promotions',
      start_date: '2024-11-24',
      end_date: '2024-12-02',
      budget: 20000.00,
      status: 'planned',
      placements: JSON.stringify(['facebook_feed', 'instagram_feed', 'tiktok_ads', 'email_retargeting']),
    },
  ];

  for (const campaign of campaigns) {
    try {
      await pool.query(
        `INSERT INTO campaigns (name, description, start_date, end_date, budget, status, placements, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         ON CONFLICT DO NOTHING`,
        [
          campaign.name,
          campaign.description,
          campaign.start_date,
          campaign.end_date,
          campaign.budget,
          campaign.status,
          campaign.placements,
        ]
      );
      
      log(`  ✓ Seeded campaign: ${campaign.name}`, 'green');
    } catch (err) {
      log(`  ✗ Error seeding campaign: ${err.message}`, 'red');
    }
  }
}

async function seedAdEvents() {
  log('\n[SEEDING] Ad Events (3000 events)...', 'blue');
  
  const placements = [
    'mobile_app_1',
    'mobile_app_2',
    'mobile_game_banner',
    'facebook_feed',
    'instagram_feed',
    'tiktok_feed',
  ];
  
  const networks = [
    'Chartboost',
    'Facebook',
    'Google AdMob',
    'Vungle',
    'UnityAds',
    'TikTok Ads',
  ];
  
  const events = ['impression', 'click', 'reward'];

  try {
    let inserted = 0;
    
    // Insert 3000 events in batches
    for (let i = 0; i < 3000; i += 100) {
      const batchQueries = [];
      
      for (let j = 0; j < 100 && i + j < 3000; j++) {
        const placement = placements[Math.floor(Math.random() * placements.length)];
        const network = networks[Math.floor(Math.random() * networks.length)];
        const event = events[Math.floor(Math.random() * events.length)];
        
        let revenue = 0;
        if (event === 'impression') revenue = (Math.random() * 0.1).toFixed(4);
        else if (event === 'click') revenue = (Math.random() * 0.5 + 0.05).toFixed(4);
        else if (event === 'reward') revenue = (Math.random() * 2.0 + 1.0).toFixed(4);
        
        const daysAgo = Math.floor(Math.random() * 30);
        const date = new Date();
        date.setDate(date.getDate() - daysAgo);
        
        batchQueries.push({
          text: `INSERT INTO ad_events (placement_id, event, revenue, network, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $5)`,
          values: [placement, event, revenue, network, date.toISOString()],
        });
      }
      
      // Execute batch
      for (const query of batchQueries) {
        await pool.query(query);
        inserted++;
      }
      
      if (inserted % 500 === 0) {
        log(`  ... ${inserted} events inserted`, 'blue');
      }
    }
    
    log(`  ✓ Seeded 3000 ad events`, 'green');
  } catch (err) {
    log(`  ✗ Error seeding ad events: ${err.message}`, 'red');
  }
}

async function updateStatistics() {
  log('\n[UPDATING] Database statistics...', 'blue');
  
  try {
    await pool.query('ANALYZE users');
    await pool.query('ANALYZE campaigns');
    await pool.query('ANALYZE ad_events');
    log('  ✓ Statistics updated', 'green');
  } catch (err) {
    log(`  ✗ Error updating statistics: ${err.message}`, 'red');
  }
}

async function verifySeeds() {
  log('\n[VERIFYING] Seed data counts...', 'blue');
  
  try {
    const userCount = await pool.query('SELECT COUNT(*) FROM users');
    const campaignCount = await pool.query('SELECT COUNT(*) FROM campaigns');
    const eventCount = await pool.query('SELECT COUNT(*) FROM ad_events');
    
    log(`  ✓ Users: ${userCount.rows[0].count}`, 'green');
    log(`  ✓ Campaigns: ${campaignCount.rows[0].count}`, 'green');
    log(`  ✓ Ad Events: ${eventCount.rows[0].count}`, 'green');
    
    // Sample data
    const userSample = await pool.query('SELECT email, role FROM users ORDER BY created_at DESC LIMIT 1');
    if (userSample.rows.length > 0) {
      log(`  ✓ Sample user: ${userSample.rows[0].email} (${userSample.rows[0].role})`, 'green');
    }
    
    const campaignSample = await pool.query('SELECT name, status FROM campaigns WHERE status = \'active\' LIMIT 1');
    if (campaignSample.rows.length > 0) {
      log(`  ✓ Sample campaign: ${campaignSample.rows[0].name}`, 'green');
    }
  } catch (err) {
    log(`  ✗ Error verifying data: ${err.message}`, 'red');
  }
}

async function main() {
  log('\n╔════════════════════════════════════════╗', 'blue');
  log('║   ViralVine Database Seeding Script   ║', 'blue');
  log('╚════════════════════════════════════════╝', 'blue');
  
  log(`\nConfiguration:`, 'yellow');
  log(`  Database: ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || 'viralvine'}`);
  log(`  Fresh start: ${config.fresh ? 'YES (clearing data first)' : 'NO (preserving existing)'}`, 'yellow');
  
  try {
    // Test connection
    await pool.query('SELECT NOW()');
    log('\n✓ Database connection established', 'green');
    
    // Clear if requested
    if (config.fresh) {
      await clearData();
    }
    
    // Seed data
    await seedUsers();
    await seedCampaigns();
    await seedAdEvents();
    
    // Update statistics
    await updateStatistics();
    
    // Verify
    await verifySeeds();
    
    log('\n╔════════════════════════════════════════╗', 'green');
    log('║     ✓ Seeding Complete Successfully   ║', 'green');
    log('╚════════════════════════════════════════╝', 'green');
    
  } catch (err) {
    log(`\n✗ Fatal error: ${err.message}`, 'red');
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
