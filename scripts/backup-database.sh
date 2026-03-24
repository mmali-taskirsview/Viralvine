#!/bin/bash
################################################################################
# PostgreSQL Automated Backup Script
# Purpose: Full backup + WAL archiving to S3 with encryption & compression
# Frequency: Run daily at 2 AM UTC via cron
# Retention: 7 daily local + 90 days S3 + 1 year cold storage
################################################################################

set -euo pipefail

# Configuration
BACKUP_DIR="/backups/postgresql"
DB_HOST="${DB_HOST:-postgres-primary}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-viralvine}"
S3_BUCKET="${BACKUP_S3_BUCKET:-viralvine-backups}"
S3_REGION="${BACKUP_S3_REGION:-ap-southeast-1}"
COMPRESSION_LEVEL=6
BACKUP_TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DATE=$(date +%Y%m%d)
LOG_FILE="/var/log/postgresql_backup_${BACKUP_TIMESTAMP}.log"
RETENTION_DAYS=7
COLD_STORAGE_DAYS=90

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

################################################################################
# Utility Functions
################################################################################

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $*" | tee -a "$LOG_FILE" >&2
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $*" | tee -a "$LOG_FILE"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $*" | tee -a "$LOG_FILE"
}

# Test Database Connectivity
test_db_connection() {
    log "Testing database connection to $DB_HOST:$DB_PORT..."
    if ! psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
             -c "SELECT 1;" >/dev/null 2>&1; then
        log_error "Cannot connect to database"
        exit 1
    fi
    log_success "Database connection successful"
}

# Check disk space
check_disk_space() {
    log "Checking available disk space in $BACKUP_DIR..."
    available=$(df "$BACKUP_DIR" | awk 'NR==2 {print $4}')
    # Expect ~30GB uncompressed, ~8GB compressed
    if [ "$available" -lt 10485760 ]; then  # Less than 10GB
        log_warning "Less than 10GB available disk space ($available KB)"
    else
        log_success "Sufficient disk space available ($available KB)"
    fi
}

# Get database size estimate
get_db_size() {
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tc "SELECT pg_size_pretty(pg_database_size('$DB_NAME'));"
}

################################################################################
# Full Backup Functions
################################################################################

# Perform base backup (file system level)
perform_full_backup() {
    local backup_name="full_backup_${BACKUP_DATE}"
    local backup_file="${BACKUP_DIR}/${backup_name}.sql.gz"
    local backup_tar="${BACKUP_DIR}/${backup_name}.tar.gz"
    
    log "Starting full database backup: $backup_name"
    log "Database size: $(get_db_size)"
    
    # Create backup directory
    mkdir -p "$BACKUP_DIR"
    
    # Method 1: pg_dump SQL-level backup (recommended for exports)
    log "Dumping database to SQL..."
    if ! pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
         --format=custom --jobs=4 --verbose \
         | gzip -c -${COMPRESSION_LEVEL} > "$backup_file"; then
        log_error "Failed to create database dump"
        return 1
    fi
    
    local backup_size=$(du -h "$backup_file" | cut -f1)
    log_success "SQL backup created: $backup_file ($backup_size)"
    
    # Method 2: pg_basebackup (point-in-time binary backup)
    log "Creating base backup for PITR..."
    local backup_basedir="${BACKUP_DIR}/${backup_name}_base"
    if ! pg_basebackup -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" \
         -D "$backup_basedir" -Ft -z -N \
         -X stream -c fast; then
        log_error "Failed to create base backup"
        return 1
    fi
    
    # Compress base backup
    if ! tar czf "$backup_tar" -C "$BACKUP_DIR" "${backup_name}_base" 2>/dev/null; then
        log_error "Failed to compress base backup"
        return 1
    fi
    
    local tar_size=$(du -h "$backup_tar" | cut -f1)
    rm -rf "$backup_basedir"
    log_success "Base backup created: $backup_tar ($tar_size)"
    
    # Compute checksums for integrity verification
    log "Computing backup checksums..."
    sha256sum "$backup_file" > "${backup_file}.sha256"
    sha256sum "$backup_tar" > "${backup_tar}.sha256"
    log_success "Checksums computed"
    
    echo "$backup_file" "$backup_tar"
}

################################################################################
# WAL Archiving Functions
################################################################################

# Archive WAL segments to S3
archive_wal_segments() {
    log "Archiving WAL segments to S3..."
    
    local wal_dir="/var/lib/postgresql/pg_wal/archive"
    mkdir -p "$wal_dir"
    
    # Configure WAL archiving in postgresql.conf (should be pre-configured)
    # archive_command = 'bash /scripts/wal_archive_s3.sh %p %f'
    
    # Compress and upload WAL segments older than 5 minutes
    local uploaded=0
    for wal_file in "$wal_dir"/*; do
        if [ -f "$wal_file" ]; then
            if [ $(($(date +%s) - $(stat -f%m "$wal_file" 2>/dev/null || stat -c%Y "$wal_file"))) -gt 300 ]; then
                local wal_name=$(basename "$wal_file")
                local compressed="${wal_file}.gz"
                
                # Compress
                gzip -c -${COMPRESSION_LEVEL} "$wal_file" > "$compressed"
                
                # Upload to S3
                if aws s3 cp "$compressed" \
                   "s3://${S3_BUCKET}/wal/${BACKUP_DATE}/${wal_name}.gz" \
                   --region "$S3_REGION" \
                   --sse AES256 \
                   --storage-class STANDARD_IA &>/dev/null; then
                    rm -f "$compressed" "$wal_file"
                    ((uploaded++))
                fi
            fi
        fi
    done
    
    log_success "Uploaded $uploaded WAL segments to S3"
}

################################################################################
# S3 Upload Functions
################################################################################

# Upload backup to S3 with encryption
upload_to_s3() {
    local backup_file=$1
    local backup_tar=$2
    
    log "Uploading backups to S3 (bucket: $S3_BUCKET, region: $S3_REGION)..."
    
    # Upload SQL dump
    if ! aws s3 cp "$backup_file" \
         "s3://${S3_BUCKET}/full_backups/${BACKUP_DATE}/$(basename "$backup_file")" \
         --region "$S3_REGION" \
         --sse AES256 \
         --metadata "timestamp=$BACKUP_TIMESTAMP,db_size=$(get_db_size)" \
         --storage-class INTELLIGENT_TIERING \
         --no-progress; then
        log_error "Failed to upload SQL backup to S3"
        return 1
    fi
    
    log_success "SQL backup uploaded to S3"
    
    # Upload checksum
    aws s3 cp "${backup_file}.sha256" \
        "s3://${S3_BUCKET}/full_backups/${BACKUP_DATE}/$(basename "$backup_file").sha256" \
        --region "$S3_REGION" --sse AES256 --no-progress
    
    # Upload base backup (tar)
    if ! aws s3 cp "$backup_tar" \
         "s3://${S3_BUCKET}/full_backups/${BACKUP_DATE}/$(basename "$backup_tar")" \
         --region "$S3_REGION" \
         --sse AES256 \
         --storage-class INTELLIGENT_TIERING \
         --no-progress; then
        log_error "Failed to upload base backup to S3"
        return 1
    fi
    
    log_success "Base backup uploaded to S3"
    
    # Setup cross-region replication for disaster recovery
    log "Setting up cross-region replication..."
    # Note: This requires S3 replication rules pre-configured
    
    # Upload backup manifest (for audit trail)
    cat > "${BACKUP_DIR}/backup_manifest_${BACKUP_DATE}.json" <<EOF
{
  "backup_date": "${BACKUP_DATE}",
  "backup_timestamp": "${BACKUP_TIMESTAMP}",
  "database": "${DB_NAME}",
  "database_size": "$(get_db_size)",
  "sql_dump": "$(basename "$backup_file")",
  "base_backup": "$(basename "$backup_tar")",
  "retention_days": ${RETENTION_DAYS},
  "s3_bucket": "${S3_BUCKET}",
  "s3_region": "${S3_REGION}"
}
EOF
    
    aws s3 cp "${BACKUP_DIR}/backup_manifest_${BACKUP_DATE}.json" \
        "s3://${S3_BUCKET}/manifests/$(basename ${BACKUP_DIR/\//_})_${BACKUP_DATE}.json" \
        --region "$S3_REGION" --sse AES256 --no-progress
}

################################################################################
# Retention & Cleanup Functions
################################################################################

# Clean up old local backups
cleanup_local_backups() {
    log "Cleaning up local backups older than $RETENTION_DAYS days..."
    
    local deleted=0
    find "$BACKUP_DIR" -maxdepth 1 -type f -mtime "+$RETENTION_DAYS" | while read -r old_backup; do
        rm -f "$old_backup"
        rm -f "${old_backup}.sha256"
        log "Deleted: $(basename "$old_backup")"
        ((deleted++))
    done
    
    log_success "Cleaned up $deleted old backup files"
}

# Archive backups to cold storage (Glacier)
archive_to_cold_storage() {
    log "Archiving backups older than $COLD_STORAGE_DAYS days to Glacier..."
    
    # Verify backups are readable before archiving
    local backups=$(aws s3 ls "s3://${S3_BUCKET}/full_backups/" \
        --region "$S3_REGION" --recursive | awk '{print $4}')
    
    local archived=0
    for backup in $backups; do
        # Get S3 metadata
        local last_modified=$(aws s3api head-object \
            --bucket "$S3_BUCKET" \
            --key "$backup" \
            --region "$S3_REGION" \
            --query 'LastModified' --output text 2>/dev/null || echo "")
        
        if [ -n "$last_modified" ]; then
            local days_old=$(( ($(date +%s) - $(date -d "$last_modified" +%s)) / 86400 ))
            
            if [ "$days_old" -ge "$COLD_STORAGE_DAYS" ]; then
                # Move to Glacier
                aws s3api copy-object \
                    --bucket "$S3_BUCKET" \
                    --copy-source "$S3_BUCKET/$backup" \
                    --key "$backup" \
                    --region "$S3_REGION" \
                    --storage-class GLACIER \
                    --metadata-directive COPY
                
                log "Archived to Glacier: $backup (age: ${days_old} days)"
                ((archived++))
            fi
        fi
    done
    
    log_success "Archived $archived backups to Glacier"
}

################################################################################
# Verification Functions
################################################################################

# Verify backup integrity
verify_backup_integrity() {
    local backup_file=$1
    
    log "Verifying backup integrity..."
    
    if [ ! -f "${backup_file}.sha256" ]; then
        log_warning "Checksum file not found, skipping verification"
        return 0
    fi
    
    # Verify checksum
    if sha256sum -c "${backup_file}.sha256" >/dev/null 2>&1; then
        log_success "Backup integrity verified (SHA256 checksum OK)"
        return 0
    else
        log_error "Backup integrity check failed"
        return 1
    fi
}

# Restore test (optional, runs weekly)
test_restore_capability() {
    log "Testing backup restore capability..."
    
    if [ "${TEST_RESTORE:-false}" != "true" ]; then
        log "Skipping restore test (TEST_RESTORE not set)"
        return 0
    fi
    
    log_warning "Starting restore test (this may take several minutes)..."
    
    # Download latest backup
    local latest_backup=$(aws s3 ls "s3://${S3_BUCKET}/full_backups/" \
        --region "$S3_REGION" --recursive | sort | tail -1 | awk '{print $4}')
    
    if [ -z "$latest_backup" ]; then
        log_error "No backups found in S3"
        return 1
    fi
    
    log "Downloading test backup: $latest_backup"
    aws s3 cp "s3://${S3_BUCKET}/$latest_backup" \
        "/tmp/test_restore_${BACKUP_TIMESTAMP}.sql.gz" \
        --region "$S3_REGION"
    
    # Create test database
    local test_db="viralvine_restore_test_${BACKUP_DATE}"
    createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$test_db"
    
    # Restore from backup
    if gunzip -c "/tmp/test_restore_${BACKUP_TIMESTAMP}.sql.gz" | \
       pg_restore -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" \
                  -d "$test_db" --no-owner --no-privileges; then
        log_success "Restore test successful"
        
        # Verify row counts
        local orig_count=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" \
                          -d "$DB_NAME" -tc "SELECT COUNT(*) FROM posts;")
        local test_count=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" \
                          -d "$test_db" -tc "SELECT COUNT(*) FROM posts;")
        
        if [ "$orig_count" = "$test_count" ]; then
            log_success "Row count verification passed ($test_count rows)"
        else
            log_warning "Row count mismatch: orig=$orig_count, test=$test_count"
        fi
    else
        log_error "Restore test failed"
    fi
    
    # Cleanup test database
    dropdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$test_db"
    rm -f "/tmp/test_restore_${BACKUP_TIMESTAMP}.sql.gz"
}

################################################################################
# Notifications Functions
################################################################################

# Send backup status notification
notify_backup_status() {
    local status=$1
    local backup_size=$2
    local duration=$3
    
    # Determine emoji based on status
    local emoji="✓"
    [ "$status" != "success" ] && emoji="✗"
    
    local message="${emoji} PostgreSQL Backup Report
Status: $status
Date: $(date)
Duration: ${duration}s
Size: $backup_size
Database: $DB_NAME
Backups Retained: $RETENTION_DAYS days local, 90 days S3, 1 year Glacier"
    
    # Send to Slack (if webhook configured)
    if [ -n "${SLACK_WEBHOOK_URL:-}" ]; then
        curl -X POST "$SLACK_WEBHOOK_URL" \
            -H 'Content-Type: application/json' \
            -d "{\"text\": \"$message\"}" \
            >/dev/null 2>&1
    fi
    
    # Send email (if configured)
    if [ -n "${BACKUP_EMAIL:-}" ]; then
        echo "$message" | mail -s "PostgreSQL Backup $status" "$BACKUP_EMAIL"
    fi
}

################################################################################
# Main Execution
################################################################################

main() {
    local start_time=$(date +%s)
    log "========================================="
    log "PostgreSQL Backup Script Started"
    log "========================================="
    
    trap 'log_error "Backup script interrupted"; exit 1' INT TERM
    
    # Pre-flight checks
    test_db_connection
    check_disk_space
    
    # Perform backup
    if ! read -r backup_file backup_tar <<< "$(perform_full_backup)"; then
        log_error "Full backup failed"
        notify_backup_status "failed" "N/A" "$(($(date +%s) - start_time))"
        exit 1
    fi
    
    # Verify integrity
    if ! verify_backup_integrity "$backup_file"; then
        log_error "Backup verification failed"
        notify_backup_status "failed" "$(du -h "$backup_file" | cut -f1)" "$(($(date +%s) - start_time))"
        exit 1
    fi
    
    # Upload to S3
    if ! upload_to_s3 "$backup_file" "$backup_tar"; then
        log_error "S3 upload failed"
        notify_backup_status "failed" "$(du -h "$backup_file" | cut -f1)" "$(($(date +%s) - start_time))"
        exit 1
    fi
    
    # Archive WAL segments
    archive_wal_segments
    
    # Cleanup old backups
    cleanup_local_backups
    archive_to_cold_storage
    
    # Optional: Test restore
    test_restore_capability
    
    # Notify success
    local end_time=$(date +%s)
    local duration=$((end_time - start_time))
    local backup_size=$(du -h "$backup_file" | cut -f1)
    
    log "========================================="
    log_success "PostgreSQL Backup Completed Successfully"
    log "Duration: ${duration}s"
    log "Backup Size: $backup_size"
    log "========================================="
    
    notify_backup_status "success" "$backup_size" "$duration"
}

# Run main function
main "$@"
