CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

ALTER TABLE users
ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active';

UPDATE users
SET status = CASE WHEN is_active THEN 'active' ELSE 'inactive' END
WHERE status IS DISTINCT FROM CASE WHEN is_active THEN 'active' ELSE 'inactive' END;

CREATE TABLE IF NOT EXISTS content_performance (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    virality_score NUMERIC(10, 4) NOT NULL DEFAULT 0,
    engagement_count INT NOT NULL DEFAULT 0,
    flagged_for_review BOOLEAN NOT NULL DEFAULT FALSE,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_follows (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    leader_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS moderation_reports (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    violation_type VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,
    status VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analytics_events (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    content_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address INET,
    country_code VARCHAR(2),
    device_type VARCHAR(50),
    flagged_for_review BOOLEAN NOT NULL DEFAULT FALSE,
    user_follows BIGINT
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_user_created ON analytics_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_content_id ON analytics_events(content_id);
CREATE INDEX IF NOT EXISTS idx_content_performance_user_id ON content_performance(user_id);
CREATE INDEX IF NOT EXISTS idx_user_follows_user_id ON user_follows(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_follows_unique_pair ON user_follows(user_id, leader_id);
CREATE INDEX IF NOT EXISTS idx_moderation_reports_user_id ON moderation_reports(user_id);

INSERT INTO users (username, email, password_hash, role, is_active, created_at, status)
VALUES
    ('ml_demo_01', 'ml_demo_01@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '180 days', 'active'),
    ('ml_demo_02', 'ml_demo_02@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '170 days', 'active'),
    ('ml_demo_03', 'ml_demo_03@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '160 days', 'active'),
    ('ml_demo_04', 'ml_demo_04@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '150 days', 'active'),
    ('ml_demo_05', 'ml_demo_05@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '140 days', 'active'),
    ('ml_demo_06', 'ml_demo_06@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '130 days', 'active'),
    ('ml_demo_07', 'ml_demo_07@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '120 days', 'active'),
    ('ml_demo_08', 'ml_demo_08@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '110 days', 'active'),
    ('ml_demo_09', 'ml_demo_09@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '100 days', 'active'),
    ('ml_demo_10', 'ml_demo_10@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '90 days', 'active'),
    ('ml_demo_11', 'ml_demo_11@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '80 days', 'active'),
    ('ml_demo_12', 'ml_demo_12@viralvine.local', 'dev-hash', 'reporter', TRUE, NOW() - INTERVAL '70 days', 'active')
ON CONFLICT (email) DO NOTHING;

WITH demo_users AS (
    SELECT id, username, ROW_NUMBER() OVER (ORDER BY username) AS ordinal
    FROM users
    WHERE username LIKE 'ml_demo_%'
),
content_seed AS (
    SELECT
        id AS user_id,
        ordinal,
        CASE ordinal
            WHEN 1 THEN '11111111-1111-1111-1111-111111111111'::uuid
            WHEN 2 THEN '22222222-2222-2222-2222-222222222222'::uuid
            WHEN 3 THEN '33333333-3333-3333-3333-333333333333'::uuid
            WHEN 4 THEN '44444444-4444-4444-4444-444444444444'::uuid
            WHEN 5 THEN '55555555-5555-5555-5555-555555555555'::uuid
            WHEN 6 THEN '66666666-6666-6666-6666-666666666666'::uuid
            ELSE NULL
        END AS content_id
    FROM demo_users
)
INSERT INTO content_performance (id, user_id, virality_score, engagement_count, flagged_for_review, published_at, updated_at)
SELECT
    content_id,
    user_id,
    (ordinal * 0.11)::numeric(10,4),
    20 + (ordinal * 7),
    (ordinal IN (5, 6)),
    NOW() - ((ordinal * 9) || ' days')::interval,
    NOW()
FROM content_seed
WHERE content_id IS NOT NULL
ON CONFLICT (id) DO NOTHING;

WITH demo_users AS (
    SELECT id, username, ROW_NUMBER() OVER (ORDER BY username) AS ordinal
    FROM users
    WHERE username LIKE 'ml_demo_%'
)
INSERT INTO user_follows (user_id, leader_id, created_at)
SELECT follower.id, leader.id, NOW() - ((follower.ordinal + leader.ordinal) || ' days')::interval
FROM demo_users follower
JOIN demo_users leader ON follower.id <> leader.id
WHERE follower.ordinal <= 8
  AND leader.ordinal BETWEEN 1 AND 4
ON CONFLICT DO NOTHING;

WITH demo_users AS (
    SELECT id, username, ROW_NUMBER() OVER (ORDER BY username) AS ordinal
    FROM users
    WHERE username LIKE 'ml_demo_%'
),
content_seed AS (
    SELECT user_id, id AS content_id
    FROM content_performance
)
INSERT INTO analytics_events (user_id, event_type, created_at, content_id, metadata, ip_address, country_code, device_type, flagged_for_review, user_follows)
SELECT
    seeded.id,
    seeded.event_type,
    seeded.created_at,
    seeded.event_content_id,
    seeded.metadata,
    seeded.ip_address,
    seeded.country_code,
    seeded.device_type,
    seeded.flagged_for_review,
    seeded.follows_value
FROM (
    SELECT
        du.id,
        du.ordinal,
        gs.day_offset,
        CASE (gs.day_offset % 5)
            WHEN 0 THEN 'post_created'
            WHEN 1 THEN 'comment_created'
            WHEN 2 THEN 'content_liked'
            WHEN 3 THEN 'content_shared'
            ELSE 'spam_report'
        END AS event_type,
        NOW() - ((du.ordinal * 2 + gs.day_offset) || ' days')::interval AS created_at,
        cp.id AS event_content_id,
        jsonb_build_object(
            'is_explicit', CASE WHEN (du.ordinal % 5 = 0) THEN 'true' ELSE 'false' END,
            'contains_links', CASE WHEN (gs.day_offset % 4 = 0) THEN 'true' ELSE 'false' END
        ) AS metadata,
        (('10.0.' || du.ordinal || '.' || gs.day_offset)::inet) AS ip_address,
        CASE WHEN du.ordinal % 3 = 0 THEN 'CA' ELSE 'US' END AS country_code,
        CASE WHEN du.ordinal % 2 = 0 THEN 'mobile' ELSE 'desktop' END AS device_type,
        (du.ordinal IN (10, 11, 12) AND gs.day_offset % 6 = 0) AS flagged_for_review,
        (du.ordinal * 3 + gs.day_offset) AS follows_value
    FROM (
        SELECT id, ordinal
        FROM demo_users
        WHERE ordinal <= 8
    ) du
    CROSS JOIN generate_series(1, 18) AS gs(day_offset)
    LEFT JOIN content_performance cp ON cp.user_id = LEAST(du.id, du.id)

    UNION ALL

    SELECT
        du.id,
        du.ordinal,
        gs.day_offset,
        CASE (gs.day_offset % 4)
            WHEN 0 THEN 'post_created'
            WHEN 1 THEN 'comment_created'
            WHEN 2 THEN 'content_liked'
            ELSE 'content_shared'
        END AS event_type,
        NOW() - ((40 + du.ordinal + gs.day_offset) || ' days')::interval AS created_at,
        cp.id AS event_content_id,
        jsonb_build_object('is_explicit', 'false', 'contains_links', 'false') AS metadata,
        (('10.1.' || du.ordinal || '.' || gs.day_offset)::inet) AS ip_address,
        'US' AS country_code,
        'desktop' AS device_type,
        FALSE AS flagged_for_review,
        (du.ordinal + gs.day_offset) AS follows_value
    FROM (
        SELECT id, ordinal
        FROM demo_users
        WHERE ordinal BETWEEN 9 AND 12
    ) du
    CROSS JOIN generate_series(1, 6) AS gs(day_offset)
    LEFT JOIN content_performance cp ON cp.user_id = 1
) seeded
WHERE NOT EXISTS (
    SELECT 1
    FROM analytics_events existing
    WHERE existing.user_id = seeded.id
      AND existing.event_type = seeded.event_type
      AND existing.created_at = seeded.created_at
);

WITH demo_users AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY username) AS ordinal
    FROM users
    WHERE username LIKE 'ml_demo_%'
),
recent_seed AS (
    SELECT
        du.id AS user_id,
        CASE (hs.hour_offset % 4)
            WHEN 0 THEN 'post_created'
            WHEN 1 THEN 'comment_created'
            WHEN 2 THEN 'content_liked'
            ELSE 'content_shared'
        END AS event_type,
        NOW() - ((hs.hour_offset + du.ordinal) || ' hours')::interval AS created_at,
        cp.id AS content_id,
        jsonb_build_object(
            'is_explicit', 'false',
            'contains_links', CASE WHEN hs.hour_offset % 2 = 0 THEN 'true' ELSE 'false' END
        ) AS metadata,
        (('10.9.' || du.ordinal || '.' || hs.hour_offset)::inet) AS ip_address,
        CASE WHEN du.ordinal % 2 = 0 THEN 'US' ELSE 'CA' END AS country_code,
        CASE WHEN du.ordinal % 2 = 0 THEN 'mobile' ELSE 'desktop' END AS device_type,
        (du.ordinal IN (5, 6) AND hs.hour_offset IN (1, 2)) AS flagged_for_review,
        (du.ordinal * 10 + hs.hour_offset) AS follows_value
    FROM demo_users du
    CROSS JOIN generate_series(1, 6) AS hs(hour_offset)
    LEFT JOIN content_performance cp ON cp.user_id = LEAST(du.id, 6)
    WHERE du.ordinal <= 6
)
INSERT INTO analytics_events (user_id, event_type, created_at, content_id, metadata, ip_address, country_code, device_type, flagged_for_review, user_follows)
SELECT
    recent_seed.user_id,
    recent_seed.event_type,
    recent_seed.created_at,
    recent_seed.content_id,
    recent_seed.metadata,
    recent_seed.ip_address,
    recent_seed.country_code,
    recent_seed.device_type,
    recent_seed.flagged_for_review,
    recent_seed.follows_value
FROM recent_seed
WHERE NOT EXISTS (
    SELECT 1
    FROM analytics_events existing
    WHERE existing.user_id = recent_seed.user_id
      AND existing.event_type = recent_seed.event_type
      AND existing.created_at = recent_seed.created_at
);

WITH demo_users AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY username) AS ordinal
    FROM users
    WHERE username LIKE 'ml_demo_%'
)
INSERT INTO moderation_reports (user_id, violation_type, action, status, created_at)
SELECT id, 'spam', 'suspended', 'confirmed', NOW() - INTERVAL '12 hours'
FROM demo_users
WHERE ordinal IN (10, 11)
    AND NOT EXISTS (
            SELECT 1
            FROM moderation_reports existing
            WHERE existing.user_id = demo_users.id
                AND existing.violation_type = 'spam'
                AND existing.action = 'suspended'
                AND existing.status = 'confirmed'
    );

-- ============================================================
-- EXPANDED SEED DATA FOR CHURN MODEL TRAINING
-- Group A (ml_demo_13–36, 24 users): Active — dense recent events
-- Group B (ml_demo_37–54, 18 users): Churned — no events in last 30 days
-- Group C (ml_demo_55–60,  6 users): Borderline — tapering activity
-- ============================================================

-- Group A: Active users
INSERT INTO users (username, email, password_hash, role, is_active, created_at, status)
SELECT
    'ml_demo_' || LPAD(n::text, 2, '0'),
    'ml_demo_' || LPAD(n::text, 2, '0') || '@viralvine.local',
    'dev-hash', 'reporter', TRUE,
    NOW() - ((180 - n) || ' days')::interval,
    'active'
FROM generate_series(13, 36) AS gs(n)
ON CONFLICT (email) DO NOTHING;

-- Group B: Churned users (is_active=FALSE, status=inactive)
INSERT INTO users (username, email, password_hash, role, is_active, created_at, status)
SELECT
    'ml_demo_' || LPAD(n::text, 2, '0'),
    'ml_demo_' || LPAD(n::text, 2, '0') || '@viralvine.local',
    'dev-hash', 'reporter', FALSE,
    NOW() - ((220 - n) || ' days')::interval,
    'inactive'
FROM generate_series(37, 54) AS gs(n)
ON CONFLICT (email) DO NOTHING;

-- Group C: Borderline users
INSERT INTO users (username, email, password_hash, role, is_active, created_at, status)
SELECT
    'ml_demo_' || LPAD(n::text, 2, '0'),
    'ml_demo_' || LPAD(n::text, 2, '0') || '@viralvine.local',
    'dev-hash', 'reporter', TRUE,
    NOW() - ((130 - n) || ' days')::interval,
    'active'
FROM generate_series(55, 60) AS gs(n)
ON CONFLICT (email) DO NOTHING;

-- Events for Group A: 28 events per user covering the last 28 days (strong retention signal)
INSERT INTO analytics_events
    (user_id, event_type, created_at, metadata, ip_address, country_code, device_type, flagged_for_review, user_follows)
SELECT
    u.id,
    CASE (gs.d % 4)
        WHEN 0 THEN 'post_created'
        WHEN 1 THEN 'comment_created'
        WHEN 2 THEN 'content_liked'
        ELSE 'content_shared'
    END,
    NOW() - (gs.d || ' days')::interval,
    '{"is_explicit":"false","contains_links":"false"}'::jsonb,
    ('10.3.' || (u.id % 256) || '.1')::inet,
    CASE WHEN u.id % 3 = 0 THEN 'CA' ELSE 'US' END,
    CASE WHEN u.id % 2 = 0 THEN 'mobile' ELSE 'desktop' END,
    FALSE,
    CAST(SPLIT_PART(u.username, '_', 3) AS integer) + gs.d
FROM users u
CROSS JOIN generate_series(1, 28) AS gs(d)
WHERE u.username LIKE 'ml_demo_%'
  AND CAST(SPLIT_PART(u.username, '_', 3) AS integer) BETWEEN 13 AND 36
  AND NOT EXISTS (
      SELECT 1 FROM analytics_events e
      WHERE e.user_id = u.id
        AND e.event_type = CASE (gs.d % 4) WHEN 0 THEN 'post_created' WHEN 1 THEN 'comment_created' WHEN 2 THEN 'content_liked' ELSE 'content_shared' END
        AND DATE(e.created_at) = DATE(NOW() - (gs.d || ' days')::interval)
  );

-- Events for Group B: 10 events per user, all between 40–85 days ago (churn signal)
INSERT INTO analytics_events
    (user_id, event_type, created_at, metadata, ip_address, country_code, device_type, flagged_for_review, user_follows)
SELECT
    u.id,
    CASE (gs.d % 4)
        WHEN 0 THEN 'post_created'
        WHEN 1 THEN 'comment_created'
        WHEN 2 THEN 'content_liked'
        ELSE 'content_shared'
    END,
    NOW() - (gs.d || ' days')::interval,
    '{"is_explicit":"false","contains_links":"false"}'::jsonb,
    ('10.4.' || (u.id % 256) || '.1')::inet,
    'US', 'desktop', FALSE,
    CAST(SPLIT_PART(u.username, '_', 3) AS integer) + gs.d
FROM users u
CROSS JOIN (VALUES (40),(45),(50),(55),(60),(65),(70),(75),(80),(85)) AS gs(d)
WHERE u.username LIKE 'ml_demo_%'
  AND CAST(SPLIT_PART(u.username, '_', 3) AS integer) BETWEEN 37 AND 54
  AND NOT EXISTS (
      SELECT 1 FROM analytics_events e
      WHERE e.user_id = u.id
        AND DATE(e.created_at) = DATE(NOW() - (gs.d || ' days')::interval)
  );

-- Events for Group C: 3 recent + 7 older (tapering — borderline churn)
INSERT INTO analytics_events
    (user_id, event_type, created_at, metadata, ip_address, country_code, device_type, flagged_for_review, user_follows)
SELECT
    u.id,
    CASE (gs.d % 4)
        WHEN 0 THEN 'post_created'
        WHEN 1 THEN 'content_liked'
        WHEN 2 THEN 'comment_created'
        ELSE 'content_shared'
    END,
    NOW() - (gs.d || ' days')::interval,
    '{"is_explicit":"false","contains_links":"false"}'::jsonb,
    ('10.5.' || (u.id % 256) || '.1')::inet,
    'US', 'mobile', FALSE,
    CAST(SPLIT_PART(u.username, '_', 3) AS integer) + gs.d
FROM users u
CROSS JOIN (VALUES (8),(18),(27),(35),(43),(51),(59),(67),(75),(83)) AS gs(d)
WHERE u.username LIKE 'ml_demo_%'
  AND CAST(SPLIT_PART(u.username, '_', 3) AS integer) BETWEEN 55 AND 60
  AND NOT EXISTS (
      SELECT 1 FROM analytics_events e
      WHERE e.user_id = u.id
        AND DATE(e.created_at) = DATE(NOW() - (gs.d || ' days')::interval)
  );