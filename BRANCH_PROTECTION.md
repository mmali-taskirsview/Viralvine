# Branch Protection Setup Guide

This guide explains how to configure GitHub branch protection rules for ViralVine to enforce security checks and review requirements.

## Overview

Branch protection prevents accidental or malicious changes to critical branches (`main` and `master`) by requiring status checks to pass and enforcing review processes.

## Required Status Checks

Before merging to `main` or `master`, the following CI/CD workflows **must pass**:

1. **Security CI / Maintenance Lifecycle Logic** - Validates maintenance automation
2. **Security CI / Rust API Checks** - Rust formatting, linting, tests, dependency audit
3. **Security CI / Next.js Checks** - Next.js build, tests, dependency audit
4. **Mobile Expo Checks** - Expo doctor, build validation, dependency audit
5. **CodeQL / Analyze (javascript-typescript)** - Static analysis for JS/TS code
6. **CodeQL / Analyze (rust)** - Static analysis for Rust code
7. **Secret Scan / Gitleaks** - Detects accidentally committed secrets

## Setup Instructions

### Step 1: Navigate to Branch Protection Settings

1. Go to your repository on GitHub
2. Click **Settings** (top right)
3. In the left sidebar, click **Branches**
4. Under "Branch protection rules", click **Add rule**

### Step 2: Configure for `main` Branch

**Branch name pattern:** `main`

### Step 3: Enable Required Status Checks

1. ✅ Check **Require status checks to pass before merging**
2. ✅ Check **Require branches to be up to date before merging**
3. Under "Status checks that are required to pass", search for and **select**:
   - `Security CI / Maintenance Lifecycle Logic`
   - `Security CI / Rust API Checks`
   - `Security CI / Next.js Checks`
   - `Mobile Expo Checks`
   - `CodeQL / Analyze (javascript-typescript)`
   - `CodeQL / Analyze (rust)`
   - `Secret Scan / Gitleaks`

### Step 4: Enforce Review Requirements

1. ✅ Check **Require a pull request before merging**
2. Under "Pull request reviews":
   - ✅ Check **Require code reviews before merging**
   - Set **Number of required reviewers**: `1`
   - ✅ Check **Require review from code owners**
   - ✅ Check **Dismiss stale pull request approvals when new commits are pushed**
   - ✅ Check **Require approval of the most recent push**

### Step 5: Enforce Commit Signing (Optional but Recommended)

1. ✅ Check **Require commits to be signed**

### Step 6: Restrict Who Can Push

1. ✅ Check **Restrict who can push to matching branches**
2. Select team(s) or users who can push directly (e.g., maintainers only)

### Step 7: Save the Rule

Click **Create** to apply the branch protection rule.

## Repeat for `master` Branch (if used)

Follow the same steps but use `master` as the branch name pattern.

## Verify the Configuration

After setup, you'll see a summary under "Branch protection rules":

```
✓ Protect matching branches
  ✓ Require status checks to pass
  ✓ Require pull request reviews
  ✓ Require code owner reviews
  ✓ Require commits to be signed
  ✓ Restrict who can push
```

### Example: Pull Request Checklist

When a developer creates a pull request, GitHub will display:

```
Some checks haven't completed yet
✓ Security CI / Maintenance Lifecycle Logic
✓ Security CI / Rust API Checks
✓ Security CI / Next.js Checks
✓ Mobile Expo Checks
✓ CodeQL / Analyze (javascript-typescript)
✓ CodeQL / Analyze (rust)
✓ Secret Scan / Gitleaks
✓ At least 1 approved review
✓ All conversations resolved
✓ Commits are signed
```

## Troubleshooting

### "Check doesn't exist yet"

If a workflow hasn't run on the branch yet, GitHub won't show it as an option. Work-around:
1. Push a dummy commit to a feature branch
2. Open a PR and wait for CI to run
3. Return to branch protection settings and select the check

### Status Check Still Pending

- **Rust tests hanging**: Check database connectivity in CI
- **Next.js build timeout**: Review dependency installation
- **Expo checks missing**: Ensure `.github/workflows/mobile-expo.yml` exists

### Manually Activate Dormant Checks

If a workflow is defined but hasn't run, open a PR to trigger it.

## Maintenance

**Review this configuration quarterly:**
- Are new workflows added? Add them to required checks
- Are any checks consistently failing? Investigate and fix
- Do permissions need updating? Update the "Restrict who can push" rule

## Security Checklist

Before going live, verify:

- [ ] All required workflows pass on `main`
- [ ] No bypasses or exceptions exist
- [ ] Code owners file (`.github/CODEOWNERS`) is defined
- [ ] Team members understand the review process
- [ ] Secrets management is in place (no leaks in history)
