# PostgreSQL Automated Backup Script for Windows
# Purpose: Full backup + WAL archiving to S3 with encryption & compression
# Frequency: Run daily at 2 AM UTC via Windows Task Scheduler
# Retention: 7 daily local + 90 days S3 + 1 year cold storage

param(
    [string]$BackupDir = "C:\backups\postgresql",
    [string]$DbHost = $env:DB_HOST ?? "postgres-primary",
    [int]$DbPort = 5432,
    [string]$DbUser = $env:DB_USER ?? "postgres",
    [string]$DbName = $env:DB_NAME ?? "viralvine",
    [string]$S3Bucket = $env:BACKUP_S3_BUCKET ?? "viralvine-backups",
    [string]$S3Region = $env:BACKUP_S3_REGION ?? "ap-southeast-1",
    [int]$CompressionLevel = 6,
    [int]$RetentionDays = 7,
    [int]$ColdStorageDays = 90,
    [switch]$TestRestore = $false
)

$ErrorActionPreference = "Stop"
$VerbosePreference = "Continue"

# Configuration
$BackupTimestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupDate = Get-Date -Format "yyyyMMdd"
$LogFile = "C:\var\log\postgresql_backup_${BackupTimestamp}.log"
$env:PGPASSWORD = $env:DB_PASSWORD ?? "postgres"

#############################################################################
# Utility Functions
#############################################################################

function Write-Log {
    param([string]$Message, [string]$Level = "INFO")
    
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $logMessage = "[$timestamp] [$Level] $Message"
    
    Add-Content -Path $LogFile -Value $logMessage
    
    switch ($Level) {
        "ERROR"   { Write-Host $logMessage -ForegroundColor Red }
        "SUCCESS" { Write-Host $logMessage -ForegroundColor Green }
        "WARNING" { Write-Host $logMessage -ForegroundColor Yellow }
        default   { Write-Host $logMessage }
    }
}

function Test-DbConnection {
    Write-Log "Testing database connection to ${DbHost}:${DbPort}..."
    
    try {
        $result = psql -h $DbHost -p $DbPort -U $DbUser -d $DbName `
                       -c "SELECT 1;" 2>$null
        
        if ($LASTEXITCODE -ne 0) {
            Write-Log "Cannot connect to database" "ERROR"
            exit 1
        }
        
        Write-Log "Database connection successful" "SUCCESS"
    }
    catch {
        Write-Log "Connection test failed: $_" "ERROR"
        exit 1
    }
}

function Test-DiskSpace {
    Write-Log "Checking available disk space in $BackupDir..."
    
    $drive = Get-PSDrive -Name ($BackupDir[0])
    $available = $drive.Free
    
    # Expect ~30GB uncompressed, ~8GB compressed
    if ($available -lt 10GB) {
        Write-Log "Less than 10GB available disk space" "WARNING"
    }
    else {
        $availableGB = [math]::Round($available / 1GB, 2)
        Write-Log "Sufficient disk space available (${availableGB} GB)" "SUCCESS"
    }
}

function Get-DbSize {
    $size = psql -h $DbHost -p $DbPort -U $DbUser -d $DbName `
                 -tc "SELECT pg_size_pretty(pg_database_size('$DbName'));"
    return $size.Trim()
}

#############################################################################
# Backup Functions
#############################################################################

function New-FullBackup {
    param(
        [string]$BackupName = "full_backup_${BackupDate}"
    )
    
    $backupFile = "$BackupDir\${BackupName}.sql.gz"
    $backupTar = "$BackupDir\${BackupName}.tar.gz"
    
    Write-Log "Starting full database backup: $BackupName"
    Write-Log "Database size: $(Get-DbSize)"
    
    # Create backup directory if not exists
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    
    # Method 1: pg_dump SQL-level backup
    Write-Log "Dumping database to SQL..."
    
    try {
        $dump = pg_dump -h $DbHost -p $DbPort -U $DbUser -d $DbName `
                        --format=custom --jobs=4 --verbose 2>&1
        
        if ($LASTEXITCODE -ne 0) {
            Write-Log "pg_dump failed" "ERROR"
            return $null
        }
        
        # Compress with gzip
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($dump)
        $fileStream = [System.IO.File]::OpenWrite($backupFile)
        $gzipStream = New-Object System.IO.Compression.GZipStream $fileStream, ([System.IO.Compression.CompressionMode]::Compress)
        $gzipStream.Write($bytes, 0, $bytes.Length)
        $gzipStream.Close()
        
        $backupSize = (Get-Item $backupFile).Length / 1MB
        Write-Log "SQL backup created: $backupFile (${backupSize} MB)" "SUCCESS"
    }
    catch {
        Write-Log "Failed to create database dump: $_" "ERROR"
        return $null
    }
    
    # Method 2: pg_basebackup (point-in-time binary backup)
    Write-Log "Creating base backup for PITR..."
    $backupBasedir = "$BackupDir\${BackupName}_base"
    
    try {
        pg_basebackup -h $DbHost -p $DbPort -U $DbUser `
                      -D $backupBasedir -Ft -z -N `
                      -X stream -c fast 2>&1 | Out-Null
        
        if ($LASTEXITCODE -ne 0) {
            Write-Log "pg_basebackup failed" "ERROR"
            return $null
        }
        
        # Compress with tar + gzip
        & tar czf $backupTar -C $BackupDir "${BackupName}_base" 2>$null
        
        $tarSize = (Get-Item $backupTar).Length / 1MB
        Remove-Item -Path $backupBasedir -Recurse -Force
        Write-Log "Base backup created: $backupTar (${tarSize} MB)" "SUCCESS"
    }
    catch {
        Write-Log "Failed to create base backup: $_" "ERROR"
        return $null
    }
    
    # Compute checksums
    Write-Log "Computing backup checksums..."
    $sha256Files = @($backupFile, $backupTar)
    
    foreach ($file in $sha256Files) {
        $hash = (Get-FileHash -Path $file -Algorithm SHA256).Hash
        "$hash  $(Split-Path -Leaf $file)" | Out-File -FilePath "${file}.sha256" -Encoding UTF8
    }
    
    Write-Log "Checksums computed" "SUCCESS"
    
    return @($backupFile, $backupTar)
}

#############################################################################
# WAL Archiving Functions
#############################################################################

function New-WalArchive {
    Write-Log "Archiving WAL segments to S3..."
    
    $walDir = "C:\var\lib\postgresql\pg_wal\archive"
    New-Item -ItemType Directory -Path $walDir -Force | Out-Null
    
    $uploaded = 0
    $files = Get-ChildItem -Path $walDir -File -ErrorAction SilentlyContinue
    
    foreach ($file in $files) {
        $fileAge = (Get-Date) - $file.LastWriteTime
        
        if ($fileAge.TotalSeconds -gt 300) {  # Older than 5 minutes
            $walName = $file.Name
            $compressed = "$($file.FullName).gz"
            
            try {
                # Compress file
                $sourceStream = [System.IO.File]::OpenRead($file.FullName)
                $targetStream = [System.IO.File]::Create($compressed)
                $gzipStream = New-Object System.IO.Compression.GZipStream $targetStream, ([System.IO.Compression.CompressionMode]::Compress)
                $sourceStream.CopyTo($gzipStream)
                $gzipStream.Close()
                $sourceStream.Close()
                
                # Upload to S3
                aws s3 cp $compressed `
                    "s3://${S3Bucket}/wal/${BackupDate}/${walName}.gz" `
                    --region $S3Region `
                    --sse AES256 `
                    --storage-class STANDARD_IA | Out-Null
                
                if ($LASTEXITCODE -eq 0) {
                    Remove-Item -Path $compressed, $file.FullName -Force
                    $uploaded++
                }
            }
            catch {
                Write-Log "Failed to archive WAL segment $walName`: $_" "WARNING"
            }
        }
    }
    
    Write-Log "Uploaded $uploaded WAL segments to S3" "SUCCESS"
}

#############################################################################
# S3 Upload Functions
#############################################################################

function New-S3Upload {
    param(
        [string]$BackupFile,
        [string]$BackupTar
    )
    
    Write-Log "Uploading backups to S3 (bucket: $S3Bucket, region: $S3Region)..."
    
    # Create metadata JSON
    $metadata = @{
        timestamp = $BackupTimestamp
        db_size   = Get-DbSize
    } | ConvertTo-Json
    
    # Upload SQL dump
    Write-Log "Uploading SQL backup to S3..."
    aws s3 cp $BackupFile `
        "s3://${S3Bucket}/full_backups/${BackupDate}/$(Split-Path -Leaf $BackupFile)" `
        --region $S3Region `
        --sse AES256 `
        --storage-class INTELLIGENT_TIERING `
        --metadata $metadata | Out-Null
    
    if ($LASTEXITCODE -ne 0) {
        Write-Log "Failed to upload SQL backup to S3" "ERROR"
        return $false
    }
    
    Write-Log "SQL backup uploaded to S3" "SUCCESS"
    
    # Upload checksum
    aws s3 cp "${BackupFile}.sha256" `
        "s3://${S3Bucket}/full_backups/${BackupDate}/$(Split-Path -Leaf $BackupFile).sha256" `
        --region $S3Region --sse AES256 | Out-Null
    
    # Upload base backup
    Write-Log "Uploading base backup to S3..."
    aws s3 cp $BackupTar `
        "s3://${S3Bucket}/full_backups/${BackupDate}/$(Split-Path -Leaf $BackupTar)" `
        --region $S3Region `
        --sse AES256 `
        --storage-class INTELLIGENT_TIERING | Out-Null
    
    if ($LASTEXITCODE -ne 0) {
        Write-Log "Failed to upload base backup to S3" "ERROR"
        return $false
    }
    
    Write-Log "Base backup uploaded to S3" "SUCCESS"
    return $true
}

#############################################################################
# Retention & Cleanup Functions
#############################################################################

function Remove-OldBackups {
    Write-Log "Cleaning up local backups older than $RetentionDays days..."
    
    $deleted = 0
    $cutoffDate = (Get-Date).AddDays(-$RetentionDays)
    
    Get-ChildItem -Path $BackupDir -File -ErrorAction SilentlyContinue | 
    Where-Object { $_.LastWriteTime -lt $cutoffDate } | 
    ForEach-Object {
        Remove-Item -Path $_.FullName -Force
        Write-Log "Deleted: $($_.Name)"
        $deleted++
    }
    
    Write-Log "Cleaned up $deleted old backup files" "SUCCESS"
}

function Move-ToColdStorage {
    Write-Log "Archiving backups older than $ColdStorageDays days to Glacier..."
    
    $archived = 0
    
    $backups = aws s3 ls "s3://${S3Bucket}/full_backups/" `
                    --region $S3Region --recursive | 
               ForEach-Object { $_.Split() | Select-Object -Last 1 }
    
    foreach ($backup in $backups) {
        try {
            $metadata = aws s3api head-object `
                            --bucket $S3Bucket `
                            --key $backup `
                            --region $S3Region `
                            --output json | ConvertFrom-Json
            
            $lastModified = [datetime]$metadata.LastModified
            $daysOld = ((Get-Date) - $lastModified).Days
            
            if ($daysOld -ge $ColdStorageDays) {
                aws s3api copy-object `
                    --bucket $S3Bucket `
                    --copy-source "${S3Bucket}/${backup}" `
                    --key $backup `
                    --region $S3Region `
                    --storage-class GLACIER `
                    --metadata-directive COPY | Out-Null
                
                Write-Log "Archived to Glacier: $backup (age: $daysOld days)"
                $archived++
            }
        }
        catch {
            Write-Log "Failed to archive $backup`: $_" "WARNING"
        }
    }
    
    Write-Log "Archived $archived backups to Glacier" "SUCCESS"
}

#############################################################################
# Verification Functions
#############################################################################

function Test-BackupIntegrity {
    param([string]$BackupFile)
    
    Write-Log "Verifying backup integrity..."
    
    $checksumFile = "${BackupFile}.sha256"
    if (-not (Test-Path $checksumFile)) {
        Write-Log "Checksum file not found, skipping verification" "WARNING"
        return $true
    }
    
    $expectedHash, $filename = (Get-Content $checksumFile) -split '\s+', 2
    $actualHash = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
    
    if ($actualHash -eq $expectedHash) {
        Write-Log "Backup integrity verified (SHA256 checksum OK)" "SUCCESS"
        return $true
    }
    else {
        Write-Log "Backup integrity check failed" "ERROR"
        return $false
    }
}

#############################################################################
# Main Execution
#############################################################################

function Invoke-BackupScript {
    $startTime = Get-Date
    Write-Log "========================================="
    Write-Log "PostgreSQL Backup Script Started"
    Write-Log "========================================="
    
    # Pre-flight checks
    Test-DbConnection
    Test-DiskSpace
    
    # Perform backup
    $backupFiles = New-FullBackup
    if ($null -eq $backupFiles) {
        Write-Log "Full backup failed" "ERROR"
        Send-NotificationEmail "failed" "N/A" ([int](((Get-Date) - $startTime).TotalSeconds))
        exit 1
    }
    
    $backupFile = $backupFiles[0]
    $backupTar = $backupFiles[1]
    
    # Verify integrity
    if (-not (Test-BackupIntegrity $backupFile)) {
        Write-Log "Backup verification failed" "ERROR"
        Send-NotificationEmail "failed" ((Get-Item $backupFile).Length / 1MB) ([int](((Get-Date) - $startTime).TotalSeconds))
        exit 1
    }
    
    # Upload to S3
    if (-not (New-S3Upload $backupFile $backupTar)) {
        Write-Log "S3 upload failed" "ERROR"
        Send-NotificationEmail "failed" ((Get-Item $backupFile).Length / 1MB) ([int](((Get-Date) - $startTime).TotalSeconds))
        exit 1
    }
    
    # Archive WAL segments
    New-WalArchive
    
    # Cleanup old backups
    Remove-OldBackups
    Move-ToColdStorage
    
    # Notify success
    $endTime = Get-Date
    $duration = [int](($endTime - $startTime).TotalSeconds)
    $backupSize = [math]::Round((Get-Item $backupFile).Length / 1MB, 2)
    
    Write-Log "========================================="
    Write-Log "PostgreSQL Backup Completed Successfully" "SUCCESS"
    Write-Log "Duration: ${duration}s"
    Write-Log "Backup Size: ${backupSize} MB"
    Write-Log "========================================="
    
    Send-NotificationEmail "success" $backupSize $duration
}

function Send-NotificationEmail {
    param(
        [string]$Status,
        [double]$Size,
        [int]$Duration
    )
    
    if ($null -eq $env:BACKUP_EMAIL) {
        return
    }
    
    $emoji = if ($Status -eq "success") { "✓" } else { "✗" }
    $subject = "PostgreSQL Backup $Status - $(Get-Date -Format 'yyyy-MM-dd')"
    $body = @"
$emoji PostgreSQL Backup Report
Status: $Status
Date: $(Get-Date)
Duration: ${Duration}s
Size: ${Size} MB
Database: $DbName
Retention: $RetentionDays days local, 90 days S3, 1 year Glacier
"@
    
    Send-MailMessage -From "backup@viralvine.local" `
                     -To $env:BACKUP_EMAIL `
                     -Subject $subject `
                     -Body $body `
                     -SmtpServer $env:SMTP_SERVER `
                     -ErrorAction SilentlyContinue
}

# Execute
Invoke-BackupScript
