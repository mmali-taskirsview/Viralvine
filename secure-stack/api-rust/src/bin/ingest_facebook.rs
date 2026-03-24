use std::env;

use sqlx::postgres::PgPoolOptions;
use viralvine_api::{config::AppConfig, ingestion::run_facebook_ingestion, state::AppState};

fn usage() {
    eprintln!(
        "Usage: cargo run --bin ingest_facebook -- [--dry-run] [--limit-per-source <n>]"
    );
}

fn parse_args() -> anyhow::Result<(bool, Option<i64>)> {
    let mut dry_run = false;
    let mut limit_per_source: Option<i64> = None;

    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--dry-run" => dry_run = true,
            "--limit-per-source" => {
                let raw = args
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("Missing value for --limit-per-source"))?;
                let parsed = raw
                    .parse::<i64>()
                    .map_err(|_| anyhow::anyhow!("--limit-per-source must be an integer"))?;
                if parsed <= 0 {
                    return Err(anyhow::anyhow!(
                        "--limit-per-source must be greater than zero"
                    ));
                }
                limit_per_source = Some(parsed);
            }
            "--help" | "-h" => {
                usage();
                std::process::exit(0);
            }
            _ => return Err(anyhow::anyhow!(format!("Unknown argument: {arg}"))),
        }
    }

    Ok((dry_run, limit_per_source))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    let (dry_run, limit_per_source) = match parse_args() {
        Ok(v) => v,
        Err(err) => {
            usage();
            return Err(err);
        }
    };

    let cfg = AppConfig::from_env();

    let pool = PgPoolOptions::new()
        .max_connections(4)
        .connect(&cfg.database_url)
        .await?;

    let state = AppState {
        pool,
        config: cfg,
    };

    let summary = run_facebook_ingestion(&state, limit_per_source, dry_run).await?;

    println!(
        "Facebook ingestion completed (dry_run={}): sources={}, fetched_posts={}, inserted_bulletins={}, skipped_duplicates={}, errors={}",
        dry_run,
        summary.scanned_sources,
        summary.fetched_posts,
        summary.inserted_bulletins,
        summary.skipped_duplicates,
        summary.errors.len()
    );

    for err in summary.errors {
        eprintln!("ingestion warning: {err}");
    }

    Ok(())
}