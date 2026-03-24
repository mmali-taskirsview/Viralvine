-- Seed data for ad_events table
-- This populates realistic ad event data for the last 14 days
-- Run with: psql -U postgres -d viralvine -f seed_ad_events.sql

-- Clear existing ad events (optional - comment out if you want to preserve)
-- DELETE FROM ad_events;

-- Helper to generate random revenue based on network
-- AdMob: $0.50-$3.50, Meta: $0.30-$2.50, AppLovin: $0.20-$2.00, Unity: $0.10-$1.50

INSERT INTO ad_events (placement_id, event, revenue, network, created_at) 
SELECT 
  placements.id,
  events.event,
  CASE 
    WHEN networks.name = 'admob' THEN (RANDOM() * 3.0 + 0.5)::numeric(12,6)
    WHEN networks.name = 'meta' THEN (RANDOM() * 2.2 + 0.3)::numeric(12,6)
    WHEN networks.name = 'applovin' THEN (RANDOM() * 1.8 + 0.2)::numeric(12,6)
    WHEN networks.name = 'unity' THEN (RANDOM() * 1.4 + 0.1)::numeric(12,6)
    ELSE 0
  END,
  networks.name,
  NOW() - (random() * interval '14 days')
FROM 
  (VALUES 
    ('banner_home'), 
    ('native_feed'), 
    ('banner_submit'),
    ('banner_admin'),
    ('banner_admin_login'),
    ('interstitial_break'),
    ('rewarded_bonus'),
    ('app_open')
  ) AS placements(id),
  (VALUES 
    ('impression'), 
    ('impression'), 
    ('impression'),
    ('impression'),
    ('impression'),
    ('click'),
    ('reward')
  ) AS events(event),
  (VALUES 
    ('admob'), 
    ('meta'), 
    ('applovin'), 
    ('unity')
  ) AS networks(name)
LIMIT 1000;

SELECT COUNT(*) as total_events FROM ad_events;
SELECT COUNT(DISTINCT placement_id) as placements FROM ad_events;
SELECT COUNT(DISTINCT network) as networks FROM ad_events;
SELECT SUM(revenue) as total_revenue FROM ad_events;

-- Verify data distribution
SELECT 
  network,
  COUNT(*) as events,
  SUM(revenue) as revenue,
  (SUM(revenue) / NULLIF(COUNT(CASE WHEN event IN ('impression', 'app_open') THEN 1 END), 0) * 1000)::numeric(10,3) as ecpm
FROM ad_events
GROUP BY network
ORDER BY revenue DESC;
