DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'bulletin_status') THEN
        CREATE TYPE bulletin_status AS ENUM ('pending', 'published', 'rejected');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS facebook_sources (
    id BIGSERIAL PRIMARY KEY,
    page_id VARCHAR(120) UNIQUE NOT NULL,
    page_name VARCHAR(120) NOT NULL,
    division VARCHAR(20) NOT NULL,
    district VARCHAR(100) NOT NULL,
    upazila VARCHAR(100),
    default_category report_category,
    trust_score INTEGER NOT NULL DEFAULT 60,
    auto_publish_low_risk BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (trust_score >= 0 AND trust_score <= 100)
);

CREATE TABLE IF NOT EXISTS bulletins (
    id BIGSERIAL PRIMARY KEY,
    source_type VARCHAR(30) NOT NULL,
    source_ref VARCHAR(140) NOT NULL,
    source_id BIGINT REFERENCES facebook_sources(id) ON DELETE SET NULL,
    external_post_id VARCHAR(140) NOT NULL,
    division VARCHAR(20) NOT NULL,
    district VARCHAR(100) NOT NULL,
    upazila VARCHAR(100),
    title VARCHAR(255) NOT NULL,
    details TEXT NOT NULL,
    source_url TEXT,
    category report_category NOT NULL,
    status bulletin_status NOT NULL DEFAULT 'pending',
    risk_score INTEGER NOT NULL DEFAULT 0,
    is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_type, external_post_id),
    CHECK (risk_score >= 0 AND risk_score <= 100)
);

CREATE INDEX IF NOT EXISTS idx_facebook_sources_active ON facebook_sources(is_active);
CREATE INDEX IF NOT EXISTS idx_bulletins_status_published ON bulletins(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_bulletins_location ON bulletins(division, district);
CREATE INDEX IF NOT EXISTS idx_bulletins_category ON bulletins(category);
CREATE INDEX IF NOT EXISTS idx_bulletins_source_ref ON bulletins(source_ref);