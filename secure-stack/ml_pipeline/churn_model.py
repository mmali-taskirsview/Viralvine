"""
Churn Prediction Model
Predicts user churn risk using engagement patterns and behavioral features
"""

import logging
import hashlib
from datetime import datetime, timedelta
from typing import Dict, Any, List, Tuple, Optional

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.preprocessing import StandardScaler
import xgboost as xgb
from sqlalchemy.orm import Session
import sqlalchemy as sa

from .core import MLPipeline, tracer

logger = logging.getLogger(__name__)


class ChurnModel:
    """Churn prediction model"""
    
    def __init__(self, pipeline: MLPipeline):
        self.pipeline = pipeline
        self.model_id = "churn_prediction"
        self.current_version = None
    
    def extract_features(
        self,
        session: Session,
        days_lookback: int = 90,
        min_creation_days: int = 30
    ) -> pd.DataFrame:
        """
        Extract features for churn prediction
        
        Args:
            session: Database session
            days_lookback: Historical window (days)
            min_creation_days: Minimum account age (days)
            
        Returns:
            DataFrame with user features
        """
        with tracer.start_as_current_span("extract_churn_features"):
            cutoff_date = datetime.utcnow() - timedelta(days=days_lookback)
            min_creation_date = datetime.utcnow() - timedelta(days=min_creation_days)
            
            query = """
            WITH user_activity AS (
                SELECT
                    u.id as user_id,
                    u.created_at,
                    EXTRACT(EPOCH FROM (NOW() - u.created_at)) / 86400 as account_age_days,
                    COUNT(DISTINCT ae.id) as total_events,
                    COUNT(CASE WHEN ae.event_type = 'post_created' THEN 1 END) as posts_created,
                    COUNT(CASE WHEN ae.event_type = 'comment_created' THEN 1 END) as comments_created,
                    COUNT(CASE WHEN ae.event_type = 'content_liked' THEN 1 END) as likes_given,
                    COUNT(CASE WHEN ae.event_type = 'content_shared' THEN 1 END) as shares_made,
                    COUNT(DISTINCT DATE(ae.created_at)) as active_days,
                    COALESCE(
                        CAST(COUNT(CASE WHEN ae.created_at >= NOW() - INTERVAL '7 days' THEN 1 END) AS FLOAT) /
                        NULLIF(COUNT(CASE WHEN ae.created_at >= NOW() - INTERVAL '30 days' THEN 1 END), 0),
                        0.0) as recent_activity_ratio,
                    COUNT(CASE WHEN ae.created_at >= NOW() - INTERVAL '30 days' THEN 1 END) as events_30d,
                    COUNT(CASE WHEN ae.created_at >= NOW() - INTERVAL '60 days' THEN 1 END) as events_60d,
                    COUNT(CASE WHEN ae.created_at >= NOW() - INTERVAL '90 days' THEN 1 END) as events_90d
                FROM users u
                LEFT JOIN analytics_events ae ON u.id = ae.user_id 
                    AND ae.created_at >= :cutoff_date
                WHERE u.created_at <= :min_creation_date
                GROUP BY u.id, u.created_at
            ),
            engagement_metrics AS (
                SELECT
                    ua.user_id,
                    ua.account_age_days,
                    ua.total_events,
                    ua.posts_created,
                    ua.comments_created,
                    ua.likes_given,
                    ua.shares_made,
                    ua.active_days,
                    ua.recent_activity_ratio,
                    ua.events_30d,
                    ua.events_60d,
                    ua.events_90d,
                    COALESCE(ua.events_30d::FLOAT / NULLIF(ua.events_90d, 0), 0) as engagement_trend,
                    COALESCE(ua.active_days::FLOAT / 90, 0) as activity_frequency,
                    COALESCE(
                        (ua.posts_created + ua.comments_created)::FLOAT / NULLIF(ua.total_events, 0), 
                        0
                    ) as creation_ratio,
                    CASE 
                        WHEN ua.total_events = 0 THEN 0
                        ELSE COALESCE(
                            (ua.posts_created + ua.comments_created)::FLOAT / 
                            NULLIF(ua.posts_created + ua.comments_created + ua.likes_given + ua.shares_made, 0),
                            0
                        )
                    END as creator_engagement_score
                FROM user_activity ua
            ),
            content_performance AS (
                SELECT
                    ea.user_id,
                    AVG(cp.virality_score) as avg_content_virality,
                    COUNT(DISTINCT ea.content_id) as unique_content_created,
                    AVG(cp.engagement_count) as avg_content_engagement
                FROM analytics_events ea
                LEFT JOIN content_performance cp ON ea.content_id = cp.id
                WHERE ea.event_type = 'post_created'
                    AND ea.created_at >= :cutoff_date
                GROUP BY ea.user_id
            ),
            connection_growth AS (
                SELECT
                    user_id,
                    COUNT(*) as follower_count,
                    EXTRACT(EPOCH FROM (NOW() - MIN(created_at))) / 86400 as follower_growth_days
                FROM user_follows
                WHERE leader_id IS NOT NULL
                GROUP BY user_id
            )
            SELECT
                em.user_id,
                em.account_age_days,
                em.total_events,
                em.posts_created,
                em.comments_created,
                em.likes_given,
                em.shares_made,
                em.active_days,
                em.recent_activity_ratio,
                em.events_30d,
                em.events_60d,
                em.events_90d,
                em.engagement_trend,
                em.activity_frequency,
                em.creation_ratio,
                em.creator_engagement_score,
                COALESCE(cp.avg_content_virality, 0) as avg_content_virality,
                COALESCE(cp.unique_content_created, 0) as unique_content_created,
                COALESCE(cp.avg_content_engagement, 0) as avg_content_engagement,
                COALESCE(cg.follower_count, 0) as follower_count,
                COALESCE(cg.follower_growth_days, 0) as follower_growth_days
            FROM engagement_metrics em
            LEFT JOIN content_performance cp ON em.user_id = cp.user_id
            LEFT JOIN connection_growth cg ON em.user_id = cg.user_id
            ORDER BY em.user_id
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={
                    "cutoff_date": cutoff_date,
                    "min_creation_date": min_creation_date
                }
            )
            
            logger.info(f"Extracted {len(df)} users for churn prediction")
            return df
    
    def extract_labels(
        self,
        session: Session,
        days_lookback: int = 90,
        min_creation_days: int = 30,
        churn_threshold_days: int = 30
    ) -> pd.DataFrame:
        """
        Extract churn labels (binary: churned/active)
        
        Args:
            session: Database session
            days_lookback: Historical window for features
            min_creation_days: Minimum account age
            churn_threshold_days: Days without activity = churned
            
        Returns:
            DataFrame with user_id and churn label
        """
        with tracer.start_as_current_span("extract_churn_labels"):
            feature_cutoff = datetime.utcnow() - timedelta(days=days_lookback)
            label_cutoff = datetime.utcnow() - timedelta(days=churn_threshold_days)
            
            query = """
            WITH recent_activity AS (
                SELECT
                    u.id as user_id,
                    MAX(ae.created_at) as last_activity_date
                FROM users u
                LEFT JOIN analytics_events ae ON u.id = ae.user_id
                WHERE u.created_at <= :min_creation_date
                GROUP BY u.id
            )
            SELECT
                ra.user_id,
                CASE 
                    WHEN ra.last_activity_date IS NULL THEN 1
                    WHEN ra.last_activity_date < :label_cutoff THEN 1
                    ELSE 0
                END as churned
            FROM recent_activity ra
            """
            
            df = pd.read_sql(
                sa.text(query),
                session.get_bind(),
                params={
                    "min_creation_date": datetime.utcnow() - timedelta(days=min_creation_days),
                    "label_cutoff": label_cutoff
                }
            )
            
            churn_rate = df["churned"].mean()
            logger.info(f"Churn rate: {churn_rate:.2%} ({df['churned'].sum()}/{len(df)})")
            return df
    
    def build_training_data(
        self,
        session: Session,
        days_lookback: int = 90,
        min_creation_days: int = 30,
        churn_threshold_days: int = 30
    ) -> Tuple[pd.DataFrame, List[str]]:
        """
        Build complete training dataset
        
        Args:
            session: Database session
            days_lookback: Historical window
            min_creation_days: Minimum account age
            churn_threshold_days: Churn threshold
            
        Returns:
            Tuple of (training_df, feature_names)
        """
        with tracer.start_as_current_span("build_churn_training_data"):
            # Extract features and labels
            features_df = self.extract_features(session, days_lookback, min_creation_days)
            labels_df = self.extract_labels(
                session, 
                days_lookback, 
                min_creation_days,
                churn_threshold_days
            )
            
            # Merge
            df = features_df.merge(labels_df, on="user_id", how="inner")
            
            # Feature list (exclude user_id)
            feature_cols = [col for col in df.columns if col not in ["user_id", "churned"]]
            
            logger.info(f"Training data: {len(df)} users, {len(feature_cols)} features")
            return df, feature_cols
    
    def train(
        self,
        session: Session,
        hyperparams: Optional[Dict[str, Any]] = None,
        test_size: float = 0.2
    ) -> Tuple[str, Dict[str, float]]:
        """
        Train churn prediction model
        
        Args:
            session: Database session
            hyperparams: Model hyperparameters
            test_size: Test set proportion
            
        Returns:
            Tuple of (version, metrics)
        """
        with tracer.start_as_current_span("train_churn_model"):
            # Default hyperparameters
            if hyperparams is None:
                hyperparams = {
                    "n_estimators": 100,
                    "max_depth": 8,
                    "learning_rate": 0.1,
                    "subsample": 0.8,
                    "colsample_bytree": 0.8,
                    "random_state": 42
                }
            
            # Build training data
            df, feature_cols = self.build_training_data(session)
            
            # Get version
            version = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            self.current_version = version
            
            # Preprocess
            X, y, prep_info = self.pipeline.preprocess_features(
                df, feature_cols, "churned"
            )
            
            # Split
            X_train, X_test, y_train, y_test = self.pipeline.split_data(
                X, y, test_size=test_size, stratify=True
            )
            
            # Train model
            model = xgb.XGBClassifier(
                objective="binary:logistic",
                eval_metric="aucpr",
                **hyperparams
            )
            
            trained_model, metrics = self.pipeline.train_model(
                model, X_train, y_train, X_test, y_test,
                model_type="classification",
                hyperparams=hyperparams
            )
            
            # Load scaler (created during preprocessing)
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
                "churned",
                metrics,
                hyperparams,
                data_hash,
                scaler,
                "classification"
            )
            
            logger.info(f"Trained churn model v{version} - AUC: {metrics.get('test_auc', 0):.4f}")
            return version, metrics
    
    def predict_churn_risk(
        self,
        session: Session,
        user_ids: Optional[List[str]] = None
    ) -> pd.DataFrame:
        """
        Predict churn risk for users
        
        Args:
            session: Database session
            user_ids: Specific user IDs (None = all active users)
            
        Returns:
            DataFrame with predictions
        """
        with tracer.start_as_current_span("predict_churn_risk"):
            if self.current_version is None:
                self.current_version = "latest"
            
            # Load model
            model, scaler, metadata = self.pipeline.load_model(
                self.model_id,
                self.current_version
            )
            
            # Extract features
            features_df = self.extract_features(session)
            
            if user_ids:
                features_df = features_df[features_df["user_id"].isin(user_ids)]
            
            # Preprocess
            feature_cols = metadata.features
            X = features_df[feature_cols].values.astype(np.float32)
            X_scaled = scaler.transform(X)
            
            # Predict
            churn_proba = model.predict_proba(X_scaled)[:, 1]
            
            # Create results
            results = features_df[["user_id"]].copy()
            results["churn_risk"] = churn_proba
            results["churn_risk_category"] = pd.cut(
                churn_proba,
                bins=[0, 0.3, 0.6, 1.0],
                labels=["low", "medium", "high"]
            )
            results = results.sort_values("churn_risk", ascending=False)
            
            logger.info(f"Predicted churn for {len(results)} users")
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
        churn_model = ChurnModel(pipeline)
        
        version, metrics = churn_model.train(session)
        logger.info(f"Model trained and saved as version {version}")
        
        # Make predictions
        predictions = churn_model.predict_churn_risk(session)
        high_risk = predictions[predictions["churn_risk_category"] == "high"]
        logger.info(f"High churn risk users: {len(high_risk)}")
    
    finally:
        session.close()


if __name__ == "__main__":
    main()
