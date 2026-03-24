-- Simple database setup for Bangladesh Facebook Post Collection Platform
-- Run this in PostgreSQL

-- Create database if it doesn't exist
CREATE DATABASE viralvine;

-- Connect to the database
\c viralvine

-- Create tables
CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    division VARCHAR(20) NOT NULL,
    district VARCHAR(100) NOT NULL,
    upazila VARCHAR(100),
    title VARCHAR(255) NOT NULL,
    details TEXT NOT NULL,
    fb_link TEXT,
    category VARCHAR(20) NOT NULL CHECK (category IN ('problem', 'positive')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    published_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS bulletins (
    id SERIAL PRIMARY KEY,
    source_type VARCHAR(30) NOT NULL,
    source_ref VARCHAR(140) NOT NULL,
    external_post_id VARCHAR(140) NOT NULL,
    division VARCHAR(20) NOT NULL,
    district VARCHAR(100) NOT NULL,
    upazila VARCHAR(100),
    title VARCHAR(255) NOT NULL,
    details TEXT NOT NULL,
    source_url TEXT,
    category VARCHAR(20) NOT NULL CHECK (category IN ('problem', 'positive')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
    risk_score INTEGER DEFAULT 0,
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    published_at TIMESTAMPTZ,
    UNIQUE (source_type, external_post_id)
);

CREATE TABLE IF NOT EXISTS ad_events (
    id SERIAL PRIMARY KEY,
    placement_id VARCHAR(80) NOT NULL,
    event VARCHAR(20) NOT NULL CHECK (event IN ('impression', 'click', 'reward', 'app_open')),
    revenue NUMERIC(12, 6) DEFAULT 0,
    network VARCHAR(30) DEFAULT 'admob' CHECK (network IN ('admob', 'meta', 'applovin', 'unity')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert sample data for testing
INSERT INTO reports (division, district, title, details, category, status, submitted_at) VALUES
('Dhaka', 'Dhaka', 'রাস্তা সংস্কারের দাবি', 'মিরপুর এলাকার রাস্তা সংস্কার প্রয়োজন', 'problem', 'approved', NOW() - INTERVAL '2 days'),
('Chittagong', 'Chittagong', 'সম্প্রদায়ের উন্নয়ন', 'স্থানীয় স্কুলে নতুন বই বিতরণ', 'positive', 'approved', NOW() - INTERVAL '1 day'),
('Rajshahi', 'Rajshahi', 'জল নিষ্কাশন সমস্যা', 'বৃষ্টির সময় জল নিষ্কাশন ব্যবস্থা ভেঙে পড়েছে', 'problem', 'pending', NOW());

INSERT INTO bulletins (source_type, source_ref, external_post_id, division, district, title, details, category, status, submitted_at) VALUES
('facebook', 'dhaka_community', 'post_123', 'Dhaka', 'Dhaka', 'স্থানীয় সমস্যা', 'এলাকায় বিদ্যুৎ সংযোগ সমস্যা', 'problem', 'published', NOW() - INTERVAL '3 hours'),
('facebook', 'ctg_news', 'post_456', 'Chittagong', 'Chittagong', 'সাফল্যের গল্প', 'তরুণ উদ্যোক্তার সাফল্য', 'positive', 'pending', NOW() - INTERVAL '1 hour');

-- Create indexes for better performance
CREATE INDEX idx_reports_status ON reports(status);
CREATE INDEX idx_reports_division ON reports(division);
CREATE INDEX idx_bulletins_status ON bulletins(status);
CREATE INDEX idx_bulletins_division ON bulletins(division);
CREATE INDEX idx_ad_events_placement ON ad_events(placement_id);
CREATE INDEX idx_ad_events_event ON ad_events(event);
CREATE INDEX idx_ad_events_created_at ON ad_events(created_at);
CREATE INDEX idx_ad_events_network ON ad_events(network, placement_id, created_at);

-- Show what we created
SELECT 'Database setup complete!' as message;
SELECT COUNT(*) as total_reports FROM reports;
SELECT COUNT(*) as total_bulletins FROM bulletins;