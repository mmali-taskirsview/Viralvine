#!/bin/bash
################################################################################
# WAL Archiving to S3 Script
# Purpose: Archive PostgreSQL WAL segments to S3 for point-in-time recovery
# Used by: PostgreSQL archive_command in postgresql.conf
# Format: wal-archive-s3.sh %p %f (path, filename)
# Called by PostgreSQL every ~16 MB or 5 minutes
################################################################################

set -euo pipefail

# Input parameters passed by PostgreSQL
WAL_PATH="${1}"      # Full path to WAL file (e.g., /var/lib/postgresql/pg_wal/000000010000000000000001)
WAL_FILE="${2}"      # WAL filename (e.g., 000000010000000000000001)

# Configuration
S3_BUCKET="${BACKUP_S3_BUCKET:-viralvine-backups}"
S3_REGION="${BACKUP_S3_REGION:-ap-southeast-1}"
COMPRESSION_LEVEL=6
LOG_DIR="/var/log/postgresql"
LOG_FILE="${LOG_DIR}/wal_archive_$(date +%Y%m%d).log"
RETRY_MAX=3
RETRY_DELAY=5  # seconds

################################################################################
# Logging Functions
################################################################################

mkdir -p "$LOG_DIR"

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $*" >> "$LOG_FILE"
}

log_success() {
    log "SUCCESS: $*"
}

log_error() {
    log "ERROR: $*"
    echo "ERROR: $*" >&2
}

################################################################################
# Main Archive Function
################################################################################

archive_wal() {
    local retry_count=0
    local temp_compressed="/tmp/${WAL_FILE}.gz"
    
    log "Starting WAL archive: $WAL_FILE (source: $WAL_PATH)"
    
    # Verify WAL file exists and is readable
    if [ ! -f "$WAL_PATH" ]; then
        log_error "WAL file not found: $WAL_PATH"
        return 1
    fi
    
    if [ ! -r "$WAL_PATH" ]; then
        log_error "WAL file not readable: $WAL_PATH"
        return 1
    fi
    
    # Compress WAL file
    log "Compressing WAL file..."
    if ! gzip -c -${COMPRESSION_LEVEL} "$WAL_PATH" > "$temp_compressed"; then
        log_error "Failed to compress WAL file"
        rm -f "$temp_compressed"
        return 1
    fi
    
    local compressed_size=$(stat -f%z "$temp_compressed" 2>/dev/null || stat -c%s "$temp_compressed")
    log "Compressed size: $((compressed_size / 1024)) KB"
    
    # Retry logic for S3 upload
    while [ $retry_count -lt $RETRY_MAX ]; do
        log "Uploading to S3 (attempt $((retry_count + 1))/$RETRY_MAX)..."
        
        if aws s3 cp "$temp_compressed" \
           "s3://${S3_BUCKET}/wal/$(date +%Y%m%d)/${WAL_FILE}.gz" \
           --region "$S3_REGION" \
           --sse AES256 \
           --storage-class STANDARD_IA \
           --quiet; then
            
            log_success "WAL segment uploaded: $WAL_FILE"
            rm -f "$temp_compressed"
            return 0
        fi
        
        ((retry_count++))
        if [ $retry_count -lt $RETRY_MAX ]; then
            log "Upload failed, retrying in ${RETRY_DELAY}s..."
            sleep "$RETRY_DELAY"
        fi
    done
    
    log_error "Failed to upload WAL after $RETRY_MAX attempts"
    rm -f "$temp_compressed"
    return 1
}

################################################################################
# Entry Point
################################################################################

archive_wal
exit $?
