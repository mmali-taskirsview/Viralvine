Param(
    [ValidateSet("setup", "status", "set-context", "discover-kubeconfig", "kubeconfig-help", "next-steps", "support-bundle", "auto-unblock", "local-cluster", "precheck", "report", "doctor", "bootstrap-kubeconfig", "deploy", "preflight", "dryrun", "rollback", "history")]
    [string]$Action = "deploy",

    [string]$Namespace = "ml-pipeline",
    [string]$KubeConfigPath,
    [string]$ContextName,
    [switch]$ListContextsOnly,
    [switch]$AutoSelectSingleContext,
    [switch]$StatusOutputJson,
    [string]$StatusOutputFile,
    [switch]$ShowBootstrapCommands,
    [ValidateSet("kind", "minikube", "auto")]
    [string]$LocalClusterEngine = "auto",
    [string]$LocalClusterName = "viralvine",
    [switch]$LocalClusterDryRun,
    [switch]$LocalClusterInstallIfMissing,
    [ValidateSet("auto", "winget", "choco", "scoop")]
    [string]$LocalClusterInstaller = "auto",
    [string]$SourceKubeConfigPath,
    [string]$TargetKubeConfigPath = "$HOME/.kube/config",
    [switch]$Force,
    [switch]$NoBackup,
    [switch]$SkipContentValidation,
    [switch]$SetForCurrentSession,
    [switch]$ForceBootstrap,
    [switch]$SkipValidation,
    [switch]$EnableTranscript,
    [string]$LogDirectory = "./logs",
    [switch]$AutoFixPath,
    [switch]$PersistUserPath,
    [switch]$SkipRolloutWait,
    [int]$RolloutTimeoutSeconds = 300,

    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [switch]$BuildImages,
    [string]$ImageTag = "1.0.0",
    [switch]$UpdateImageTags,

    [string]$ServingRevision,
    [string]$OrchestratorRevision
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

$deployScript = Join-Path $scriptRoot "deploy-ml-pipeline.ps1"
$rollbackScript = Join-Path $scriptRoot "rollback-ml-pipeline.ps1"
$precheckScript = Join-Path $scriptRoot "check-ml-prereqs.ps1"
$bootstrapScript = Join-Path $scriptRoot "bootstrap-kubeconfig.ps1"
$validateScript = Join-Path $scriptRoot "validate-ml-pipeline.ps1"
$reportScript = Join-Path $scriptRoot "report-ml-environment.ps1"
$statusScript = Join-Path $scriptRoot "status-ml-pipeline.ps1"
$setContextScript = Join-Path $scriptRoot "set-kube-context.ps1"
$discoverKubeConfigScript = Join-Path $scriptRoot "discover-kubeconfig.ps1"
$kubeconfigHelpScript = Join-Path $scriptRoot "kubeconfig-help.ps1"
$nextStepsScript = Join-Path $scriptRoot "next-steps-ml-k8s.ps1"
$supportBundleScript = Join-Path $scriptRoot "collect-ml-support-bundle.ps1"
$autoUnblockScript = Join-Path $scriptRoot "auto-unblock-ml-k8s.ps1"
$localClusterScript = Join-Path $scriptRoot "bootstrap-local-cluster.ps1"

if ($Action -eq "local-cluster") {
    if (-not (Test-Path $localClusterScript)) {
        throw "Local-cluster script not found: $localClusterScript"
    }

    Write-Host "Executing local-cluster bootstrap" -ForegroundColor Cyan
    # Reset LASTEXITCODE before delegated script invocation to avoid stale values
    # from prior external commands causing false failures.
    $global:LASTEXITCODE = 0
    & $localClusterScript -Engine $LocalClusterEngine -ClusterName $LocalClusterName -DryRun:$LocalClusterDryRun -InstallIfMissing:$LocalClusterInstallIfMissing -Installer $LocalClusterInstaller
    $delegatedExitCode = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
    if ($delegatedExitCode -ne 0) {
        exit $delegatedExitCode
    }
    return
}

if ($Action -eq "auto-unblock") {
    if (-not (Test-Path $autoUnblockScript)) {
        throw "Auto-unblock script not found: $autoUnblockScript"
    }

    Write-Host "Executing auto-unblock" -ForegroundColor Cyan
    & $autoUnblockScript -ManifestPath $ManifestPath -KubeConfigPath $KubeConfigPath -ForceBootstrap:$ForceBootstrap
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "support-bundle") {
    if (-not (Test-Path $supportBundleScript)) {
        throw "Support-bundle script not found: $supportBundleScript"
    }

    Write-Host "Executing support-bundle collection" -ForegroundColor Cyan
    & $supportBundleScript -OutputRoot "./logs/support-bundles" -ManifestPath $ManifestPath -KubeConfigPath $KubeConfigPath
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "next-steps") {
    if (-not (Test-Path $nextStepsScript)) {
        throw "Next-steps script not found: $nextStepsScript"
    }

    Write-Host "Executing next-steps planner" -ForegroundColor Cyan
    & $nextStepsScript
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "kubeconfig-help") {
    if (-not (Test-Path $kubeconfigHelpScript)) {
        throw "Kubeconfig help script not found: $kubeconfigHelpScript"
    }

    Write-Host "Executing kubeconfig helper" -ForegroundColor Cyan
    & $kubeconfigHelpScript
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "discover-kubeconfig") {
    if (-not (Test-Path $discoverKubeConfigScript)) {
        throw "Discover-kubeconfig script not found: $discoverKubeConfigScript"
    }

    $discoverParams = @{}
    if ($ShowBootstrapCommands) { $discoverParams.ShowBootstrapCommands = $true }

    Write-Host "Executing kubeconfig discovery" -ForegroundColor Cyan
    & $discoverKubeConfigScript @discoverParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "set-context") {
    if (-not (Test-Path $setContextScript)) {
        throw "Set-context script not found: $setContextScript"
    }

    $contextParams = @{
        ContextName = $ContextName
        KubeConfigPath = $KubeConfigPath
    }
    if ($ListContextsOnly) { $contextParams.ListOnly = $true }
    if ($AutoSelectSingleContext) { $contextParams.AutoSelectSingleContext = $true }

    Write-Host "Executing context selection" -ForegroundColor Cyan
    & $setContextScript @contextParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "status") {
    if (-not (Test-Path $statusScript)) {
        throw "Status script not found: $statusScript"
    }

    Write-Host "Executing readiness status" -ForegroundColor Cyan

    $statusParams = @{
        ManifestPath = $ManifestPath
        KubeConfigPath = $KubeConfigPath
    }
    if ($StatusOutputJson) { $statusParams.OutputJson = $true }
    if ($StatusOutputFile) { $statusParams.OutputFile = $StatusOutputFile }

    & $statusScript @statusParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "doctor") {
    $scriptsToCheck = @(
        (Join-Path $scriptRoot "ml-pipeline-common.ps1"),
        $bootstrapScript,
        $precheckScript,
        $reportScript,
        $validateScript,
        $deployScript,
        $rollbackScript,
        (Join-Path $scriptRoot "manage-ml-pipeline.ps1")
    )

    $hasParserError = $false
    foreach ($scriptPath in $scriptsToCheck) {
        if (-not (Test-Path $scriptPath)) {
            Write-Host "[doctor] missing: $scriptPath" -ForegroundColor Red
            $hasParserError = $true
            continue
        }

        $parseErrors = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$null, [ref]$parseErrors)
        if ($parseErrors -and $parseErrors.Count -gt 0) {
            Write-Host "[doctor] parser errors in: $scriptPath" -ForegroundColor Red
            foreach ($err in $parseErrors) {
                Write-Host ("  - {0} (line {1})" -f $err.Message, $err.Extent.StartLineNumber) -ForegroundColor Red
            }
            $hasParserError = $true
        }
        else {
            Write-Host "[doctor] ok: $scriptPath" -ForegroundColor Green
        }
    }

    if ($hasParserError) {
        exit 1
    }

    Write-Host "[doctor] all scripts parsed successfully." -ForegroundColor Green
    return
}

if ($Action -eq "report") {
    if (-not (Test-Path $reportScript)) {
        throw "Environment report script not found: $reportScript"
    }

    Write-Host "Executing environment report" -ForegroundColor Cyan
    & $reportScript -OutputDirectory $LogDirectory
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "setup") {
    if (-not (Test-Path $precheckScript)) {
        throw "Prerequisite checker script not found: $precheckScript"
    }
    if (-not (Test-Path $validateScript)) {
        throw "Validation script not found: $validateScript"
    }
    if (-not (Test-Path $setContextScript)) {
        throw "Set-context script not found: $setContextScript"
    }

    $effectiveKubeConfigPath = $KubeConfigPath

    if ($SourceKubeConfigPath) {
        if (-not (Test-Path $bootstrapScript)) {
            throw "Kubeconfig bootstrap script not found: $bootstrapScript"
        }

        $bootstrapParams = @{
            SourceKubeConfigPath = $SourceKubeConfigPath
            TargetKubeConfigPath = $TargetKubeConfigPath
        }
        if ($Force) { $bootstrapParams.Force = $true }
        if ($NoBackup) { $bootstrapParams.NoBackup = $true }
        if ($SkipContentValidation) { $bootstrapParams.SkipContentValidation = $true }
        if ($SetForCurrentSession) { $bootstrapParams.SetForCurrentSession = $true }

        Write-Host "[setup] Bootstrapping kubeconfig..." -ForegroundColor Cyan
        & $bootstrapScript @bootstrapParams
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }

        $effectiveKubeConfigPath = $TargetKubeConfigPath
    }

    if ($ContextName -or $AutoSelectSingleContext) {
        $setupContextParams = @{
            KubeConfigPath = $effectiveKubeConfigPath
            ContextName = $ContextName
        }
        if ($AutoSelectSingleContext) { $setupContextParams.AutoSelectSingleContext = $true }

        Write-Host "[setup] Selecting context..." -ForegroundColor Cyan
        & $setContextScript @setupContextParams
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }
    }

    $precheckParams = @{}
    if ($BuildImages) { $precheckParams.RequireDocker = $true }
    if ($AutoFixPath) { $precheckParams.AutoFixPath = $true }
    if ($PersistUserPath) { $precheckParams.PersistUserPath = $true }
    if ($effectiveKubeConfigPath) { $precheckParams.KubeConfigPath = $effectiveKubeConfigPath }

    Write-Host "[setup] Running precheck..." -ForegroundColor Cyan
    & $precheckScript @precheckParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    if ($SkipValidation) {
        Write-Host "[setup] SkipValidation enabled. Setup completed after precheck." -ForegroundColor Green
        return
    }

    $validateParams = @{
        Namespace = $Namespace
        ManifestPath = $ManifestPath
        RunWrapperChecks = $true
    }
    if ($effectiveKubeConfigPath) { $validateParams.KubeConfigPath = $effectiveKubeConfigPath }

    Write-Host "[setup] Running validation..." -ForegroundColor Cyan
    & $validateScript @validateParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }

    Write-Host "[setup] Setup completed successfully." -ForegroundColor Green
    return
}

if ($Action -eq "bootstrap-kubeconfig") {
    if (-not (Test-Path $bootstrapScript)) {
        throw "Kubeconfig bootstrap script not found: $bootstrapScript"
    }

    if ([string]::IsNullOrWhiteSpace($SourceKubeConfigPath)) {
        throw "SourceKubeConfigPath is required for -Action bootstrap-kubeconfig"
    }

    $bootstrapParams = @{
        SourceKubeConfigPath = $SourceKubeConfigPath
        TargetKubeConfigPath = $TargetKubeConfigPath
    }
    if ($Force) { $bootstrapParams.Force = $true }
    if ($NoBackup) { $bootstrapParams.NoBackup = $true }
    if ($SkipContentValidation) { $bootstrapParams.SkipContentValidation = $true }
    if ($SetForCurrentSession) { $bootstrapParams.SetForCurrentSession = $true }

    Write-Host "Executing kubeconfig bootstrap" -ForegroundColor Cyan
    & $bootstrapScript @bootstrapParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if ($Action -eq "precheck") {
    if (-not (Test-Path $precheckScript)) {
        throw "Prerequisite checker script not found: $precheckScript"
    }

    $precheckParams = @{}
    if ($BuildImages) { $precheckParams.RequireDocker = $true }
    if ($AutoFixPath) { $precheckParams.AutoFixPath = $true }
    if ($PersistUserPath) { $precheckParams.PersistUserPath = $true }
    if ($KubeConfigPath) { $precheckParams.KubeConfigPath = $KubeConfigPath }

    Write-Host "Executing prerequisites check" -ForegroundColor Cyan
    & $precheckScript @precheckParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

if (-not (Test-Path $deployScript)) {
    throw "Deploy script not found: $deployScript"
}

if (-not (Test-Path $rollbackScript)) {
    throw "Rollback script not found: $rollbackScript"
}

if ($Action -in @("deploy", "preflight", "dryrun")) {
    $deployParams = @{
        Namespace = $Namespace
        ManifestPath = $ManifestPath
        KubeConfigPath = $KubeConfigPath
        ImageTag = $ImageTag
        RolloutTimeoutSeconds = $RolloutTimeoutSeconds
        LogDirectory = $LogDirectory
    }

    if ($BuildImages) { $deployParams.BuildImages = $true }
    if ($UpdateImageTags) { $deployParams.UpdateImageTags = $true }
    if ($EnableTranscript) { $deployParams.EnableTranscript = $true }
    if ($SkipRolloutWait) { $deployParams.SkipRolloutWait = $true }

    if ($Action -eq "preflight") { $deployParams.PreflightOnly = $true }
    if ($Action -eq "dryrun") { $deployParams.DryRun = $true }

    Write-Host "Executing deploy workflow action: $Action" -ForegroundColor Cyan
    & $deployScript @deployParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
    return
}

$rollbackParams = @{
    Namespace = $Namespace
    KubeConfigPath = $KubeConfigPath
    RolloutTimeoutSeconds = $RolloutTimeoutSeconds
    LogDirectory = $LogDirectory
}

if ($ServingRevision) { $rollbackParams.ServingRevision = $ServingRevision }
if ($OrchestratorRevision) { $rollbackParams.OrchestratorRevision = $OrchestratorRevision }
if ($EnableTranscript) { $rollbackParams.EnableTranscript = $true }
if ($SkipRolloutWait) { $rollbackParams.SkipRolloutWait = $true }
if ($Action -eq "history") { $rollbackParams.ShowHistoryOnly = $true }

Write-Host "Executing rollback workflow action: $Action" -ForegroundColor Cyan
& $rollbackScript @rollbackParams
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
