-- ViralVine Database Seeding Script
-- Run this after migrations to populate with test data
-- psql -U postgres -d viralvine -f setup_database_seed.sql

-- ============================================
-- CLEAR EXISTING DATA (optional for fresh start)
-- ============================================
-- Uncomment below to clear existing data
-- TRUNCATE TABLE users CASCADE;
-- TRUNCATE TABLE campaigns CASCADE;
-- TRUNCATE TABLE ad_events CASCADE;

-- ============================================
-- SEED USERS TABLE
-- ============================================
INSERT INTO users (email, name, password_hash, role, created_at, updated_at) 
VALUES 
  (
    'admin@viralvine.com', 
    'Admin User', 
    '$2a$10$YkcQ8X9XJBb7OOGxLRWXUu8wy5Dz.U8J3x7K9mP2qR4sT5vN6wD/C', -- Hashed "Admin123!@#"
    'admin',
    NOW(),
    NOW()
  ),
  (
    'operator@viralvine.com', 
    'Campaign Operator',
    '$2a$10$YkcQ8X9XJBb7OOGxLRWXUu8wy5Dz.U8J3x7K9mP2qR4sT5vN6wD/C', -- Hashed "Operator123!@#"
    'operator',
    NOW(),
    NOW()
  ),
  (
    'analyst@viralvine.com', 
    'Data Analyst',
    '$2a$10$YkcQ8X9XJBb7OOGxLRWXUu8wy5Dz.U8J3x7K9mP2qR4sT5vN6wD/C', -- Hashed "Analyst123!@#"
    'analyst',
    NOW(),
    NOW()
  ),
  (
    'viewer@viralvine.com', 
    'Viewer User',
    '$2a$10$YkcQ8X9XJBb7OOGxLRWXUu8wy5Dz.U8J3x7K9mP2qR4sT5vN6wD/C', -- Hashed "Viewer123!@#"
    'viewer',
    NOW(),
    NOW()
  );

-- ============================================
-- SEED CAMPAIGNS TABLE
-- ============================================
INSERT INTO campaigns (name, description, start_date, end_date, budget, status, placements, created_at, updated_at)
VALUES
  (
    'Summer Mobile Promo 2024',
    'Mobile game ads for summer audience',
    '2024-06-01',
    '2024-08-31',
    5000.00,
    'active',
    '["mobile_app_1", "mobile_app_2", "mobile_game_banner"]',
    NOW(),
    NOW()
  ),
  (
    'Q3 Brand Awareness Campaign',
    'Brand awareness across social platforms',
    '2024-07-01',
    '2024-09-30',
    15000.00,
    'active',
    '["facebook_feed", "instagram_feed", "tiktok_feed"]',
    NOW(),
    NOW()
  ),
  (
    'Holiday Season Campaign (Planning)',
    'Planned campaign for holiday season',
    '2024-11-01',
    '2024-12-31',
    25000.00,
    'planned',
    '["facebook_carousel", "instagram_story", "youtube_preroll"]',
    NOW() - INTERVAL '30 days',
    NOW() - INTERVAL '30 days'
  ),
  (
    'Spring Product Launch',
    'Launch new product line',
    '2024-04-01',
    '2024-05-31',
    8000.00,
    'completed',
    '["google_display", "facebook_lead_ads", "linkedin_sponsored"]',
    NOW() - INTERVAL '90 days',
    NOW() - INTERVAL '15 days'
  ),
  (
    'Black Friday Mega Sale',
    'Black Friday and Cyber Monday promotions',
    '2024-11-24',
    '2024-12-02',
    20000.00,
    'planned',
    '["facebook_feed", "instagram_feed", "tiktok_ads", "email_retargeting"]',
    NOW() - INTERVAL '60 days',
    NOW() - INTERVAL '60 days'
  );

-- ============================================
-- SEED AD_EVENTS TABLE (Ad Impressions, Clicks, Revenue)
-- ============================================
-- Sample data for the last 30 days with realistic patterns
INSERT INTO ad_events (placement_id, event, revenue, network, created_at, updated_at)
SELECT 
  placement,
  event_type,
  CASE 
    WHEN event_type = 'impression' THEN ROUND((RANDOM() * 0.1)::numeric, 4)
    WHEN event_type = 'click' THEN ROUND((RANDOM() * 0.5 + 0.05)::numeric, 4)
    WHEN event_type = 'reward' THEN ROUND((RANDOM() * 2.0 + 1.0)::numeric, 4)
    ELSE 0
  END,
  network_name,
  NOW() - INTERVAL '1 day' * (row_number() OVER () % 30),
  NOW() - INTERVAL '1 day' * (row_number() OVER () % 30)
FROM (
  SELECT 
    CASE (row_number() OVER ()) % 6
      WHEN 1 THEN 'mobile_app_1'
      WHEN 2 THEN 'mobile_app_2'
      WHEN 3 THEN 'mobile_game_banner'
      WHEN 4 THEN 'facebook_feed'
      WHEN 5 THEN 'instagram_feed'
      ELSE 'tiktok_feed'
    END as placement,
    CASE (row_number() OVER ()) % 3
      WHEN 1 THEN 'impression'
      WHEN 2 THEN 'click'
      ELSE 'reward'
    END as event_type,
    CASE (row_number() OVER ()) % 6
      WHEN 1 THEN 'Chartboost'
      WHEN 2 THEN 'Facebook'
      WHEN 3 THEN 'Google AdMob'
      WHEN 4 THEN 'Vungle'
      WHEN 5 THEN 'UnityAds'
      ELSE 'TikTok Ads'
    END as network_name,
    row_number() OVER () as rn
  FROM generate_series(1, 3000)
) t
WHERE row_number() OVER () <= 3000;

-- ============================================
-- INDEX STATISTICS UPDATE
-- ============================================
-- Update statistics for query planner optimization
ANALYZE users;
ANALYZE campaigns;
ANALYZE ad_events;

-- ============================================
-- VERIFICATION QUERIES
-- ============================================
-- Verify seed data counts
SELECT COUNT(*) as user_count FROM users;
SELECT COUNT(*) as campaign_count FROM campaigns;
SELECT COUNT(*) as ad_event_count FROM ad_events;

-- Sample data verification
SELECT * FROM users ORDER BY created_at DESC LIMIT 1;
SELECT * FROM campaigns WHERE status = 'active' LIMIT 1;
SELECT event, COUNT(*) as count, SUM(revenue) as total_revenue 
FROM ad_events 
GROUP BY event
ORDER BY count DESC;
