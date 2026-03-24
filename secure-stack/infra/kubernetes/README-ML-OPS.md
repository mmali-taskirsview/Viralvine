# ML Pipeline Kubernetes Operations

This runbook covers the local scripts used to manage ML pipeline deployment and rollback:

- `manage-ml-pipeline.ps1` (single entrypoint)
- `deploy-ml-pipeline.ps1`
- `rollback-ml-pipeline.ps1`
- `validate-ml-pipeline.ps1` (CI-safe checks)

## Prerequisites

- `kubectl` is installed and available in PATH.
- You have a valid Kubernetes context selected.
- `docker` is available if you use `-BuildImages`.
- Run commands from repository root (`D:/product/viralvine`) or use absolute script paths.

## Single Entrypoint

Use `manage-ml-pipeline.ps1` for all operations.

### One-command setup

If you have a kubeconfig file and want bootstrap + precheck + validation in one run:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action setup -SourceKubeConfigPath C:\path\to\config -Force -AutoFixPath
```

Run setup without validation (bootstrap + precheck only):

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action setup -SourceKubeConfigPath C:\path\to\config -Force -AutoFixPath -SkipValidation
```

Setup with automatic single-context selection:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action setup -SourceKubeConfigPath C:\path\to\config -Force -AutoSelectSingleContext -AutoFixPath
```

### Prerequisites check

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck
```

### Environment report

Generate a timestamped troubleshooting report:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action report
```

### Readiness status

Quick readiness summary with actionable next command:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action status
```

With explicit kubeconfig:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action status -KubeConfigPath C:\path\to\config
```

Emit machine-readable JSON:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action status -StatusOutputJson
```

Write JSON to file:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action status -StatusOutputJson -StatusOutputFile .\secure-stack\infra\kubernetes\logs\status.json
```

### Context selection

List available contexts:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action set-context -ListContextsOnly
```

Set active context:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action set-context -ContextName <context-name>
```

Auto-select context when exactly one is available:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action set-context -AutoSelectSingleContext
```

Set context with explicit kubeconfig:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action set-context -ContextName <context-name> -KubeConfigPath C:\path\to\config
```

### Kubeconfig discovery

Search common local paths for kubeconfig candidates:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action discover-kubeconfig
```

Show ready-to-run bootstrap commands for discovered files:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action discover-kubeconfig -ShowBootstrapCommands
```

Emit discovery results as JSON:

```powershell
.\secure-stack\infra\kubernetes\discover-kubeconfig.ps1 -OutputJson
```

Write discovery JSON to file:

```powershell
.\secure-stack\infra\kubernetes\discover-kubeconfig.ps1 -OutputJson -OutputFile .\secure-stack\infra\kubernetes\logs\discover-kubeconfig.json
```

### Kubeconfig provider help

Detect installed cloud CLIs and print commands to fetch cluster credentials:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action kubeconfig-help
```

If no providers are installed, it also prints install commands for `winget`/`choco`/`scoop` when available.

### Next-steps planner

Print a prioritized, command-by-command unblock plan for the current machine:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action next-steps
```

The planner emits install commands tailored to detected package managers (`winget`, `choco`, `scoop`) when tools are missing.

### Support bundle

Collect a timestamped troubleshooting bundle (environment report, status JSON, next-steps text):

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action support-bundle
```

### Auto-unblock

Try automatic unblock flow (discover/bootstrap kubeconfig, auto-select context, run status):

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action auto-unblock
```

### Local cluster bootstrap

Bootstrap a local Kubernetes cluster with `kind` or `minikube`:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action local-cluster -LocalClusterEngine auto
```

Dry run local cluster bootstrap:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action local-cluster -LocalClusterEngine auto -LocalClusterDryRun
```

When no local cluster engine is installed, dry-run mode prints install commands for available package managers.

Try automatic install of missing local cluster tooling, then bootstrap:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action local-cluster -LocalClusterEngine auto -LocalClusterInstallIfMissing
```

Force a specific installer when auto-detection is not desired:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action local-cluster -LocalClusterEngine auto -LocalClusterInstallIfMissing -LocalClusterInstaller winget
```

Preview install+bootstrap actions without changing the machine:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action local-cluster -LocalClusterEngine auto -LocalClusterInstallIfMissing -LocalClusterDryRun
```

### Script parser check

Run a PowerShell parser sanity check on all ML ops scripts:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action doctor
```

### Kubeconfig bootstrap

Copy a kubeconfig file to default location with backup safety:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\path\to\config
```

Overwrite existing target file:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\path\to\config -Force
```

Bootstrap validates kubeconfig structure (`apiVersion`, `clusters`, `contexts`, `users`) before install.

If you need to bypass validation for a non-standard file:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\path\to\config -Force -SkipContentValidation
```

Also set `KUBECONFIG` for the current session:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\path\to\config -Force -SetForCurrentSession
```

Custom target path:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\path\to\config -TargetKubeConfigPath C:\Users\<user>\.kube\config
```

Use an explicit kubeconfig file:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck -KubeConfigPath C:\path\to\config
```

Auto-fix current session PATH when a known install location is detected:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck -AutoFixPath
```

Persist detected path to user PATH as well:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck -AutoFixPath -PersistUserPath
```

### Preflight (no apply)

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action preflight
```

Preflight with explicit kubeconfig:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action preflight -KubeConfigPath C:\path\to\config
```

### Dry run apply (client-side)

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action dryrun
```

### Deploy

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action deploy
```

### Deploy with image updates and build

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action deploy -BuildImages -UpdateImageTags -ImageTag 1.0.1
```

### Rollback history

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action history
```

### Rollback to previous revision

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action rollback
```

### Rollback to explicit revisions

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action rollback -ServingRevision 3 -OrchestratorRevision 2
```

## Transcript Logging

Add transcript logging to any operation:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action deploy -EnableTranscript
```

Custom log directory:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action deploy -EnableTranscript -LogDirectory .\secure-stack\infra\kubernetes\logs
```

## CI-Safe Validation

Use the validation script to check tooling and manifest validity without changing cluster resources:

```powershell
.\secure-stack\infra\kubernetes\validate-ml-pipeline.ps1
```

Validation with explicit kubeconfig:

```powershell
.\secure-stack\infra\kubernetes\validate-ml-pipeline.ps1 -KubeConfigPath C:\path\to\config
```

To also execute dryrun and preflight wrappers:

```powershell
.\secure-stack\infra\kubernetes\validate-ml-pipeline.ps1 -RunWrapperChecks
```

Standalone prerequisite checker:

```powershell
.\secure-stack\infra\kubernetes\check-ml-prereqs.ps1
```

Standalone with auto-fix:

```powershell
.\secure-stack\infra\kubernetes\check-ml-prereqs.ps1 -AutoFixPath
```

Require docker for build-capable environments:

```powershell
.\secure-stack\infra\kubernetes\check-ml-prereqs.ps1 -RequireDocker
```

## Operational Notes

- `preflight` validates context and manifest syntax.
- `dryrun` runs `kubectl apply --dry-run=client`.
- `history` does not modify resources.
- `rollback` can optionally wait for rollout completion unless `-SkipRolloutWait` is set.

## Troubleshooting

### kubectl not found in PATH

If you see `kubectl is required but was not found in PATH`:

1. Install `kubectl` and reopen your shell.
2. Verify in PowerShell:

```powershell
Get-Command kubectl
kubectl version --client
```

3. If not found, add kubectl install folder to user PATH and restart terminal.

PowerShell example to append a folder to user PATH:

```powershell
[Environment]::SetEnvironmentVariable('Path', $env:Path + ';C:\path\to\folder', 'User')
```

The precheck command also auto-detects common Windows install locations and prints a ready-to-run PATH command:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck
```

### kubectl context is not configured

If precheck reports `kubectl context is not configured`:

1. List contexts:

```powershell
kubectl config get-contexts
```

2. Select one:

```powershell
kubectl config use-context <context-name>
```

3. Re-run precheck:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck
```

### kubeconfig file is missing

If the default kubeconfig file does not exist at `C:\Users\<user>\.kube\config`:

1. Obtain kubeconfig from your cluster platform.
2. Save it to default location, or use explicit path:

```powershell
.\secure-stack\infra\kubernetes\manage-ml-pipeline.ps1 -Action precheck -KubeConfigPath C:\path\to\config
```

3. Then run validation:

```powershell
.\secure-stack\infra\kubernetes\validate-ml-pipeline.ps1 -KubeConfigPath C:\path\to\config -RunWrapperChecks
```
