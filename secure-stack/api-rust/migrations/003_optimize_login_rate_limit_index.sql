-- Migration: Add index for efficient login rate limit checking
-- Improves performance of auth.login_failed audit log queries by indexing the JSONB identifier
-- The audit_logs table has existing indexes, but login rate limiting benefits from a specialized index

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE indexname = 'idx_audit_logs_login_rate_limits'
    ) THEN
        CREATE INDEX CONCURRENTLY idx_audit_logs_login_rate_limits 
            ON audit_logs (created_at DESC)
            WHERE event_type = 'auth.login_failed';
        
        COMMENT ON INDEX idx_audit_logs_login_rate_limits IS 
            'Optimizes login rate limit checks: SELECT FROM audit_logs WHERE event_type = auth.login_failed AND created_at > NOW() LIMIT n';
    END IF;
END $$;

-- ROLLBACK: If this migration causes issues or isn't needed:
-- DROP INDEX CONCURRENTLY IF EXISTS idx_audit_logs_login_rate_limits;
