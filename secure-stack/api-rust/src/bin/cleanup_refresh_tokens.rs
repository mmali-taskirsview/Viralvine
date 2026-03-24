use std::{env, fs};

use sqlx::postgres::PgPoolOptions;
use viralvine_api::token_maintenance::{
    cleanup_refresh_tokens, count_cleanup_candidates, write_maintenance_audit,
};

fn usage() {
    eprintln!(
        "Usage: cargo run --bin cleanup_refresh_tokens -- [--retention-days <days>] [--max-delete <rows>] [--json-out <path>] [--dry-run]"
    );
}

fn parse_args() -> anyhow::Result<(i64, bool, Option<u64>, Option<String>)> {
    let mut retention_days = 30_i64;
    let mut dry_run = false;
    let mut max_delete: Option<u64> = None;
    let mut json_out: Option<String> = None;

    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--retention-days" => {
                let raw = args
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("Missing value for --retention-days"))?;
                retention_days = raw
                    .parse::<i64>()
                    .map_err(|_| anyhow::anyhow!("--retention-days must be an integer"))?;
            }
            "--max-delete" => {
                let raw = args
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("Missing value for --max-delete"))?;
                max_delete = Some(
                    raw.parse::<u64>()
                        .map_err(|_| anyhow::anyhow!("--max-delete must be an unsigned integer"))?,
                );
            }
            "--json-out" => {
                json_out = Some(
                    args.next()
                        .ok_or_else(|| anyhow::anyhow!("Missing value for --json-out"))?,
                );
            }
            "--dry-run" => dry_run = true,
            "--help" | "-h" => {
                usage();
                std::process::exit(0);
            }
            _ => {
                return Err(anyhow::anyhow!(format!("Unknown argument: {arg}")));
            }
        }
    }

    if retention_days <= 0 {
        return Err(anyhow::anyhow!("--retention-days must be greater than zero"));
    }

    Ok((retention_days, dry_run, max_delete, json_out))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    let (retention_days, dry_run, max_delete, json_out) = match parse_args() {
        Ok(v) => v,
        Err(err) => {
            usage();
            return Err(err);
        }
    };

    let database_url = env::var("DATABASE_URL")
        .map_err(|_| anyhow::anyhow!("DATABASE_URL must be set in environment or .env"))?;

    let pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&database_url)
        .await?;

    let candidates = count_cleanup_candidates(&pool, retention_days).await?;

    if dry_run {
        let payload = serde_json::json!({
            "mode": "dry-run",
            "retention_days": retention_days,
            "candidates": candidates,
            "deleted": 0,
            "max_delete": max_delete,
        });

        let _ = write_maintenance_audit(
            &pool,
            "maintenance.refresh_token_cleanup_dry_run",
            payload.clone(),
        )
        .await;

        println!(
            "Dry run: {candidates} refresh token rows would be removed (retention_days={retention_days})"
        );

        if let Some(path) = json_out {
            fs::write(path, serde_json::to_string_pretty(&payload)?)?;
        }

        return Ok(());
    }

    if let Some(limit) = max_delete {
        let candidate_rows = u64::try_from(candidates)
            .map_err(|_| anyhow::anyhow!("candidate row count cannot be negative"))?;
        if candidate_rows > limit {
            let payload = serde_json::json!({
                "mode": "execute",
                "retention_days": retention_days,
                "candidates": candidate_rows,
                "deleted": 0,
                "max_delete": limit,
                "blocked": true,
            });
            let _ = write_maintenance_audit(
                &pool,
                "maintenance.refresh_token_cleanup_blocked",
                payload,
            )
            .await;

            return Err(anyhow::anyhow!(format!(
                "cleanup guard blocked deletion: candidates={candidate_rows}, max_delete={limit}"
            )));
        }
    }

    let deleted = cleanup_refresh_tokens(&pool, retention_days).await?;
    println!("Cleanup completed. Removed {deleted} refresh token rows.");

    if let Some(path) = json_out {
        let payload = serde_json::json!({
            "mode": "execute",
            "retention_days": retention_days,
            "candidates": candidates,
            "deleted": deleted,
            "max_delete": max_delete,
            "blocked": false,
        });

        let _ = write_maintenance_audit(
            &pool,
            "maintenance.refresh_token_cleanup_execute",
            payload.clone(),
        )
        .await;

        fs::write(path, serde_json::to_string_pretty(&payload)?)?;
    } else {
        let payload = serde_json::json!({
            "mode": "execute",
            "retention_days": retention_days,
            "candidates": candidates,
            "deleted": deleted,
            "max_delete": max_delete,
            "blocked": false,
        });
        let _ = write_maintenance_audit(
            &pool,
            "maintenance.refresh_token_cleanup_execute",
            payload,
        )
        .await;
    }

    Ok(())
}
