-- Migration: Add ad_events table and campaign tables for ViralVine ad management
-- Created: 2026-03-18

-- Create ad_events table
CREATE TABLE IF NOT EXISTS ad_events (
    id BIGSERIAL PRIMARY KEY,
    placement_id VARCHAR(50) NOT NULL,
    event VARCHAR(20) NOT NULL,
    revenue DECIMAL(10, 6),
    network VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create index for placement_id queries
CREATE INDEX IF NOT EXISTS idx_ad_events_placement_id ON ad_events(placement_id);

-- Create index for event type queries
CREATE INDEX IF NOT EXISTS idx_ad_events_event ON ad_events(event);

-- Create index for network queries
CREATE INDEX IF NOT EXISTS idx_ad_events_network ON ad_events(network);

-- Create index for date range queries
CREATE INDEX IF NOT EXISTS idx_ad_events_created_at ON ad_events(created_at DESC);

-- Create composite index for common queries
CREATE INDEX IF NOT EXISTS idx_ad_events_placement_network ON ad_events(placement_id, network);

-- Create campaigns table
CREATE TABLE IF NOT EXISTS campaigns (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    budget DECIMAL(15, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'planned',
    placements JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create index for status queries
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

-- Create index for date range queries
CREATE INDEX IF NOT EXISTS idx_campaigns_start_date ON campaigns(start_date);
CREATE INDEX IF NOT EXISTS idx_campaigns_end_date ON campaigns(end_date);

-- Add updated_at trigger for campaigns
CREATE OR REPLACE FUNCTION update_campaigns_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_campaigns_updated_at
BEFORE UPDATE ON campaigns
FOR EACH ROW
EXECUTE FUNCTION update_campaigns_updated_at();

-- Add updated_at trigger for ad_events
CREATE OR REPLACE FUNCTION update_ad_events_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_ad_events_updated_at
BEFORE UPDATE ON ad_events
FOR EACH ROW
EXECUTE FUNCTION update_ad_events_updated_at();
