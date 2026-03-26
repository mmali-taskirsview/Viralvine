"""
Engagement Prediction Model
Predicts user engagement levels and content performance
"""

import logging
import hashlib
from datetime import datetime, timedelta
from typing import Dict, Any, List, Tuple, Optional

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.preprocessing import StandardScaler
import xgboost as xgb
from sqlalchemy.orm import Session
import sqlalchemy as sa

from .core import MLPipeline, tracer

logger = logging.getLogger(__name__)


class EngagementModel:
    """Engagement prediction model"""
    
    def __init__(self, pipeline: MLPipeline):
        self.pipeline = pipeline
        self.model_id = "engagement_prediction"
        self.current_version = None
    
    def extract_user_engagement_features(
        self,
        session: Session,
        lookback_days: int = 30
    ) -> pd.DataFrame:
        """
        Extract user features for engagement prediction
        
        Args:
            session: Database session
            lookback_days: Historical window
            
        Returns:
            DataFrame with user engagement features
        """
        with tracer.start_as_current_span("extract_engagement_features"):
            cutoff_date = datetime.utcnow() - timedelta(days=lookback_days)
            
            query = """
            WITH user_history AS (
                SELECT
                    u.id as user_id,
                    EXTRACT(EPOCH FROM (NOW() - u.created_at)) / 86400 as account_age_days,
                    COUNT(DISTINCT ae.id) as total_interactions,
                    COUNT(CASE WHEN ae.event_type = 'content_liked' THEN 1 END) as likes_given,
                    COUNT(CASE WHEN ae.event_type = 'content_shared' THEN 1 END) as shares_made,
                    COUNT(CASE WHEN ae.event_type = 'post_created' THEN 1 END) as posts_created,
                    COUNT(CASE WHEN ae.event_type = 'comment_created' THEN 1 END) as comments_made,
                    COUNT(DISTINCT DATE(ae.created_at)) as active_days,
                    COUNT(DISTINCT ae.user_follows) as follows_count,
                    AVG(EXTRACT(EPOCH FROM ae.created_at)) as avg_session_time
                FROM users u
                LEFT JOIN analytics_events ae ON u.id = ae.user_id 
                    AND ae.created_at >= :cutoff_date
                WHERE u.status = 'active'
                GROUP BY u.id
            ),
            content_interaction AS (
                SELECT
                    ae.user_id,
                    COUNT(DISTINCT content_id) as unique_content_interacted,
                    AVG(virality_score) as avg_content_virality,
                    MAX(virality_score) as max_content_virality,
                    COUNT(CASE WHEN virality_score > 0.5 THEN 1 END) as high_virality_interactions
                FROM analytics_events ae
                LEFT JOIN content_performance cp ON ae.content_id = cp.id
                WHERE ae.created_at >= :cutoff_date
                    AND ae.event_type IN ('content_liked', 'content_shared', 'comment_created')
                GROUP BY ae.user_id
            ),
            temporal_patterns AS (
                SELECT
                    ae.user_id,
                    EXTRACT(HOUR FROM ae.created_at) as peak_activity_hour,
                    COUNT(*) as events_at_peak,
                    STDDEV_POP(EXTRACT(HOUR FROM ae.created_at)) as hour_variance,
                    COUNT(DISTINCT DATE_TRUNC('day', ae.created_at)) as unique_days_active
                FROM analytics_events ae
                WHERE ae.created_at >= :cutoff_date
                GROUP BY ae.user_id, EXTRACT(HOUR FROM ae.created_at)
            )
            SELECT
                uh.user_id,
                uh.account_age_days,
                uh.total_interactions,
                uh.likes_given,
                uh.shares_made,
                uh.posts_created,
                uh.comments_made,
                uh.active_days,
                uh.follows_count,
                COALESCE(ci.unique_content_interacted, 0) as unique_content_interacted,
                COALESCE(ci.avg_content_virality, 0) as avg_content_virality,
                COALESCE(ci.max_content_virality, 0) as max_content_virality,
                COALESCE(ci.high_virality_interactions, 0) as high_virality_interactions,
                COALESCE(tp.peak_activity_hour, 0) as peak_activity_hour,
                COALESCE(uh.active_days::FLOAT / 30, 0) as activity_frequency
            FROM user_history uh
            LEFT JOIN content_interaction ci ON uh.user_id = ci.user_id
            LEFT JOIN temporal_patterns tp ON uh.user_id = tp.user_id
            WHERE uh.total_interactions > 0
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={"cutoff_date": cutoff_date}
            )
            
            logger.info(f"Extracted {len(df)} users for engagement prediction")
            return df
    
    def extract_engagement_targets(
        self,
        session: Session,
        lookback_days: int = 30,
        prediction_window_days: int = 7
    ) -> pd.DataFrame:
        """
        Extract engagement targets (future engagement)
        
        Args:
            session: Database session
            lookback_days: Historical window for features
            prediction_window_days: Future window for targets
            
        Returns:
            DataFrame with engagement targets
        """
        with tracer.start_as_current_span("extract_engagement_targets"):
            feature_cutoff = datetime.utcnow() - timedelta(days=lookback_days)
            target_start = datetime.utcnow() - timedelta(days=lookback_days - prediction_window_days)
            
            query = """
            SELECT
                user_id,
                COUNT(*) as future_interactions,
                COUNT(CASE WHEN event_type = 'content_liked' THEN 1 END) as future_likes,
                COUNT(CASE WHEN event_type = 'content_shared' THEN 1 END) as future_shares,
                COUNT(CASE WHEN event_type = 'post_created' THEN 1 END) as future_posts,
                CAST(COUNT(*) AS FLOAT) / 7 as avg_daily_engagement
            FROM analytics_events
            WHERE created_at >= :feature_cutoff
                AND created_at < :target_start
            GROUP BY user_id
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={
                    "feature_cutoff": feature_cutoff,
                    "target_start": target_start
                }
            )
            
            logger.info(f"Extracted engagement targets for {len(df)} users")
            return df
    
    def build_training_data(
        self,
        session: Session,
        lookback_days: int = 30,
        prediction_window_days: int = 7
    ) -> Tuple[pd.DataFrame, List[str]]:
        """
        Build training dataset
        
        Args:
            session: Database session
            lookback_days: Historical window
            prediction_window_days: Prediction window
            
        Returns:
            Tuple of (training_df, feature_names)
        """
        with tracer.start_as_current_span("build_engagement_training_data"):
            # Extract features and targets
            features_df = self.extract_user_engagement_features(session, lookback_days)
            targets_df = self.extract_engagement_targets(
                session, lookback_days, prediction_window_days
            )
            
            # Merge
            df = features_df.merge(targets_df, on="user_id", how="inner")
            
            # Feature list
            feature_cols = [col for col in features_df.columns if col != "user_id"]
            
            logger.info(f"Training data: {len(df)} users, {len(feature_cols)} features")
            return df, feature_cols
    
    def train(
        self,
        session: Session,
        hyperparams: Optional[Dict[str, Any]] = None,
        test_size: float = 0.2
    ) -> Tuple[str, Dict[str, float]]:
        """
        Train engagement prediction model
        
        Args:
            session: Database session
            hyperparams: Model hyperparameters
            test_size: Test set proportion
            
        Returns:
            Tuple of (version, metrics)
        """
        with tracer.start_as_current_span("train_engagement_model"):
            # Default hyperparameters
            if hyperparams is None:
                hyperparams = {
                    "n_estimators": 100,
                    "max_depth": 6,
                    "learning_rate": 0.1,
                    "subsample": 0.8,
                    "colsample_bytree": 0.8,
                    "random_state": 42
                }
            
            # Build training data
            df, feature_cols = self.build_training_data(session)
            
            if len(df) == 0:
                raise RuntimeError("No training data available for engagement model")
            
            # Get version
            version = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            self.current_version = version
            
            # Preprocess
            X, y, prep_info = self.pipeline.preprocess_features(
                df, feature_cols, "future_interactions"
            )
            
            # Split
            X_train, X_test, y_train, y_test = self.pipeline.split_data(
                X, y, test_size=test_size, stratify=False
            )
            
            # Train model (regression for engagement count)
            model = xgb.XGBRegressor(
                objective="reg:squarederror",
                **hyperparams
            )
            
            trained_model, metrics = self.pipeline.train_model(
                model, X_train, y_train, X_test, y_test,
                model_type="regression",
                hyperparams=hyperparams
            )
            
            # Load scaler
            scaler = StandardScaler()
            scaler.fit(X_train)
            
            # Calculate data hash
            data_hash = hashlib.sha256(
                np.array(pd.util.hash_pandas_object(df, index=True), dtype=np.uint64).tobytes()
            ).hexdigest()[:12]
            
            # Save model
            metadata = self.pipeline.save_model(
                trained_model,
                self.model_id,
                version,
                feature_cols,
                "future_interactions",
                metrics,
                hyperparams,
                data_hash,
                scaler,
                "regression"
            )
            
            logger.info(f"Trained engagement model v{version} - RMSE: {metrics.get('test_rmse', 0):.4f}")
            return version, metrics
    
    def predict_engagement(
        self,
        session: Session,
        user_ids: Optional[List[str]] = None,
        return_top_k: int = 100
    ) -> pd.DataFrame:
        """
        Predict user engagement levels
        
        Args:
            session: Database session
            user_ids: Specific user IDs (None = all)
            return_top_k: Return top K most engaged users
            
        Returns:
            DataFrame with predictions
        """
        with tracer.start_as_current_span("predict_engagement"):
            if self.current_version is None:
                self.current_version = "latest"
            
            # Load model
            model, scaler, metadata = self.pipeline.load_model(
                self.model_id,
                self.current_version
            )
            
            # Extract features
            features_df = self.extract_user_engagement_features(session)
            
            if user_ids:
                features_df = features_df[features_df["user_id"].isin(user_ids)]
            
            # Preprocess
            feature_cols = metadata.features
            X = features_df[feature_cols].values.astype(np.float32)
            X_scaled = scaler.transform(X)
            
            # Predict
            engagement_pred = model.predict(X_scaled)
            engagement_pred = np.maximum(engagement_pred, 0)  # No negative engagement
            
            # Create results
            results = features_df[["user_id"]].copy()
            results["predicted_engagement"] = engagement_pred
            p33, p66 = np.percentile(engagement_pred, [33, 66])
            if p33 == p66:
                # Degenerate distribution — all values are the same; default all to "medium"
                results["engagement_level"] = "medium"
            else:
                results["engagement_level"] = pd.cut(
                    engagement_pred,
                    bins=[0, p33, p66, np.inf],
                    labels=["low", "medium", "high"],
                    duplicates="drop"
                )
            results = results.sort_values("predicted_engagement", ascending=False)
            
            if return_top_k:
                results = results.head(return_top_k)
            
            logger.info(f"Predicted engagement for {len(results)} users")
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
        engagement_model = EngagementModel(pipeline)
        
        version, metrics = engagement_model.train(session)
        if version:
            logger.info(f"Model trained and saved as version {version}")
            
            # Make predictions
            predictions = engagement_model.predict_engagement(session, return_top_k=50)
            logger.info(f"Top 50 engaged users retrieved")
    
    finally:
        session.close()


if __name__ == "__main__":
    main()
