# Secure Stack

This is the only supported ViralVine application stack.

## Architecture

- Backend: Rust with Axum
- Database: PostgreSQL with sqlx migrations
- Web: Next.js
- Mobile: Expo when mobile delivery is required
- Auth: Argon2id password hashing, short-lived access tokens, refresh-token support
- Infra: HTTPS only, reverse proxy, secrets manager, structured logs, rate limiting, backups, CI security checks

## Components

- `api-rust`: Axum API, sqlx, JWT handling, Argon2 password hashing
- `web-next`: Next.js frontend
- `mobile-expo`: optional Expo mobile app
- `infra`: local Docker Compose services

## Quick Start

1. Copy env files.
   - `api-rust/.env.example` -> `api-rust/.env`
   - `web-next/.env.local.example` -> `web-next/.env.local`
2. Start infrastructure.
   - `docker compose -f infra/docker-compose.yml up -d`
3. Run the PostgreSQL migration.
   - `for f in api-rust/migrations/*.sql; do psql -h localhost -U postgres -d viralvine -f "$f"; done`
4. Start the API.
   - `cd api-rust && cargo run`
5. Start the web app.
   - `cd web-next && npm install && npm run dev`
6. Start mobile only if needed.
   - `cd mobile-expo && npm install && npm run start`

## API Security Environment

Set these in `api-rust/.env` for predictable auth and throttling behavior:

- `APP_ENV` (`development` or `production`)
- `JWT_SECRET` (strong random secret, required for production)
- `ACCESS_TOKEN_TTL_MINUTES`
- `REFRESH_TOKEN_TTL_DAYS`
- `ALLOWED_ORIGINS` (comma-separated trusted origins)
- `LOGIN_RATE_LIMIT_WINDOW_MINUTES`
- `LOGIN_RATE_LIMIT_MAX_ATTEMPTS`
- `MAX_BODY_BYTES` (maximum request body size accepted by the API)
- `FACEBOOK_GRAPH_API_BASE` (Graph API base URL)
- `FACEBOOK_ACCESS_TOKEN` (required for automated Facebook ingestion)
- `FACEBOOK_INGEST_LIMIT_PER_SOURCE` (max posts fetched per source per run)
- `AUTO_PUBLISH_TRUST_THRESHOLD` (minimum source trust score for low-risk auto-publish)

## Automated Facebook Ingestion

The API now supports source-managed ingestion and bulletin publishing workflows:

- `GET /admin/sources/facebook` (admin only)
- `POST /admin/sources/facebook` (admin only)
- `POST /admin/ingest/facebook/run` (admin only, supports `dry_run` and `limit_per_source`)
- `GET /admin/bulletins/pending` (admin or moderator, moderation queue)
- `POST /admin/bulletins/:id/moderate` (admin or moderator, action=`publish` or `reject`)
- `GET /admin/bulletins/stats` (admin or moderator, queue and recent moderation counters)
- `GET /bulletins` (public, published items only)

Web moderation UI:

- `web-next/app/admin/page.tsx` provides a token-based moderation dashboard using these endpoints.
- `web-next/app/admin/login/page.tsx` provides admin or moderator login and stores session tokens for dashboard use.

Use the CLI collector command to run ingestion manually or from cron:

```bash
cd api-rust
cargo run --bin ingest_facebook -- --dry-run
```

You can also run ingestion through GitHub Actions:

- `.github/workflows/facebook-ingest.yml` runs hourly by schedule.
- It supports manual dispatch with `dry_run` and `limit_per_source` inputs.
- It uploads `facebook-ingestion-log` and writes a run summary for quick triage.

Production guidance:

- Register only approved Facebook pages as sources.
- Keep complaints and high-risk content in moderation (`pending`) unless policy allows auto-publish.
- Use source links and summaries to reduce content-rights and safety risk.

## Admin Bootstrap

Use the dedicated Rust bootstrap command to create or rotate the primary admin account:

```bash
cd api-rust
cargo run --bin bootstrap_admin -- --username admin --email admin@example.com --password "REPLACE_WITH_STRONG_SECRET"
```

This command:

- Creates an admin user if it does not exist
- Promotes the existing username to admin if present
- Rotates password hash for that username
- Writes an `admin.bootstrap` event to `audit_logs`

## Refresh Token Cleanup

Use the maintenance command to remove expired refresh tokens and old revoked tokens:

```bash
cd api-rust
cargo run --bin cleanup_refresh_tokens -- --retention-days 30
```

Use `--dry-run` to inspect impact without deleting data:

```bash
cargo run --bin cleanup_refresh_tokens -- --retention-days 30 --dry-run
```

Use `--max-delete` to enforce a hard safety cap before execution:

```bash
cargo run --bin cleanup_refresh_tokens -- --retention-days 30 --max-delete 5000
```

Use `--json-out` to persist machine-readable run stats:

```bash
cargo run --bin cleanup_refresh_tokens -- --retention-days 30 --dry-run --json-out cleanup-dry-run.json
```

Cleanup operations emit audit events in `audit_logs`:

- `maintenance.refresh_token_cleanup_dry_run`
- `maintenance.refresh_token_cleanup_blocked`
- `maintenance.refresh_token_cleanup_execute`

## Security Baseline

- Argon2 password hashing
- Short-lived access tokens with refresh-token rotation support
- Login failure auditing and throttling window for brute-force resistance
- Request body size limiting and request ID propagation (`x-request-id`)
- Role model for `admin`, `moderator`, and `reporter`
- Audit log table
- Input validation
- sqlx parameterized queries

## Production Expectations

- Replace development secrets before deployment.
- Restrict CORS to trusted origins.
- Put the API behind TLS and a reverse proxy.
- Add rate limiting and monitoring before public exposure.
- Do not seed default admin credentials; create privileged users through controlled operational steps.

Reverse proxy production templates are available at:

- `infra/nginx/viralvine.conf.example`
- `infra/caddy/Caddyfile.example`

## CI Security Checks

The workflow at `.github/workflows/security-ci.yml` runs:

- Rust format, clippy, and build checks
- Rust integration tests against a PostgreSQL service
   - Auth login/refresh/logout and throttling behavior
   - Rate-limit window boundary behavior (recent vs stale failures)
   - Concurrent refresh replay resistance
   - Malformed JWT and expired/revoked refresh token rejection
   - Report authorization and max-body-size enforcement
   - Request ID propagation and CORS allowlist behavior
   - Refresh token lifecycle cleanup behavior
   - Bulletin moderation RBAC and pending queue behavior for admin/moderator workflows
- Rust dependency scanning with `cargo audit`
- Next.js build
- Node dependency scanning with `npm audit --audit-level=high`
- Maintenance alert lifecycle simulation checks (including issue-object selection semantics)

Additional governance files:

- `.github/workflows/codeql.yml` for scheduled Rust and JavaScript/TypeScript static analysis
- `.github/workflows/secret-scan.yml` for repository secret scanning with Gitleaks
- `.github/dependabot.yml` for weekly dependency update pull requests (Cargo, npm, and GitHub Actions)

Maintenance workflows:

- `.github/workflows/maintenance-dry-run.yml` for scheduled cleanup impact previews, threshold breach detection, and optional issue creation
- `.github/workflows/maintenance-cleanup.yml` for manual guarded cleanup (`confirm=CONFIRM`, `max_delete` safety cap)

`maintenance-dry-run.yml` evaluates cleanup candidates against an alert threshold (default `10000`). If breached, it can open a `maintenance,security-alert` issue and fails the workflow run for visibility.

Alert issue noise is controlled with a 24-hour cooldown: repeated breaches strictly within the window comment on the latest open alert instead of creating duplicate issues; alerts at or beyond 24 hours are treated as outside cooldown.

When candidates stay below threshold, the dry-run workflow records recovery signals in open alert issues and auto-closes them after 2 consecutive healthy runs since the latest breach marker, so any new breach resets the recovery streak.

If Rust integration tests fail in CI, `security-ci.yml` uploads `rust-test-log` as an artifact for debugging.

If maintenance lifecycle simulations fail in CI, `security-ci.yml` uploads `maintenance-simulation-logs` for triage.

`security-ci.yml` also writes a maintenance simulation summary to the workflow run summary, including result status and recent log tails.

