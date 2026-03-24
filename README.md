# viralvine

ViralVine now targets a modern, security-focused stack only. The legacy PHP application has been removed from the repository.

## Stack

- Backend: Rust with Axum
- Database: PostgreSQL with sqlx migrations
- Web: Next.js
- Mobile: Expo when mobile delivery is required
- Auth: Argon2id password hashing, short-lived access tokens, refresh-token support
- Infra: HTTPS only, reverse proxy, secrets management, structured logs, rate limiting, backups, CI security checks

## Repository Layout

```text
viralvine/
└── secure-stack/
    ├── api-rust/      # Axum API + sqlx + JWT + Argon2
    ├── web-next/      # Next.js web frontend
    ├── mobile-expo/   # Optional Expo mobile client
    └── infra/         # Docker Compose for local infrastructure
```

## Quick Start

1. Copy environment templates.

```powershell
Copy-Item secure-stack/api-rust/.env.example secure-stack/api-rust/.env
Copy-Item secure-stack/web-next/.env.local.example secure-stack/web-next/.env.local
```

2. Start PostgreSQL and Redis.

```powershell
docker compose -f secure-stack/infra/docker-compose.yml up -d
```

3. Apply the PostgreSQL schema.

```powershell
Get-ChildItem secure-stack/api-rust/migrations/*.sql | Sort-Object Name | ForEach-Object { psql -h localhost -U postgres -d viralvine -f $_.FullName }
```

4. Run the API.

```powershell
Set-Location secure-stack/api-rust
cargo run
```

5. Run the web app.

```powershell
Set-Location ../web-next
npm install
npm run dev
```

6. Run mobile only if needed.

```powershell
Set-Location ../mobile-expo
npm install
npm run start
```

## Security Direction

- Keep secrets out of source control and inject them through environment management.
- Terminate TLS at a reverse proxy and expose only HTTPS in production.
- Add request rate limiting before publishing the API.
- Rotate refresh tokens and audit auth events.
- Run CI checks for Rust, Next.js, dependency auditing, and container scanning.

See `SECURITY.md` for branch protection requirements and vulnerability handling guidance.

## Current Primary Paths

- API: secure-stack/api-rust
- Web: secure-stack/web-next
- Mobile: secure-stack/mobile-expo
- Infra: secure-stack/infra
