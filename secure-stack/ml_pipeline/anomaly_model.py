"""
Anomaly Detection Model
Detects suspicious user behavior and platform security threats
"""

import logging
import hashlib
from datetime import datetime, timedelta
from typing import Dict, Any, List, Tuple, Optional

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler, RobustScaler
import sqlalchemy as sa
from sqlalchemy.orm import Session

from .core import MLPipeline, tracer

logger = logging.getLogger(__name__)


class AnomalyDetector:
    """Anomaly detection model for platform security"""
    
    def __init__(self, pipeline: MLPipeline):
        self.pipeline = pipeline
        self.model_id = "anomaly_detection"
        self.current_version = None
    
    def extract_behavior_features(
        self,
        session: Session,
        lookback_hours: int = 24
    ) -> pd.DataFrame:
        """
        Extract behavioral features for anomaly detection
        
        Args:
            session: Database session
            lookback_hours: Time window (hours)
            
        Returns:
            DataFrame with behavior features
        """
        with tracer.start_as_current_span("extract_anomaly_features"):
            cutoff_time = datetime.utcnow() - timedelta(hours=lookback_hours)
            
            query = """
            WITH hourly_activity AS (
                SELECT
                    user_id,
                    DATE_TRUNC('hour', created_at) as hour_bucket,
                    COUNT(*) as events_per_hour,
                    COUNT(DISTINCT event_type) as event_types_used,
                    COUNT(DISTINCT content_id) as unique_content_interactions
                FROM analytics_events
                WHERE created_at >= :cutoff_time
                GROUP BY user_id, DATE_TRUNC('hour', created_at)
            ),
            user_summary AS (
                SELECT
                    user_id,
                    COUNT(*) as total_events_24h,
                    AVG(events_per_hour) as avg_events_per_hour,
                    MAX(events_per_hour) as max_events_per_hour,
                    STDDEV(events_per_hour) as std_events_per_hour,
                    COUNT(DISTINCT hour_bucket) as active_hours,
                    COUNT(DISTINCT event_types_used) as event_types_used,
                    AVG(unique_content_interactions) as avg_content_per_hour
                FROM hourly_activity
                GROUP BY user_id
            ),
            event_velocity AS (
                SELECT
                    ae1.user_id,
                    COUNT(CASE WHEN ae1.created_at >= NOW() - INTERVAL '1 hour' THEN 1 END) as events_last_1h,
                    COUNT(CASE WHEN ae1.created_at >= NOW() - INTERVAL '1 minute' THEN 1 END) as events_last_1m,
                    COUNT(CASE WHEN ae2.event_type = 'content_shared' THEN 1 END) as shares_total_24h,
                    COUNT(CASE WHEN ae2.event_type = 'spam_report' THEN 1 END) as reports_filed_24h,
                    COUNT(CASE WHEN ae3.flagged_for_review THEN 1 END) as content_flagged_24h
                FROM analytics_events ae1
                LEFT JOIN analytics_events ae2 ON ae1.user_id = ae2.user_id 
                    AND ae2.created_at >= :cutoff_time
                LEFT JOIN analytics_events ae3 ON ae1.user_id = ae3.user_id 
                    AND ae3.created_at >= :cutoff_time
                WHERE ae1.created_at >= :cutoff_time
                GROUP BY ae1.user_id
            ),
            content_patterns AS (
                SELECT
                    user_id,
                    COUNT(CASE WHEN event_type = 'post_created' THEN 1 END) as posts_created_24h,
                    COUNT(CASE WHEN event_type = 'comment_created' THEN 1 END) as comments_created_24h,
                    COUNT(DISTINCT DATE_TRUNC('hour', created_at)) as hours_with_activity,
                    COUNT(CASE WHEN metadata->>'is_explicit' = 'true' THEN 1 END) as explicit_content_24h,
                    COUNT(CASE WHEN metadata->>'contains_links' = 'true' THEN 1 END) as posts_with_links_24h
                FROM analytics_events
                WHERE created_at >= :cutoff_time
                GROUP BY user_id
            ),
            ip_patterns AS (
                SELECT
                    user_id,
                    COUNT(DISTINCT ip_address) as unique_ips_24h,
                    COUNT(DISTINCT country_code) as countries_24h,
                    COUNT(DISTINCT device_type) as device_types_24h
                FROM analytics_events
                WHERE created_at >= :cutoff_time
                    AND ip_address IS NOT NULL
                GROUP BY user_id
            )
            SELECT
                us.user_id,
                us.total_events_24h,
                COALESCE(us.avg_events_per_hour, 0) as avg_events_per_hour,
                COALESCE(us.max_events_per_hour, 0) as max_events_per_hour,
                COALESCE(us.std_events_per_hour, 0) as std_events_per_hour,
                us.active_hours,
                us.event_types_used,
                COALESCE(us.avg_content_per_hour, 0) as avg_content_per_hour,
                COALESCE(ev.events_last_1h, 0) as events_last_1h,
                COALESCE(ev.events_last_1m, 0) as events_last_1m,
                COALESCE(ev.shares_total_24h, 0) as shares_total_24h,
                COALESCE(ev.reports_filed_24h, 0) as reports_filed_24h,
                COALESCE(ev.content_flagged_24h, 0) as content_flagged_24h,
                COALESCE(cp.posts_created_24h, 0) as posts_created_24h,
                COALESCE(cp.comments_created_24h, 0) as comments_created_24h,
                COALESCE(cp.explicit_content_24h, 0) as explicit_content_24h,
                COALESCE(cp.posts_with_links_24h, 0) as posts_with_links_24h,
                COALESCE(ip.unique_ips_24h, 0) as unique_ips_24h,
                COALESCE(ip.countries_24h, 0) as countries_24h,
                COALESCE(ip.device_types_24h, 0) as device_types_24h
            FROM user_summary us
            LEFT JOIN event_velocity ev ON us.user_id = ev.user_id
            LEFT JOIN content_patterns cp ON us.user_id = cp.user_id
            LEFT JOIN ip_patterns ip ON us.user_id = ip.user_id
            WHERE us.total_events_24h > 0
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={"cutoff_time": cutoff_time}
            )
            
            logger.info(f"Extracted {len(df)} users for anomaly detection")
            return df
    
    def extract_anomaly_labels(
        self,
        session: Session,
        lookback_hours: int = 24
    ) -> pd.DataFrame:
        """
        Extract labels for known anomalies (historical)
        
        Args:
            session: Database session
            lookback_hours: Time window
            
        Returns:
            DataFrame with anomaly labels
        """
        with tracer.start_as_current_span("extract_anomaly_labels"):
            cutoff_time = datetime.utcnow() - timedelta(hours=lookback_hours)
            
            query = """
            SELECT
                DISTINCT user_id,
                CASE
                    WHEN violation_type IN ('bot_activity', 'coordinated_inauthentic_behavior', 'spam') THEN 1
                    WHEN violation_type IN ('manual_review_flagged') AND action = 'suspended' THEN 1
                    ELSE 0
                END as is_anomaly
            FROM moderation_reports
            WHERE created_at >= :cutoff_time
                AND (status = 'confirmed' OR (status = 'pending' AND created_at >= NOW() - INTERVAL '3 days'))
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={"cutoff_time": cutoff_time}
            )
            
            if len(df) > 0:
                anomaly_rate = df["is_anomaly"].mean()
                logger.info(f"Anomaly rate in training data: {anomaly_rate:.2%}")
            
            return df
    
    def build_training_data(
        self,
        session: Session,
        lookback_hours: int = 24
    ) -> Tuple[pd.DataFrame, List[str]]:
        """
        Build training data for anomaly detection
        
        Args:
            session: Database session
            lookback_hours: Time window
            
        Returns:
            Tuple of (training_df, feature_names)
        """
        with tracer.start_as_current_span("build_anomaly_training_data"):
            # Extract features
            features_df = self.extract_behavior_features(session, lookback_hours)
            
            # Extract labels (if available)
            labels_df = self.extract_anomaly_labels(session, lookback_hours)
            
            # Merge if we have labels
            if len(labels_df) > 0:
                df = features_df.merge(labels_df, on="user_id", how="left")
                df["is_anomaly"] = df["is_anomaly"].fillna(0)
            else:
                df = features_df
                df["is_anomaly"] = 0  # Unsupervised mode
            
            # Feature list
            feature_cols = [col for col in df.columns 
                          if col not in ["user_id", "is_anomaly"]]
            
            logger.info(f"Training data: {len(df)} users, {len(feature_cols)} features")
            return df, feature_cols
    
    def train(
        self,
        session: Session,
        contamination: float = 0.05,
        n_estimators: int = 100
    ) -> Tuple[str, Dict[str, float]]:
        """
        Train anomaly detection model
        
        Args:
            session: Database session
            contamination: Expected proportion of anomalies
            n_estimators: Isolation forest trees
            
        Returns:
            Tuple of (version, metrics)
        """
        with tracer.start_as_current_span("train_anomaly_model"):
            # Build training data
            df, feature_cols = self.build_training_data(session)
            
            # Get version
            version = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            self.current_version = version
            
            # Preprocess with RobustScaler (better for outliers)
            X = df[feature_cols].values.astype(np.float32)
            scaler = RobustScaler()
            X_scaled = scaler.fit_transform(X)
            
            # Train Isolation Forest
            model = IsolationForest(
                contamination=contamination,
                n_estimators=n_estimators,
                random_state=42,
                n_jobs=-1
            )
            
            predictions = model.fit_predict(X_scaled)
            anomaly_scores = -model.score_samples(X_scaled)  # Invert for interpretability
            
            # Metrics
            metrics = {
                "anomalies_detected": int(np.sum(predictions == -1)),
                "anomalies_ratio": float(np.sum(predictions == -1) / len(predictions)),
                "mean_anomaly_score": float(np.mean(anomaly_scores)),
                "max_anomaly_score": float(np.max(anomaly_scores)),
                "min_anomaly_score": float(np.min(anomaly_scores)),
                "n_samples": len(X_scaled),
                "n_features": X_scaled.shape[1]
            }
            
            # If we have labels, compute supervised metrics
            if "is_anomaly" in df.columns:
                from sklearn.metrics import precision_score, recall_score, f1_score
                y_true = df["is_anomaly"].to_numpy()
                y_pred = (predictions == -1).astype(int)
                
                if len(np.unique(y_true)) > 1:  # Only if we have both classes
                    metrics["precision"] = float(precision_score(y_true, y_pred, zero_division=0))
                    metrics["recall"] = float(recall_score(y_true, y_pred, zero_division=0))
                    metrics["f1"] = float(f1_score(y_true, y_pred, zero_division=0))
            
            # Calculate data hash
            data_hash = hashlib.sha256(
                np.array(pd.util.hash_pandas_object(df, index=True), dtype=np.uint64).tobytes()
            ).hexdigest()[:12]
            
            # Save model
            metadata = self.pipeline.save_model(
                model,
                self.model_id,
                version,
                feature_cols,
                "is_anomaly",
                metrics,
                {
                    "contamination": contamination,
                    "n_estimators": n_estimators,
                    "random_state": 42
                },
                data_hash,
                scaler,
                "anomaly_detection"
            )
            
            logger.info(f"Trained anomaly model v{version} - Anomalies: {metrics['anomalies_ratio']:.2%}")
            return version, metrics
    
    def detect_anomalies(
        self,
        session: Session,
        score_threshold: float = 0.5
    ) -> pd.DataFrame:
        """
        Detect anomalous users
        
        Args:
            session: Database session
            score_threshold: Anomaly score threshold (0-1)
            
        Returns:
            DataFrame with anomaly scores and risk levels
        """
        with tracer.start_as_current_span("detect_anomalies"):
            if self.current_version is None:
                self.current_version = "latest"
            
            # Load model
            model, scaler, metadata = self.pipeline.load_model(
                self.model_id,
                self.current_version
            )
            
            # Extract features
            features_df = self.extract_behavior_features(session)
            
            # Preprocess
            feature_cols = metadata.features
            X = features_df[feature_cols].values.astype(np.float32)
            X_scaled = scaler.transform(X)
            
            # Score
            anomaly_scores = -model.score_samples(X_scaled)
            predictions = model.predict(X_scaled)
            
            # Normalize scores to 0-1
            min_score, max_score = anomaly_scores.min(), anomaly_scores.max()
            if max_score > min_score:
                anomaly_scores_norm = (anomaly_scores - min_score) / (max_score - min_score)
            else:
                anomaly_scores_norm = np.zeros_like(anomaly_scores)
            
            # Create results
            results = features_df[["user_id"]].copy()
            results["anomaly_score"] = anomaly_scores_norm
            results["is_anomalous"] = (predictions == -1).astype(int)
            results["risk_level"] = pd.cut(
                anomaly_scores_norm,
                bins=[0, 0.33, 0.66, 1.0],
                labels=["low", "medium", "high"]
            )
            
            # Filter by threshold
            alert_users = results[results["anomaly_score"] >= score_threshold]
            results = results.sort_values("anomaly_score", ascending=False)
            
            logger.info(f"Detected {len(alert_users)} anomalous users (threshold={score_threshold})")
            return results


def main():
    """Training script"""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    
    engine = create_engine("postgresql://user:password@postgres:5432/viralvine")
    SessionLocal = sessionmaker(bind=engine)
    session = SessionLocal()
    
    try:
        pipeline = MLPipeline("postgresql://user:password@postgres:5432/viralvine")
        detector = AnomalyDetector(pipeline)
        
        version, metrics = detector.train(session)
        logger.info(f"Model trained and saved as version {version}")
        
        # Detect anomalies
        anomalies = detector.detect_anomalies(session, score_threshold=0.6)
        high_risk = anomalies[anomalies["risk_level"] == "high"]
        logger.info(f"High risk users: {len(high_risk)}")
    
    finally:
        session.close()


if __name__ == "__main__":
    main()
