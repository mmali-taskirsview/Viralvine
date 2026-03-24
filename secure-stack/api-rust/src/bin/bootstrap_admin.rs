use std::env;

use argon2::{password_hash::SaltString, Argon2, PasswordHasher};
use rand::rngs::OsRng;
use sqlx::postgres::PgPoolOptions;

fn print_usage() {
    eprintln!(
        "Usage: cargo run --bin bootstrap_admin -- --username <name> --email <email> --password <password>"
    );
}

fn parse_args() -> anyhow::Result<(String, String, String)> {
    let mut username: Option<String> = None;
    let mut email: Option<String> = None;
    let mut password: Option<String> = None;

    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--username" => username = args.next(),
            "--email" => email = args.next(),
            "--password" => password = args.next(),
            "--help" | "-h" => {
                print_usage();
                std::process::exit(0);
            }
            _ => {
                return Err(anyhow::anyhow!(format!("Unknown argument: {arg}")));
            }
        }
    }

    let username = username.ok_or_else(|| anyhow::anyhow!("Missing --username"))?;
    let email = email.ok_or_else(|| anyhow::anyhow!("Missing --email"))?;
    let password = password.ok_or_else(|| anyhow::anyhow!("Missing --password"))?;

    if username.len() < 3 || username.len() > 50 {
        return Err(anyhow::anyhow!("Username must be 3-50 characters"));
    }
    if !username
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(anyhow::anyhow!(
            "Username can include only letters, digits, underscore, and hyphen"
        ));
    }
    if email.len() > 120 || !email.contains('@') {
        return Err(anyhow::anyhow!("Email looks invalid"));
    }
    if password.len() < 12 || password.len() > 128 {
        return Err(anyhow::anyhow!("Password must be 12-128 characters"));
    }

    Ok((username, email, password))
}

fn hash_password(password: &str) -> anyhow::Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt)?;
    Ok(hash.to_string())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    let (username, email, password) = match parse_args() {
        Ok(values) => values,
        Err(err) => {
            print_usage();
            return Err(err);
        }
    };

    let database_url = env::var("DATABASE_URL")
        .map_err(|_| anyhow::anyhow!("DATABASE_URL must be set in environment or .env"))?;

    let password_hash = hash_password(&password)?;

    let pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&database_url)
        .await?;

    let mut tx = pool.begin().await?;

    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, 'admin', TRUE)
         ON CONFLICT (username)
         DO UPDATE SET
             email = EXCLUDED.email,
             password_hash = EXCLUDED.password_hash,
             role = 'admin',
             is_active = TRUE
         RETURNING id"
    )
    .bind(&username)
    .bind(&email)
    .bind(&password_hash)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_user_id, event_type, object_type, object_id, payload)
         VALUES ($1, 'admin.bootstrap', 'user', $2, jsonb_build_object('username', $3, 'email', $4))"
    )
    .bind(user_id)
    .bind(user_id.to_string())
    .bind(&username)
    .bind(&email)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    println!("Admin bootstrap completed for username: {username}");
    Ok(())
}
