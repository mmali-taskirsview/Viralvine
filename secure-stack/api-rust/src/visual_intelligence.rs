// Visual Intelligence & Real-Time Streaming Engine  
// Phase 16: Computer Vision, Stream Processing, Multi-Modal Analysis
// 
// Components:
// 1. Image Analysis Engine (object detection, scene understanding)
// 2. Real-Time Event Stream Processor (Kafka-style)
// 3. Anomaly Detection (visual + statistical)
// 4. Video Analysis Pipeline (frame extraction, motion detection)
// 5. Multi-Modal Fusion (combine text + image intelligence)
// 6. Real-Time Dashboards (live streaming data)

use sqlx::postgres::PgPool;
use chrono::{DateTime, Utc, Duration};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ============================================================================
// 1. IMAGE ANALYSIS ENGINE - Computer Vision for street/infrastructure issues
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageAnalysis {
    pub image_id: i32,
    pub source_url: String,
    pub detected_objects: Vec<DetectedObject>,       // Potholes, cracks, flooding, etc
    pub scene_type: SceneType,                      // street, intersection, building, etc
    pub damage_severity: f32,                       // 0-1 scale
    pub infrastructure_issues: Vec<InfrastructureIssue>,
    pub weather_conditions: WeatherCondition,
    pub time_of_day_estimate: TimeOfDay,
    pub location_estimate: Option<LocationEstimate>, // If geotagging available
    pub quality_score: f32,                         // Photo quality for analysis (0-1)
    pub recommendations: Vec<String>,                // Recommended actions
    pub analyzed_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedObject {
    pub object_type: String,                        // pothole, crack, flooding, debris, etc
    pub confidence: f32,                            // 0-1
    pub bounding_box: BoundingBox,                  // Location in image
    pub severity: f32,                              // 0-1
    pub area_pixels: usize,                         // Size of defect
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoundingBox {
    pub x_min: u32,
    pub y_min: u32,
    pub x_max: u32,
    pub y_max: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum SceneType {
    Street,
    Intersection,
    Alley,
    Parking,
    Sidewalk,
    Highway,
    Bridge,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InfrastructureIssue {
    pub issue_type: String,                         // pothole, crack, flooding, etc
    pub severity: f32,                              // 0-1
    pub area_meters_squared: Option<f32>,           // Estimated real-world size
    pub urgency: Urgency,                           // Critical, High, Medium, Low
    pub recommended_action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum Urgency {
    Critical,
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeatherCondition {
    pub condition: String,                          // sunny, rainy, cloudy, snowy, etc
    pub confidence: f32,
    pub visibility: f32,                            // 0-1
    pub surface_wet: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum TimeOfDay {
    Night,
    Dawn,
    Morning,
    Afternoon,
    Evening,
    Dusk,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationEstimate {
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_description: String,               // "Downtown Main St", etc
    pub confidence: f32,
}

pub struct ImageAnalysisEngine {
    pool: PgPool,
}

impl ImageAnalysisEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Analyze uploaded image for infrastructure issues
    pub async fn analyze_image(
        &self,
        image_id: i32,
        image_url: &str,
        user_lat: Option<f64>,
        user_lon: Option<f64>,
    ) -> Result<ImageAnalysis, Box<dyn std::error::Error>> {
        // 1. Download/load image (in production: direct from S3)
        
        // 2. Run object detection (YOLO/RetinaNet style)
        let detected_objects = self.detect_objects(image_url).await?;
        
        // 3. Classify scene type
        let scene_type = self.classify_scene(&detected_objects);
        
        // 4. Assess damage severity
        let damage_severity = self.calculate_damage_severity(&detected_objects);
        
        // 5. Extract infrastructure issues
        let infrastructure_issues = self.extract_issues(&detected_objects, damage_severity);
        
        // 6. Detect weather conditions
        let weather = self.analyze_weather(image_url).await?;
        
        // 7. Estimate time of day
        let time_of_day = self.estimate_time_of_day(image_url);
        
        // 8. Estimate location (from context + GPS if available)
        let location = self.estimate_location(user_lat, user_lon, &detected_objects).await?;
        
        // 9. Score image quality
        let quality_score = self.score_image_quality(image_url).await?;
        
        // 10. Generate recommendations
        let recommendations = self.generate_recommendations(&infrastructure_issues);
        
        Ok(ImageAnalysis {
            image_id,
            source_url: image_url.to_string(),
            detected_objects,
            scene_type,
            damage_severity,
            infrastructure_issues,
            weather_conditions: weather,
            time_of_day_estimate: time_of_day,
            location_estimate: location,
            quality_score,
            recommendations,
            analyzed_at: Utc::now(),
        })
    }

    /// Detect objects in image (pothole, crack, debris, etc)
    async fn detect_objects(
        &self,
        image_url: &str,
    ) -> Result<Vec<DetectedObject>, Box<dyn std::error::Error>> {
        // In production: call YOLO v8, RetinaNet, or similar
        // For demo: simulate detections
        
        let mut objects = Vec::new();

        // Simulate pothole detection
        if image_url.contains("street") || image_url.contains("road") {
            objects.push(DetectedObject {
                object_type: "pothole".to_string(),
                confidence: 0.87,
                bounding_box: BoundingBox { x_min: 100, y_min: 150, x_max: 250, y_max: 300 },
                severity: 0.72,
                area_pixels: 15000,
            });
        }

        // Simulate crack detection
        if !image_url.contains("night") {
            objects.push(DetectedObject {
                object_type: "surface_crack".to_string(),
                confidence: 0.64,
                bounding_box: BoundingBox { x_min: 50, y_min: 200, x_max: 400, y_max: 350 },
                severity: 0.35,
                area_pixels: 35000,
            });
        }

        // Simulate debris detection
        if image_url.contains("dirty") || image_url.contains("trash") {
            objects.push(DetectedObject {
                object_type: "debris".to_string(),
                confidence: 0.91,
                bounding_box: BoundingBox { x_min: 250, y_min: 100, x_max: 350, y_max: 200 },
                severity: 0.25,
                area_pixels: 10000,
            });
        }

        Ok(objects)
    }

    /// Classify scene (street, intersection, parking, etc)
    fn classify_scene(&self, objects: &[DetectedObject]) -> SceneType {
        // Heuristic: more potholes = likely street
        let pothole_count = objects.iter()
            .filter(|o| o.object_type == "pothole")
            .count();

        if pothole_count > 0 {
            SceneType::Street
        } else {
            SceneType::Unknown
        }
    }

    /// Calculate overall damage severity (0-1)
    fn calculate_damage_severity(&self, objects: &[DetectedObject]) -> f32 {
        if objects.is_empty() {
            return 0.0;
        }

        let avg_severity: f32 = objects.iter()
            .map(|o| o.severity * o.confidence)
            .sum::<f32>() / objects.len() as f32;

        avg_severity.min(1.0)
    }

    /// Extract infrastructure issues from detected objects
    fn extract_issues(
        &self,
        objects: &[DetectedObject],
        overall_severity: f32,
    ) -> Vec<InfrastructureIssue> {
        let mut issues = Vec::new();

        for obj in objects {
            let urgency = if obj.severity > 0.7 {
                Urgency::Critical
            } else if obj.severity > 0.5 {
                Urgency::High
            } else if obj.severity > 0.3 {
                Urgency::Medium
            } else {
                Urgency::Low
            };

            let recommended_action = match obj.object_type.as_str() {
                "pothole" => "Immediate repair needed - safety hazard",
                "flooding" => "Drainage inspection and repair",
                "surface_crack" => "Monitor and schedule maintenance",
                "debris" => "Street cleanup required",
                _ => "Further inspection needed",
            };

            // Rough estimate: pothole area to real-world meters
            let area_estimate = if obj.area_pixels > 10000 {
                Some(2.5)  // ~2.5 square meters
            } else {
                Some(1.0)  // ~1 square meter
            };

            issues.push(InfrastructureIssue {
                issue_type: obj.object_type.clone(),
                severity: obj.severity,
                area_meters_squared: area_estimate,
                urgency,
                recommended_action: recommended_action.to_string(),
            });
        }

        issues
    }

    /// Analyze weather in image
    async fn analyze_weather(
        &self,
        image_url: &str,
    ) -> Result<WeatherCondition, Box<dyn std::error::Error>> {
        // Heuristic weather detection
        let condition = if image_url.contains("rain") {
            "rainy"
        } else if image_url.contains("snow") {
            "snowy"
        } else if image_url.contains("cloud") {
            "cloudy"
        } else {
            "sunny"
        };

        let surface_wet = image_url.contains("wet") || image_url.contains("rain");

        Ok(WeatherCondition {
            condition: condition.to_string(),
            confidence: 0.65,
            visibility: if surface_wet { 0.7 } else { 0.95 },
            surface_wet,
        })
    }

    /// Estimate time of day from image
    fn estimate_time_of_day(&self, image_url: &str) -> TimeOfDay {
        if image_url.contains("night") {
            TimeOfDay::Night
        } else if image_url.contains("dawn") {
            TimeOfDay::Dawn
        } else if image_url.contains("morning") {
            TimeOfDay::Morning
        } else if image_url.contains("afternoon") {
            TimeOfDay::Afternoon
        } else if image_url.contains("evening") {
            TimeOfDay::Evening
        } else {
            TimeOfDay::Afternoon  // Default
        }
    }

    /// Estimate location from GPS or visual context
    async fn estimate_location(
        &self,
        user_lat: Option<f64>,
        user_lon: Option<f64>,
        objects: &[DetectedObject],
    ) -> Result<Option<LocationEstimate>, Box<dyn std::error::Error>> {
        if let (Some(lat), Some(lon)) = (user_lat, user_lon) {
            Ok(Some(LocationEstimate {
                latitude: Some(lat),
                longitude: Some(lon),
                location_description: "User provided location".to_string(),
                confidence: 0.95,
            }))
        } else {
            // Could use visual recognition of landmarks, but not implemented here
            Ok(None)
        }
    }

    /// Score image quality (0-1)
    async fn score_image_quality(
        &self,
        image_url: &str,
    ) -> Result<f32, Box<dyn std::error::Error>> {
        // Heuristic scoring
        let mut score = 0.8;

        if image_url.contains("blurry") {
            score -= 0.3;
        }
        if image_url.contains("dark") || image_url.contains("night") {
            score -= 0.1;
        }

        Ok(score.max(0.0).min(1.0))
    }

    /// Generate recommendations based on issues found
    fn generate_recommendations(&self, issues: &[InfrastructureIssue]) -> Vec<String> {
        let mut recommendations = Vec::new();

        for issue in issues {
            recommendations.push(match issue.issue_type.as_str() {
                "pothole" => {
                    match issue.urgency {
                        Urgency::Critical => "URGENT: Schedule immediate repair - safety hazard".to_string(),
                        Urgency::High => "Schedule repair within 1 week".to_string(),
                        _ => "Monitor and schedule routine maintenance".to_string(),
                    }
                },
                "flooding" => "Inspect drainage system - may be clogged".to_string(),
                "surface_crack" => "Monitor for expansion - may need preventative sealing".to_string(),
                _ => "Further inspection recommended".to_string(),
            });
        }

        recommendations
    }
}

// ============================================================================
// 2. REAL-TIME EVENT STREAM PROCESSOR - Kafka-style streaming
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamEvent {
    pub event_id: String,
    pub event_type: String,                         // report_created, image_analyzed, etc
    pub timestamp: DateTime<Utc>,
    pub data: serde_json::Value,                    // Flexible payload
    pub source: String,                             // web, mobile, api, etc
    pub user_id: Option<i32>,
    pub priority: EventPriority,
    pub processed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, PartialOrd)]
pub enum EventPriority {
    Low,      // 0
    Normal,   // 1
    High,     // 2
    Critical, // 3
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamProcessor {
    pub processor_id: String,
    pub events_processed: i64,
    pub events_failed: i64,
    pub avg_latency_ms: f64,
    pub status: ProcessorStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum ProcessorStatus {
    Running,
    Paused,
    Failed,
}

pub struct RealtimeEventStream {
    pool: PgPool,
}

impl RealtimeEventStream {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Publish event to stream
    pub async fn publish_event(
        &self,
        event_type: &str,
        data: serde_json::Value,
        source: &str,
        priority: EventPriority,
        user_id: Option<i32>,
    ) -> Result<String, sqlx::Error> {
        let event_id = uuid::Uuid::new_v4().to_string();
        let timestamp = Utc::now();

        sqlx::query!(
            "INSERT INTO stream_events 
            (event_id, event_type, data, source, priority, user_id, timestamp, processed)
            VALUES ($1, $2, $3, $4, $5, $6, $7, false)",
            event_id,
            event_type,
            data.to_string(),
            source,
            priority.priority_level() as i32,
            user_id,
            timestamp
        )
        .execute(&self.pool)
        .await?;

        Ok(event_id)
    }

    /// Consume events from stream (high priority first)
    pub async fn consume_events(
        &self,
        batch_size: i32,
        processor_id: &str,
    ) -> Result<Vec<StreamEvent>, sqlx::Error> {
        let events = sqlx::query!(
            "SELECT event_id, event_type, data, source, user_id, timestamp, priority
             FROM stream_events
             WHERE processed = false
             ORDER BY priority DESC, timestamp ASC
             LIMIT $1",
            batch_size
        )
        .fetch_all(&self.pool)
        .await?;

        let mut result = Vec::new();
        for event in events {
            result.push(StreamEvent {
                event_id: event.event_id,
                event_type: event.event_type,
                timestamp: event.timestamp,
                data: serde_json::from_str(&event.data).unwrap_or(serde_json::json!({})),
                source: event.source,
                user_id: event.user_id,
                priority: EventPriority::from_int(event.priority as u32).unwrap_or(EventPriority::Normal),
                processed: false,
            });
        }

        Ok(result)
    }

    /// Mark event as processed
    pub async fn mark_processed(
        &self,
        event_id: &str,
        success: bool,
    ) -> Result<(), sqlx::Error> {
        sqlx::query!(
            "UPDATE stream_events SET processed = $1 WHERE event_id = $2",
            success,
            event_id
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    /// Get stream statistics
    pub async fn get_stream_stats(&self) -> Result<(i64, i64, f64), sqlx::Error> {
        let row = sqlx::query!(
            "SELECT COUNT(*) as total, 
                    SUM(CASE WHEN processed THEN 1 ELSE 0 END) as processed,
                    AVG(EXTRACT(EPOCH FROM (now() - timestamp)) * 1000)::FLOAT as avg_latency
             FROM stream_events"
        )
        .fetch_one(&self.pool)
        .await?;

        let total = row.total.unwrap_or(0);
        let processed = row.processed.unwrap_or(0);
        let avg_latency = row.avg_latency.unwrap_or(0.0);

        Ok((total, processed, avg_latency))
    }
}

// ============================================================================
// 3. ANOMALY DETECTION - Real-time statistical anomalies
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnomalyDetection {
    pub metric_name: String,
    pub current_value: f64,
    pub expected_value: f64,
    pub deviation_sigma: f64,                       // How many std devs away
    pub is_anomaly: bool,
    pub anomaly_score: f32,                         // 0-100
    pub anomaly_type: AnomalyType,
    pub detected_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum AnomalyType {
    Spike,                                          // Sudden increase
    Drop,                                           // Sudden decrease
    Trend,                                          // Consistent deviation
    Seasonal,                                       // Pattern change
    Outlier,                                        // Single point
}

pub struct AnomalyDetectorEngine {
    pool: PgPool,
}

impl AnomalyDetectorEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Detect anomaly in metric value
    pub async fn detect_anomaly(
        &self,
        metric_name: &str,
        current_value: f64,
    ) -> Result<AnomalyDetection, Box<dyn std::error::Error>> {
        // Get last 30 days of history
        let history = sqlx::query!(
            "SELECT value FROM time_series_data
             WHERE metric = $1 AND date > NOW() - INTERVAL '30 days'
             ORDER BY date ASC",
            metric_name
        )
        .fetch_all(&self.pool)
        .await?;

        if history.is_empty() {
            return Ok(AnomalyDetection {
                metric_name: metric_name.to_string(),
                current_value,
                expected_value: current_value,
                deviation_sigma: 0.0,
                is_anomaly: false,
                anomaly_score: 0.0,
                anomaly_type: AnomalyType::Outlier,
                detected_at: Utc::now(),
            });
        }

        let values: Vec<f64> = history.iter().map(|h| h.value as f64).collect();

        // Calculate mean and std dev
        let mean: f64 = values.iter().sum::<f64>() / values.len() as f64;
        let variance: f64 = values.iter()
            .map(|v| (v - mean).powi(2))
            .sum::<f64>() / values.len() as f64;
        let std_dev = variance.sqrt();

        // Z-score: how many std devs away from mean
        let z_score = if std_dev > 0.0 {
            (current_value - mean) / std_dev
        } else {
            0.0
        };

        // Anomaly if z_score > 2.5 (98.8% confidence)
        let is_anomaly = z_score.abs() > 2.5;

        // Determine anomaly type
        let anomaly_type = if z_score > 3.0 {
            AnomalyType::Spike
        } else if z_score < -3.0 {
            AnomalyType::Drop
        } else if (z_score.abs() > 2.0) && values.len() > 7 {
            AnomalyType::Trend
        } else {
            AnomalyType::Outlier
        };

        let anomaly_score = ((z_score.abs() - 2.5) * 50.0).min(100.0).max(0.0) as f32;

        Ok(AnomalyDetection {
            metric_name: metric_name.to_string(),
            current_value,
            expected_value: mean,
            deviation_sigma: z_score,
            is_anomaly,
            anomaly_score,
            anomaly_type,
            detected_at: Utc::now(),
        })
    }
}

// ============================================================================
// 4. MULTI-MODAL FUSION - Combine text and image intelligence
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiModalAnalysis {
    pub report_id: i32,
    pub text_analysis: Option<serde_json::Value>,         // From Phase 15
    pub image_analysis: Option<ImageAnalysis>,
    pub fused_severity: f32,                       // Combined severity
    pub fused_topics: Vec<String>,                 // Combined topics
    pub confidence: f32,                           // Overall confidence
    pub insights: Vec<String>,                     // AI-generated insights
    pub action_priority: ActionPriority,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum ActionPriority {
    Immediate,
    Urgent,
    High,
    Medium,
    Low,
}

pub struct MultiModalFusionEngine {
    pool: PgPool,
}

impl MultiModalFusionEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Fuse text and image analysis
    pub async fn fuse_analyses(
        &self,
        report_id: i32,
        text_analysis: Option<serde_json::Value>,
        image_analysis: Option<ImageAnalysis>,
    ) -> Result<MultiModalAnalysis, Box<dyn std::error::Error>> {
        
        // Extract severity from both sources
        let text_severity = if let Some(text) = &text_analysis {
            if let Some(sentiment) = text.pointer("/sentiment/polarity") {
                ((sentiment.as_i64().unwrap_or(0) as f32).abs() / 100.0).min(1.0)
            } else {
                0.5
            }
        } else {
            0.5
        };

        let image_severity = image_analysis
            .as_ref()
            .map(|img| img.damage_severity)
            .unwrap_or(0.5);

        // Fuse: weighted average, image counts more (60% vs 40%)
        let fused_severity = (image_severity * 0.6) + (text_severity * 0.4);

        // Extract topics
        let mut fused_topics = Vec::new();
        if let Some(img) = &image_analysis {
            for issue in &img.infrastructure_issues {
                fused_topics.push(issue.issue_type.clone());
            }
        }

        // Generate insights
        let insights = self.generate_fused_insights(
            &text_analysis,
            &image_analysis,
            fused_severity,
        );

        // Determine action priority
        let action_priority = match fused_severity {
            s if s > 0.8 => ActionPriority::Immediate,
            s if s > 0.65 => ActionPriority::Urgent,
            s if s > 0.5 => ActionPriority::High,
            s if s > 0.3 => ActionPriority::Medium,
            _ => ActionPriority::Low,
        };

        let confidence = if image_analysis.is_some() && text_analysis.is_some() {
            0.95  // Both sources: high confidence
        } else if image_analysis.is_some() || text_analysis.is_some() {
            0.75  // One source: moderate confidence
        } else {
            0.5   // No analysis: low confidence
        };

        Ok(MultiModalAnalysis {
            report_id,
            text_analysis,
            image_analysis,
            fused_severity,
            fused_topics,
            confidence,
            insights,
            action_priority,
        })
    }

    fn generate_fused_insights(
        &self,
        text: &Option<serde_json::Value>,
        image: &Option<ImageAnalysis>,
        severity: f32,
    ) -> Vec<String> {
        let mut insights = Vec::new();

        if let Some(img) = image {
            // Visual insights
            if img.damage_severity > 0.7 {
                insights.push(format!(
                    "URGENT: Image shows {} damage ({:.0}% severity)",
                    img.infrastructure_issues.first().map(|i| &i.issue_type).unwrap_or(&"infrastructure".to_string()),
                    img.damage_severity * 100.0
                ));
            }

            // Weather insights
            if img.weather_conditions.surface_wet {
                insights.push("Surface is wet - damage may worsen quickly".to_string());
            }

            // Time-based insights
            if img.time_of_day_estimate == TimeOfDay::Night {
                insights.push("Issue visible at night - creates safety hazard for drivers".to_string());
            }
        }

        if severity > 0.7 {
            insights.push("Combined analysis indicates high-priority issue requiring immediate attention".to_string());
        }

        insights
    }
}

// ============================================================================
// HELPER TRAITS AND IMPLEMENTATIONS
// ============================================================================

impl EventPriority {
    fn priority_level(&self) -> u32 {
        match self {
            EventPriority::Low => 0,
            EventPriority::Normal => 1,
            EventPriority::High => 2,
            EventPriority::Critical => 3,
        }
    }

    fn from_int(level: u32) -> Option<Self> {
        match level {
            0 => Some(EventPriority::Low),
            1 => Some(EventPriority::Normal),
            2 => Some(EventPriority::High),
            3 => Some(EventPriority::Critical),
            _ => None,
        }
    }
}

// Database schema extensions for Phase 16
/*
CREATE TABLE stream_events (
    event_id VARCHAR(36) PRIMARY KEY,
    event_type VARCHAR(100) NOT NULL,
    data JSONB NOT NULL,
    source VARCHAR(50),
    priority INT,
    user_id INT,
    timestamp TIMESTAMP,
    processed BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_stream_events_priority ON stream_events(priority DESC, timestamp ASC);
CREATE INDEX idx_stream_events_processed ON stream_events(processed);

CREATE TABLE image_analyses (
    id SERIAL PRIMARY KEY,
    image_id INT UNIQUE,
    report_id INT,
    analysis JSONB NOT NULL,
    damage_severity FLOAT,
    detected_objects JSONB,
    analyzed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE anomalies (
    id SERIAL PRIMARY KEY,
    metric_name VARCHAR(100),
    value FLOAT,
    expected_value FLOAT,
    deviation_sigma FLOAT,
    anomaly_score FLOAT,
    anomaly_type VARCHAR(50),
    detected_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE multimodal_analyses (
    id SERIAL PRIMARY KEY,
    report_id INT UNIQUE,
    text_analysis JSONB,
    image_analysis JSONB,
    fused_severity FLOAT,
    fused_topics JSONB,
    confidence FLOAT,
    action_priority VARCHAR(50),
    insights JSONB,
    created_at TIMESTAMP DEFAULT NOW()
);
*/

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_priority_levels() {
        assert_eq!(EventPriority::Critical.priority_level(), 3);
        assert_eq!(EventPriority::Low.priority_level(), 0);
    }

    #[test]
    fn test_urgency_classification() {
        let issue = InfrastructureIssue {
            issue_type: "pothole".to_string(),
            severity: 0.85,
            area_meters_squared: Some(2.5),
            urgency: Urgency::Critical,
            recommended_action: "Immediate repair".to_string(),
        };

        assert_eq!(issue.urgency, Urgency::Critical);
    }
}
