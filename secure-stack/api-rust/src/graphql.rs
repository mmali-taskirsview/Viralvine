// ViralVine GraphQL API Schema and Resolvers
// async-graphql for Rust/Axum
// Add to Cargo.toml: async-graphql = "0.12", async-graphql-axum = "0.12"

use async_graphql::{Object, Schema, Context, Result as GraphQLResult, ID, SimpleObject, InputObject};
use sqlx::PgPool;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

// ============================================================================
// Data Models
// ============================================================================

#[derive(SimpleObject, Clone)]
#[graphql(name = "User")]
pub struct UserGraphQL {
    pub id: ID,
    pub email: String,
    pub created_at: DateTime<Utc>,
    pub report_count: i32,
}

#[derive(SimpleObject, Clone)]
#[graphql(name = "Report")]
pub struct ReportGraphQL {
    pub id: ID,
    pub title: String,
    pub description: String,
    pub category: String,
    pub status: String,
    pub location: String,
    pub latitude: f64,
    pub longitude: f64,
    pub created_at: DateTime<Utc>,
    pub upvote_count: i32,
    pub comment_count: i32,
    pub author: UserGraphQL,
}

#[derive(SimpleObject, Clone)]
#[graphql(name = "ReportComment")]
pub struct CommentGraphQL {
    pub id: ID,
    pub text: String,
    pub author: UserGraphQL,
    pub created_at: DateTime<Utc>,
    pub upvote_count: i32,
}

#[derive(SimpleObject)]
#[graphql(name = "ReportStats")]
pub struct ReportStatsGraphQL {
    pub total_reports: i32,
    pub reports_by_category: Vec<CategoryStat>,
    pub reports_by_status: Vec<StatusStat>,
    pub avg_resolution_time_hours: i32,
    pub most_active_location: String,
}

#[derive(SimpleObject)]
#[graphql(name = "CategoryStat")]
pub struct CategoryStat {
    pub category: String,
    pub count: i32,
    pub percentage: f64,
}

#[derive(SimpleObject)]
#[graphql(name = "StatusStat")]
pub struct StatusStat {
    pub status: String,
    pub count: i32,
    pub percentage: f64,
}

#[derive(SimpleObject)]
#[graphql(name = "RecommendedReport")]
pub struct RecommendedReportGraphQL {
    pub report: ReportGraphQL,
    pub relevance_score: f64,
    pub reason: String,
}

#[derive(SimpleObject)]
#[graphql(name = "UserActivitySummary")]
pub struct UserActivitySummaryGraphQL {
    pub user_id: ID,
    pub total_reports_submitted: i32,
    pub total_upvotes_received: i32,
    pub total_comments_made: i32,
    pub avg_report_upvotes: f64,
    pub last_activity: DateTime<Utc>,
    pub activity_streak_days: i32,
}

// ============================================================================
// Input Types
// ============================================================================

#[derive(InputObject)]
pub struct CreateReportInput {
    pub title: String,
    pub description: String,
    pub category: String,
    pub location: String,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(InputObject)]
pub struct UpdateReportInput {
    pub id: ID,
    pub status: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
}

#[derive(InputObject)]
pub struct PaginationInput {
    #[graphql(default = 1)]
    pub page: i32,
    #[graphql(default = 20)]
    pub limit: i32,
}

// ============================================================================
// Query Resolvers
// ============================================================================

pub struct QueryRoot;

#[Object]
impl QueryRoot {
    /// Get a single report by ID
    async fn report(&self, ctx: &Context<'_>, id: ID) -> GraphQLResult<Option<ReportGraphQL>> {
        let pool = ctx.data::<PgPool>()?;
        let report_id: i32 = id.parse()?;

        let report = sqlx::query_as::<_, (i32, String, String, String, String, String, f64, f64, DateTime<Utc>, i32, i32)>(
            r#"
            SELECT r.id, r.title, r.description, r.category, r.status, r.location, 
                   r.latitude, r.longitude, r.created_at, 
                   COALESCE(COUNT(DISTINCT u.id), 0) as upvotes,
                   COALESCE(COUNT(DISTINCT c.id), 0) as comments
            FROM reports r
            LEFT JOIN upvotes u ON r.id = u.report_id
            LEFT JOIN comments c ON r.id = c.report_id
            WHERE r.id = $1
            GROUP BY r.id
            "#
        )
        .bind(report_id)
        .fetch_optional(pool)
        .await?;

        Ok(report.map(|r| ReportGraphQL {
            id: ID::from(r.0),
            title: r.1,
            description: r.2,
            category: r.3,
            status: r.4,
            location: r.5,
            latitude: r.6,
            longitude: r.7,
            created_at: r.8,
            upvote_count: r.9,
            comment_count: r.10,
            author: UserGraphQL {
                id: ID::from(""),
                email: "".to_string(),
                created_at: Utc::now(),
                report_count: 0,
            },
        }))
    }

    /// List reports with pagination and filtering
    async fn reports(
        &self,
        ctx: &Context<'_>,
        pagination: Option<PaginationInput>,
        category: Option<String>,
        status: Option<String>,
    ) -> GraphQLResult<Vec<ReportGraphQL>> {
        let pool = ctx.data::<PgPool>()?;
        let pagination = pagination.unwrap_or(PaginationInput { page: 1, limit: 20 });
        let offset = (pagination.page - 1) * pagination.limit;

        let mut query = String::from(
            "SELECT id, title, description, category, status, location, latitude, longitude, created_at FROM reports"
        );
        let mut conditions = vec![];

        if let Some(cat) = category {
            conditions.push(format!("category = '{}'", cat));
        }
        if let Some(st) = status {
            conditions.push(format!("status = '{}'", st));
        }

        if !conditions.is_empty() {
            query.push_str(" WHERE ");
            query.push_str(&conditions.join(" AND "));
        }

        query.push_str(&format!(" ORDER BY created_at DESC LIMIT {} OFFSET {}", pagination.limit, offset));

        let reports = sqlx::query_as::<_, (i32, String, String, String, String, String, f64, f64, DateTime<Utc>)>(&query)
            .fetch_all(pool)
            .await?;

        Ok(reports.into_iter().map(|r| ReportGraphQL {
            id: ID::from(r.0),
            title: r.1,
            description: r.2,
            category: r.3,
            status: r.4,
            location: r.5,
            latitude: r.6,
            longitude: r.7,
            created_at: r.8,
            upvote_count: 0,
            comment_count: 0,
            author: UserGraphQL {
                id: ID::from(""),
                email: "".to_string(),
                created_at: Utc::now(),
                report_count: 0,
            },
        }).collect())
    }

    /// Get detailed report statistics
    async fn report_stats(&self, ctx: &Context<'_>) -> GraphQLResult<ReportStatsGraphQL> {
        let pool = ctx.data::<PgPool>()?;

        let total_reports: i32 = sqlx::query_scalar("SELECT COUNT(*) FROM reports")
            .fetch_one(pool)
            .await?;

        let category_stats: Vec<(String, i32)> = sqlx::query_as(
            "SELECT category, COUNT(*) as count FROM reports GROUP BY category ORDER BY count DESC"
        )
        .fetch_all(pool)
        .await?;

        let category_stats = category_stats.into_iter().map(|(cat, count)| CategoryStat {
            category: cat,
            count,
            percentage: (count as f64 / total_reports as f64) * 100.0,
        }).collect();

        let status_stats: Vec<(String, i32)> = sqlx::query_as(
            "SELECT status, COUNT(*) as count FROM reports GROUP BY status ORDER BY count DESC"
        )
        .fetch_all(pool)
        .await?;

        let status_stats = status_stats.into_iter().map(|(stat, count)| StatusStat {
            status: stat,
            count,
            percentage: (count as f64 / total_reports as f64) * 100.0,
        }).collect();

        let avg_resolution_hours: i32 = sqlx::query_scalar(
            "SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600), 0)::INT FROM reports WHERE resolved_at IS NOT NULL"
        )
        .fetch_one(pool)
        .await?;

        let most_active_location: String = sqlx::query_scalar(
            "SELECT location FROM reports GROUP BY location ORDER BY COUNT(*) DESC LIMIT 1"
        )
        .fetch_optional(pool)
        .await?
        .unwrap_or_else(|| "Unknown".to_string());

        Ok(ReportStatsGraphQL {
            total_reports,
            reports_by_category: category_stats,
            reports_by_status: status_stats,
            avg_resolution_time_hours: avg_resolution_hours,
            most_active_location,
        })
    }

    /// Get personalized report recommendations
    async fn recommended_reports(
        &self,
        ctx: &Context<'_>,
        user_id: ID,
        limit: Option<i32>,
    ) -> GraphQLResult<Vec<RecommendedReportGraphQL>> {
        let pool = ctx.data::<PgPool>()?;
        let user_id_int: i32 = user_id.parse()?;
        let limit = limit.unwrap_or(10);

        // Simple recommendation: Find reports similar to ones user has interacted with
        let recommended: Vec<(i32, String, String, String, f64)> = sqlx::query_as(
            r#"
            SELECT DISTINCT r.id, r.title, r.category, r.location, 
                   CASE 
                       WHEN r.category = u.preferred_category THEN 0.8
                       WHEN SQRT(POW(r.latitude - u.last_latitude, 2) + POW(r.longitude - u.last_longitude, 2)) < 0.1 THEN 0.7
                       ELSE 0.5
                   END as relevance_score
            FROM reports r
            JOIN users u ON u.id = $1
            WHERE r.id NOT IN (SELECT report_id FROM user_upvotes WHERE user_id = $1)
            ORDER BY relevance_score DESC, r.created_at DESC
            LIMIT $2
            "#
        )
        .bind(user_id_int)
        .bind(limit)
        .fetch_all(pool)
        .await?;

        let results = recommended.into_iter().map(|r| RecommendedReportGraphQL {
            report: ReportGraphQL {
                id: ID::from(r.0),
                title: r.1,
                description: String::new(),
                category: r.2,
                status: String::new(),
                location: r.3,
                latitude: 0.0,
                longitude: 0.0,
                created_at: Utc::now(),
                upvote_count: 0,
                comment_count: 0,
                author: UserGraphQL {
                    id: ID::from(""),
                    email: "".to_string(),
                    created_at: Utc::now(),
                    report_count: 0,
                },
            },
            relevance_score: r.4,
            reason: format!("Based on your interest in {}", r.2),
        }).collect();

        Ok(results)
    }

    /// Get user activity summary and analytics
    async fn user_activity(
        &self,
        ctx: &Context<'_>,
        user_id: ID,
    ) -> GraphQLResult<Option<UserActivitySummaryGraphQL>> {
        let pool = ctx.data::<PgPool>()?;
        let user_id_int: i32 = user_id.parse()?;

        let activity: Option<(i32, i32, i32, f64, DateTime<Utc>, i32)> = sqlx::query_as(
            r#"
            SELECT 
                u.id,
                COALESCE(COUNT(DISTINCT r.id), 0) as reports,
                COALESCE(SUM(r.upvote_count), 0) as total_upvotes,
                COALESCE(COUNT(DISTINCT c.id), 0) as comments,
                COALESCE(AVG(r.upvote_count), 0.0) as avg_upvotes,
                COALESCE(MAX(CASE 
                    WHEN r.created_at IS NOT NULL THEN r.created_at
                    WHEN c.created_at IS NOT NULL THEN c.created_at
                    ELSE u.created_at
                END), u.created_at) as last_activity,
                0 as streak_days
            FROM users u
            LEFT JOIN reports r ON u.id = r.user_id
            LEFT JOIN comments c ON u.id = c.user_id
            WHERE u.id = $1
            GROUP BY u.id
            "#
        )
        .fetch_optional(pool)
        .await?;

        Ok(activity.map(|a| UserActivitySummaryGraphQL {
            user_id: ID::from(a.0),
            total_reports_submitted: a.1,
            total_upvotes_received: a.2,
            total_comments_made: a.3 as i32,
            avg_report_upvotes: a.4,
            last_activity: a.5,
            activity_streak_days: a.6,
        }))
    }
}

// ============================================================================
// Mutation Resolvers
// ============================================================================

pub struct MutationRoot;

#[Object]
impl MutationRoot {
    /// Create a new report
    async fn create_report(
        &self,
        ctx: &Context<'_>,
        input: CreateReportInput,
        user_id: ID,
    ) -> GraphQLResult<ReportGraphQL> {
        let pool = ctx.data::<PgPool>()?;
        let user_id_int: i32 = user_id.parse()?;

        let report_id: i32 = sqlx::query_scalar(
            r#"
            INSERT INTO reports (user_id, title, description, category, location, latitude, longitude, status, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', NOW())
            RETURNING id
            "#
        )
        .bind(user_id_int)
        .bind(&input.title)
        .bind(&input.description)
        .bind(&input.category)
        .bind(&input.location)
        .bind(input.latitude)
        .bind(input.longitude)
        .fetch_one(pool)
        .await?;

        Ok(ReportGraphQL {
            id: ID::from(report_id),
            title: input.title,
            description: input.description,
            category: input.category,
            status: "pending".to_string(),
            location: input.location,
            latitude: input.latitude,
            longitude: input.longitude,
            created_at: Utc::now(),
            upvote_count: 0,
            comment_count: 0,
            author: UserGraphQL {
                id: user_id,
                email: "".to_string(),
                created_at: Utc::now(),
                report_count: 0,
            },
        })
    }

    /// Update a report
    async fn update_report(
        &self,
        ctx: &Context<'_>,
        input: UpdateReportInput,
    ) -> GraphQLResult<Option<ReportGraphQL>> {
        let pool = ctx.data::<PgPool>()?;
        let report_id: i32 = input.id.parse()?;

        // Update query
        if let Some(status) = input.status {
            sqlx::query("UPDATE reports SET status = $1 WHERE id = $2")
                .bind(&status)
                .bind(report_id)
                .execute(pool)
                .await?;
        }

        // Re-fetch updated report
        let report = sqlx::query_as::<_, (i32, String, String, String, String, String, f64, f64, DateTime<Utc>)>(
            "SELECT id, title, description, category, status, location, latitude, longitude, created_at FROM reports WHERE id = $1"
        )
        .bind(report_id)
        .fetch_optional(pool)
        .await?;

        Ok(report.map(|r| ReportGraphQL {
            id: ID::from(r.0),
            title: r.1,
            description: r.2,
            category: r.3,
            status: r.4,
            location: r.5,
            latitude: r.6,
            longitude: r.7,
            created_at: r.8,
            upvote_count: 0,
            comment_count: 0,
            author: UserGraphQL {
                id: ID::from(""),
                email: "".to_string(),
                created_at: Utc::now(),
                report_count: 0,
            },
        }))
    }

    /// Upvote a report
    async fn upvote_report(
        &self,
        ctx: &Context<'_>,
        report_id: ID,
        user_id: ID,
    ) -> GraphQLResult<bool> {
        let pool = ctx.data::<PgPool>()?;
        let report_id_int: i32 = report_id.parse()?;
        let user_id_int: i32 = user_id.parse()?;

        sqlx::query(
            "INSERT INTO upvotes (report_id, user_id, created_at) VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING"
        )
        .bind(report_id_int)
        .bind(user_id_int)
        .execute(pool)
        .await?;

        Ok(true)
    }

    /// Add a comment to a report
    async fn add_comment(
        &self,
        ctx: &Context<'_>,
        report_id: ID,
        user_id: ID,
        text: String,
    ) -> GraphQLResult<CommentGraphQL> {
        let pool = ctx.data::<PgPool>()?;
        let report_id_int: i32 = report_id.parse()?;
        let user_id_int: i32 = user_id.parse()?;

        let comment_id: i32 = sqlx::query_scalar(
            "INSERT INTO comments (report_id, user_id, text, created_at) VALUES ($1, $2, $3, NOW()) RETURNING id"
        )
        .bind(report_id_int)
        .bind(user_id_int)
        .bind(&text)
        .fetch_one(pool)
        .await?;

        Ok(CommentGraphQL {
            id: ID::from(comment_id),
            text,
            author: UserGraphQL {
                id: user_id,
                email: "".to_string(),
                created_at: Utc::now(),
                report_count: 0,
            },
            created_at: Utc::now(),
            upvote_count: 0,
        })
    }
}

// ============================================================================
// Schema Setup
// ============================================================================

pub async fn create_schema() -> Schema<QueryRoot, MutationRoot, async_graphql::EmptySubscription> {
    Schema::build(QueryRoot, MutationRoot, async_graphql::EmptySubscription).finish()
}

// ============================================================================
// Axum Integration
// ============================================================================

use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::post,
    Json, Router,
};

#[derive(Clone)]
pub struct AppState {
    pub schema: Schema<QueryRoot, MutationRoot, async_graphql::EmptySubscription>,
    pub pool: PgPool,
}

pub async fn graphql_handler(
    State(state): State<AppState>,
    Json(request): Json<async_graphql::Request>,
) -> Json<async_graphql::Response> {
    let response = state.schema
        .execute(request)
        .await;
    
    Json(response)
}

pub async fn graphql_playground() -> &'static str {
    // Serve GraphQL Playground UI
    r#"
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset=utf-8/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <link rel="stylesheet" href="//cdn.jsdelivr.net/npm/graphql-playground-react/build/static/css/index.css" />
        <link rel="shortcut icon" href="//cdn.jsdelivr.net/npm/graphql-playground-react/build/favicon.png" />
    </head>
    <body>
        <div id="root"></div>
        <script src="//cdn.jsdelivr.net/npm/graphql-playground-react/build/static/js/middleware.js"></script>
    </body>
    </html>
    "#
}

pub fn graphql_routes() -> Router<AppState> {
    Router::new()
        .route("/graphql", post(graphql_handler))
        .route("/graphql/playground", axum::routing::get(graphql_playground))
}
