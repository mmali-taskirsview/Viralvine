# Database Migrations Guide

This document describes how to manage PostgreSQL migrations for ViralVine using SQLx.

## Overview

Migrations are versioned SQL files that define the database schema. ViralVine uses a simple file-based approach with numbered prefixes:

```
migrations/
├── 001_init.sql              # Initial schema (users, reports, auth)
└── 002_facebook_ingestion.sql  # Facebook source & bulletin tables
```

## Current Schema

### Core Tables (001_init.sql)

| Table | Purpose |
|-------|---------|
| `users` | Platform accounts with role-based access (admin/moderator/reporter) |
| `refresh_tokens` | JWT refresh token tracking with revocation support |
| `reports` | User-submitted reports (manual entries) |
| `moderation_actions` | Audit trail of report approvals/rejections |
| `audit_logs` | Complete audit trail of all system events |

**Key Features:**
- Enums for `user_role`, `report_status`, `report_category`
- Cascading deletes where appropriate
- Indexes on frequently queried columns (status, division, timestamps)

### Ingestion Tables (002_facebook_ingestion.sql)

| Table | Purpose |
|-------|---------|
| `facebook_sources` | Trusted Facebook pages to monitor |
| `bulletins` | Posts collected from Facebook sources |

**Key Features:**
- Enum `bulletin_status` for workflow (pending → published/rejected)
- Post deduplication via `UNIQUE (source_type, external_post_id)`
- Risk scoring and sensitivity flags
- Check constraints for trust_score (0-100)

## Adding a New Migration

### Step 1: Create Migration File

Create a new SQL file with the next sequence number:

```bash
# Next file should be 003
touch secure-stack/api-rust/migrations/003_add_feature_xyz.sql
```

**Naming convention:** `NNN_description.sql`
- `NNN`: Zero-padded sequence number (001, 002, 003, ...)
- `description`: Concise snake_case description (lowercase, hyphens)

### Step 2: Write Idempotent SQL

**Always use `IF NOT EXISTS` / `IF EXISTS` to make migrations safe to re-apply**:

```sql
-- ✅ GOOD: Idempotent
CREATE TABLE IF NOT EXISTS new_feature (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_new_feature_name ON new_feature(name);

-- ❌ BAD: Will fail if run twice
CREATE TABLE new_feature (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL
);
```

### Step 3: Add Rollback Support (Manual)

While SQLx doesn't have built-in rollback scripts, document reversals at the bottom of each file:

```sql
-- Migration: Add API rate limits table
CREATE TABLE IF NOT EXISTS rate_limit_events (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    endpoint VARCHAR(255) NOT NULL,
    event_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_user_time 
    ON rate_limit_events(user_id, event_timestamp DESC);

-- ROLLBACK: If this migration causes issues, use:
-- DROP TABLE IF EXISTS rate_limit_events CASCADE;
```

### Step 4: Test Locally

```bash
# In secure-stack/api-rust/
# 1. Start fresh database
docker-compose -f ../infra/docker-compose.yml down
docker-compose -f ../infra/docker-compose.yml up -d postgres

# 2. Wait for PostgreSQL to be ready
sleep 5

# 3. Run migrations
Get-ChildItem migrations/*.sql | Sort-Object Name | ForEach-Object {
    psql -h localhost -U postgres -d viralvine -f $_.FullName
}

# 4. Verify schema
psql -h localhost -U postgres -d viralvine -c "\dt"
```

## Applying Migrations in CI/CD

The `security-ci.yml` workflow includes database setup:

```yaml
env:
  DATABASE_URL: postgres://postgres:postgres@localhost:5432/viralvine_test
```

SQLx migrations run automatically when the API starts (via `sqlx migrate run` in `main.rs` or Cargo build scripts).

**Note:** CI uses a fresh database for each test run, so all migrations apply every time.

## Modifying an Existing Migration

⚠️ **Only modify migrations that haven't been deployed to production.**

If a migration is already in production:
1. **Do not edit** the original file
2. Create a new migration to fix/amend it
3. Document the relationship in the new migration's comments

Example:
```sql
-- Migration 005: Fix column type from 003_initial_schema.sql
-- Previous migration had incorrect data type; this corrects it.
ALTER TABLE user_profiles 
    ALTER COLUMN bio TYPE TEXT 
    USING bio::text;
```

## Handling Rollbacks

### Scenario 1: Rollback Before Production Deployment

If a migration hasn't reached production:

```bash
# 1. Remove the migration file
Remove-Item secure-stack/api-rust/migrations/003_broken.sql

# 2. Delete from production database (if it was applied)
psql -h your-prod-host -U postgres -d viralvine -c "DROP TABLE IF EXISTS broken_table CASCADE;"

# 3. Redeploy without the bad migration
```

### Scenario 2: Rollback Already in Production

Never fully remove the migration. Instead:

1. **Create a new migration** to revert the changes:

```sql
-- Migration: 004_revert_previous_change.sql
-- Reverts changes from 003_broken.sql
DROP TABLE IF EXISTS broken_table CASCADE;
```

2. Deploy the new migration to production
3. Keep the original file in git history (important for audit trail)

### Scenario 3: Emergency Rollback (Data Loss Risk)

If a migration corrupted data and you need emergency recovery:

1. **Restore from backup:**
   ```bash
   # Stop the API
   # Restore database from backup
   # Verify data integrity
   # Restart API
   ```

2. **Create a migration** to fix any remaining inconsistencies

3. **Post-incident:** Review how this happened and improve testing

## Migration Best Practices

### Data Type Choice

```sql
-- Use appropriate types for performance
id BIGSERIAL PRIMARY KEY         -- For tables with potentially >2B rows
status VARCHAR(30) NOT NULL      -- Enums are better (see below)
created_at TIMESTAMPTZ           -- Always use TIMESTAMPTZ, not TIMESTAMP
is_active BOOLEAN DEFAULT TRUE   -- Explicit defaults for safety
amount INTEGER CHECK (amount > 0) -- Use check constraints
```

### Enums

Define enums once at the top of the migration file:

```sql
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'custom_status') THEN
        CREATE TYPE custom_status AS ENUM ('pending', 'active', 'archived');
    END IF;
END $$;

CREATE TABLE my_table (
    id BIGSERIAL PRIMARY KEY,
    status custom_status NOT NULL DEFAULT 'pending'
);
```

### Indexes

Index columns that are:
- Frequently filtered (`WHERE` clauses)
- Sorted (`ORDER BY`)
- Used in joins (`ON` clauses)

```sql
-- Good indexes for the report table
CREATE INDEX IF NOT EXISTS idx_reports_status_submitted ON reports(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_division ON reports(division);

-- Bad: Too many columns, not useful
CREATE INDEX idx_everything ON reports(id, status, division, category, title);
```

### Foreign Key Constraints

To handle deletion properly:

```sql
REFERENCES other_table(id) ON DELETE CASCADE   -- If detail rows become orphaned
REFERENCES other_table(id) ON DELETE RESTRICT  -- If must keep (e.g., financial records)
REFERENCES other_table(id) ON DELETE SET NULL  -- If reference can be cleared
```

## Validating Migrations

Before committing, verify:

### 1. Schema Is Sound

```bash
psql -h localhost -U postgres -d viralvine -c "
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public'
    ORDER BY table_name;"
```

### 2. Indexes Exist

```bash
psql -h localhost -U postgres -d viralvine -c "
    SELECT schemaname, tablename, indexname FROM pg_indexes 
    WHERE schemaname = 'public'
    ORDER BY tablename;"
```

### 3. Data Integrity (if migrating existing data)

```bash
psql -h localhost -U postgres -d viralvine -c "
    SELECT COUNT(*) FROM my_table 
    WHERE required_column IS NULL;"
```

Should return `0` if migration succeeded.

## Monitoring Migrations in Production

Add this query to your monitoring dashboard:

```sql
-- Check migration status
SELECT 
    version,
    description,
    installed_on,
    success
FROM flyway_schema_history
ORDER BY version DESC
LIMIT 10;
```

(If using Flyway migrations in production)

Or, for SQLx:

```sql
-- Check applied migrations
SELECT version, description, installed_on 
FROM sqlx_migrations 
ORDER BY version DESC;
```

## Troubleshooting

### "Error: relation X does not exist"

The migration didn't apply. Check:
1. File is in `migrations/` directory ✓
2. File name is in correct format (`NNN_*.sql`) ✓
3. Database user has permissions to create tables ✓
4. Migration ran without errors (check logs)

### "Error: duplicate key violates unique constraint"

Migration attempted to add a unique column but data already exists. Fix:

```sql
-- First, clean or consolidate duplicate data
DELETE FROM my_table WHERE id IN (SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY unique_col) AS rn 
    FROM my_table
) WHERE rn > 1);

-- Then add the unique constraint
ALTER TABLE my_table ADD CONSTRAINT unique_my_col UNIQUE (unique_col);
```

### "Error: cannot DROP TABLE X (constraint violation)"

Add `CASCADE` to drop dependent objects:

```sql
DROP TABLE my_table CASCADE; -- Drops table + dependent indexes/constraints
```

## Deployment Checklist

Before deploying a new migration to production:

- [ ] Migration tested locally with real data volume
- [ ] Rollback plan documented (if needed)
- [ ] No concurrent schema changes being applied
- [ ] Backup scheduled before deployment
- [ ] Deployment window scheduled during low-traffic time
- [ ] Team notified of maintenance window
- [ ] Post-deployment validation query prepared

## References

- [PostgreSQL ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html)
- [SQLx Documentation](https://github.com/launchbadge/sqlx)
- [PostgreSQL Type System](https://www.postgresql.org/docs/current/datatype.html)
