use anyhow::Context;
use chrono::{DateTime, Utc};
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;

use crate::state::AppState;

#[derive(Debug, Clone)]
struct FacebookSource {
    id: i64,
    page_id: String,
    page_name: String,
    division: String,
    district: String,
    upazila: Option<String>,
    default_category: Option<String>,
    trust_score: i32,
    auto_publish_low_risk: bool,
}

#[derive(Debug, Deserialize)]
struct GraphApiPost {
    id: String,
    message: Option<String>,
    created_time: Option<DateTime<Utc>>,
    permalink_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GraphApiPostList {
    data: Vec<GraphApiPost>,
}

#[derive(Debug)]
pub struct IngestionSummary {
    pub scanned_sources: i64,
    pub fetched_posts: i64,
    pub inserted_bulletins: i64,
    pub skipped_duplicates: i64,
    pub errors: Vec<String>,
}

pub async fn run_facebook_ingestion(
    state: &AppState,
    limit_override: Option<i64>,
    dry_run: bool,
) -> anyhow::Result<IngestionSummary> {
    let per_source_limit = limit_override
        .unwrap_or(state.config.facebook_ingest_limit_per_source)
        .clamp(1, 100);

    let sources = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            i32,
            bool,
        ),
    >(
        "SELECT id, page_id, page_name, division, district, upazila, default_category::text, trust_score, auto_publish_low_risk
         FROM facebook_sources
         WHERE is_active = TRUE
         ORDER BY id ASC",
    )
    .fetch_all(&state.pool)
    .await?;

    let mapped_sources: Vec<FacebookSource> = sources
        .into_iter()
        .map(|r| FacebookSource {
            id: r.0,
            page_id: r.1,
            page_name: r.2,
            division: r.3,
            district: r.4,
            upazila: r.5,
            default_category: r.6,
            trust_score: r.7,
            auto_publish_low_risk: r.8,
        })
        .collect();

    if mapped_sources.is_empty() {
        return Ok(IngestionSummary {
            scanned_sources: 0,
            fetched_posts: 0,
            inserted_bulletins: 0,
            skipped_duplicates: 0,
            errors: Vec::new(),
        });
    }

    let token = state
        .config
        .facebook_access_token
        .clone()
        .context("FACEBOOK_ACCESS_TOKEN is required for automated ingestion")?;

    let client = Client::builder().build()?;
    let mut summary = IngestionSummary {
        scanned_sources: mapped_sources.len() as i64,
        fetched_posts: 0,
        inserted_bulletins: 0,
        skipped_duplicates: 0,
        errors: Vec::new(),
    };

    for source in mapped_sources {
        let url = format!(
            "{}/{}/posts",
            state.config.facebook_graph_api_base.trim_end_matches('/'),
            source.page_id
        );

        let request = client
            .get(url)
            .query(&[
                ("fields", "id,message,created_time,permalink_url"),
                ("limit", &per_source_limit.to_string()),
                ("access_token", &token),
            ]);

        let response = match request.send().await {
            Ok(resp) => resp,
            Err(err) => {
                summary
                    .errors
                    .push(format!("source {} request failed: {}", source.page_id, err));
                continue;
            }
        };

        if !response.status().is_success() {
            summary.errors.push(format!(
                "source {} request returned status {}",
                source.page_id,
                response.status()
            ));
            continue;
        }

        let payload: GraphApiPostList = match response.json().await {
            Ok(body) => body,
            Err(err) => {
                summary
                    .errors
                    .push(format!("source {} parse failed: {}", source.page_id, err));
                continue;
            }
        };

        summary.fetched_posts += payload.data.len() as i64;

        for post in payload.data {
            let message = post.message.unwrap_or_default();
            if message.trim().is_empty() {
                continue;
            }

            let title = extract_title(&message);
            let category = source
                .default_category
                .clone()
                .unwrap_or_else(|| detect_category(&message));
            let risk_score = compute_risk_score(&message);
            let is_sensitive = risk_score >= 60;
            let status = if source.auto_publish_low_risk
                && source.trust_score >= state.config.auto_publish_trust_threshold
                && risk_score < 40
            {
                "published"
            } else {
                "pending"
            };

            let submitted_at = post.created_time.unwrap_or_else(Utc::now);
            let published_at = if status == "published" {
                Some(Utc::now())
            } else {
                None
            };

            if dry_run {
                let exists = sqlx::query_scalar::<_, bool>(
                    "SELECT EXISTS(
                        SELECT 1 FROM bulletins
                        WHERE source_type = 'facebook' AND external_post_id = $1
                    )",
                )
                .bind(&post.id)
                .fetch_one(&state.pool)
                .await
                .unwrap_or(false);

                if exists {
                    summary.skipped_duplicates += 1;
                } else {
                    summary.inserted_bulletins += 1;
                }
                continue;
            }

            let insert_result = sqlx::query(
                "INSERT INTO bulletins (
                    source_type, source_ref, source_id, external_post_id,
                    division, district, upazila,
                    title, details, source_url,
                    category, status, risk_score, is_sensitive,
                    submitted_at, published_at
                )
                VALUES (
                    'facebook', $1, $2, $3,
                    $4, $5, $6,
                    $7, $8, $9,
                    $10::report_category, $11::bulletin_status, $12, $13,
                    $14, $15
                )
                ON CONFLICT (source_type, external_post_id) DO NOTHING",
            )
            .bind(&source.page_id)
            .bind(source.id)
            .bind(&post.id)
            .bind(&source.division)
            .bind(&source.district)
            .bind(&source.upazila)
            .bind(title)
            .bind(message)
            .bind(post.permalink_url)
            .bind(category)
            .bind(status)
            .bind(risk_score)
            .bind(is_sensitive)
            .bind(submitted_at)
            .bind(published_at)
            .execute(&state.pool)
            .await;

            match insert_result {
                Ok(done) => {
                    if done.rows_affected() > 0 {
                        summary.inserted_bulletins += 1;
                    } else {
                        summary.skipped_duplicates += 1;
                    }
                }
                Err(err) => summary.errors.push(format!(
                    "insert failed for source {} ({}) post {}: {}",
                    source.page_id, source.page_name, post.id, err
                )),
            }
        }
    }

    let _ = sqlx::query(
        "INSERT INTO audit_logs (actor_user_id, event_type, object_type, object_id, payload)
         VALUES (NULL, 'ingestion.facebook.run', 'ingestion', 'facebook', $1)",
    )
    .bind(json!({
        "dry_run": dry_run,
        "scanned_sources": summary.scanned_sources,
        "fetched_posts": summary.fetched_posts,
        "inserted_bulletins": summary.inserted_bulletins,
        "skipped_duplicates": summary.skipped_duplicates,
        "error_count": summary.errors.len(),
    }))
    .execute(&state.pool)
    .await;

    Ok(summary)
}

fn extract_title(message: &str) -> String {
    let first_line = message.lines().next().unwrap_or_default().trim();
    let raw = if first_line.is_empty() {
        "Facebook bulletin"
    } else {
        first_line
    };

    let mut chars = raw.chars();
    let collected: String = chars.by_ref().take(120).collect();
    if chars.next().is_some() {
        format!("{}...", collected)
    } else {
        collected
    }
}

fn detect_category(message: &str) -> String {
    let text = message.to_lowercase();
    let positive_keywords = [
        "উন্নয়ন",
        "উন্নয়ন",
        "সাফল্য",
        "সহায়তা",
        "সাহায্য",
        "achievement",
        "development",
        "community help",
    ];

    if positive_keywords.iter().any(|keyword| text.contains(keyword)) {
        "positive".to_string()
    } else {
        "problem".to_string()
    }
}

fn compute_risk_score(message: &str) -> i32 {
    let text = message.to_lowercase();
    let high_risk_keywords = [
        "হত্যা",
        "ধর্ষণ",
        "গুম",
        "মারধর",
        "murder",
        "rape",
        "kill",
        "threat",
    ];

    let medium_risk_keywords = [
        "দুর্নীতি",
        "চাঁদাবাজি",
        "অত্যাচার",
        "উৎপীড়ন",
        "corruption",
        "extortion",
        "harassment",
        "injustice",
    ];

    let mut score = 0;

    for keyword in high_risk_keywords {
        if text.contains(keyword) {
            score += 25;
        }
    }

    for keyword in medium_risk_keywords {
        if text.contains(keyword) {
            score += 10;
        }
    }

    score.clamp(0, 100)
}

#[cfg(test)]
mod tests {
    use super::{compute_risk_score, detect_category, extract_title};

    #[test]
    fn category_detection_marks_positive_content() {
        let category = detect_category("আজ গ্রামে উন্নয়ন কাজ শুরু হয়েছে");
        assert_eq!(category, "positive");
    }

    #[test]
    fn category_detection_defaults_to_problem() {
        let category = detect_category("আমাদের এলাকায় বড় সমস্যা হচ্ছে");
        assert_eq!(category, "problem");
    }

    #[test]
    fn risk_score_is_higher_for_violent_text() {
        let high = compute_risk_score("হত্যা ও মারধরের অভিযোগ");
        let low = compute_risk_score("স্কুলে বই বিতরণ");
        assert!(high > low);
    }

    #[test]
    fn title_extraction_trims_and_limits_length() {
        let title = extract_title("   প্রথম লাইন\nদ্বিতীয় লাইন");
        assert_eq!(title, "প্রথম লাইন");
    }
}