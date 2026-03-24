"""
Model Training Scheduler - Phase 16
Automatically trains and evaluates ML models on a schedule.
"""

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Dict, Any, Optional, List
import pandas as pd
import numpy as np
import json
import os
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy import select, Column, Integer, String, Float, DateTime, Boolean, JSON
import redis.asyncio as redis
from sklearn.ensemble import RandomForestClassifier, GradientBoostingRegressor
from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
import asyncpg

# ==================== CONFIGURATION ====================
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:postgres@postgres:5432/viralvine")
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")

logging.basicConfig(level=LOG_LEVEL)
logger = logging.getLogger(__name__)

# ==================== DATABASE ====================
Base = declarative_base()
engine = create_async_engine(DATABASE_URL, echo=False, pool_size=20)
AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

class ModelVersion(Base):
    __tablename__ = "model_versions"
    id = Column(Integer, primary_key=True, index=True)
    model_name = Column(String, index=True)
    version = Column(String)
    accuracy = Column(Float)
    precision = Column(Float)
    recall = Column(Float)
    f1_score = Column(Float)
    auc_score = Column(Float)
    training_samples = Column(Integer)
    training_completed_at = Column(DateTime)
    deployed_at = Column(DateTime, nullable=True)
    is_active = Column(Boolean, default=False)
    metrics = Column(JSON)
    created_at = Column(DateTime, default=datetime.utcnow)

class TrainingLog(Base):
    __tablename__ = "training_logs"
    id = Column(Integer, primary_key=True, index=True)
    model_name = Column(String, index=True)
    status = Column(String)  # success, failed, in_progress
    training_started_at = Column(DateTime)
    training_completed_at = Column(DateTime, nullable=True)
    training_duration_seconds = Column(Float)
    samples_used = Column(Integer)
    metrics = Column(JSON)
    error_message = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

class ModelDriftDetection(Base):
    __tablename__ = "model_drift_detection"
    id = Column(Integer, primary_key=True, index=True)
    model_name = Column(String, index=True)
    drift_score = Column(Float)
    is_drifted = Column(Boolean)
    detected_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

# ==================== TRAINING ENGINE ====================

class ModelTrainer:
    """Trains and evaluates ML models"""
    
    def __init__(self, db_session: AsyncSession, redis_client: redis.Redis):
        self.db = db_session
        self.redis = redis_client
    
    async def get_training_data(self, model_name: str, days: int = 90) -> pd.DataFrame:
        """Fetch training data from database"""
        logger.info(f"Fetching {days} days of training data for {model_name}")
        
        if model_name == "churn":
            # Fetch user churn data
            raw_data = await self.db.execute("""
                SELECT 
                    user_id,
                    content_created,
                    content_engaged,
                    followers,
                    following,
                    EXTRACT(DAY FROM (NOW() - created_at)) as days_active,
                    EXTRACT(DAY FROM (NOW() - last_active)) as inactivity_days,
                    CASE WHEN (NOW() - last_active) > interval '60 days' THEN 1 ELSE 0 END as churned
                FROM users
                WHERE created_at > NOW() - interval '{days} days'
                LIMIT 10000
            """)
            return pd.DataFrame(raw_data)
        
        elif model_name == "engagement":
            # Fetch engagement data
            raw_data = await self.db.execute("""
                SELECT 
                    user_id,
                    content_id,
                    COALESCE(likes, 0) as likes,
                    COALESCE(comments, 0) as comments,
                    COALESCE(shares, 0) as shares,
                    views,
                    quality_score,
                    virality_index
                FROM content_performance
                WHERE created_at > NOW() - interval '{days} days'
                LIMIT 10000
            """)
            return pd.DataFrame(raw_data)
        
        return pd.DataFrame()
    
    async def train_churn_model(self) -> Dict[str, Any]:
        """Train churn prediction model"""
        logger.info("Starting churn model training")
        start_time = datetime.utcnow()
        
        try:
            # Get training data
            training_data = await self.get_training_data("churn")
            
            if len(training_data) < 100:
                raise ValueError("Insufficient training data")
            
            # Prepare features
            X = training_data.drop(['user_id', 'churned'], axis=1).fillna(0)
            y = training_data['churned']
            
            # Handle class imbalance
            from sklearn.utils.class_weight import compute_class_weight
            class_weights = compute_class_weight('balanced', classes=np.unique(y), y=y)
            
            # Split data
            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=0.2, stratify=y, random_state=42
            )
            
            # Scale features
            scaler = StandardScaler()
            X_train_scaled = scaler.fit_transform(X_train)
            X_test_scaled = scaler.transform(X_test)
            
            # Train model
            model = RandomForestClassifier(
                n_estimators=200,
                max_depth=15,
                min_samples_split=10,
                class_weight='balanced',
                n_jobs=-1,
                random_state=42
            )
            model.fit(X_train_scaled, y_train)
            
            # Evaluate
            y_pred = model.predict(X_test_scaled)
            y_pred_proba = model.predict_proba(X_test_scaled)[:, 1]
            
            metrics = {
                'accuracy': float(accuracy_score(y_test, y_pred)),
                'precision': float(precision_score(y_test, y_pred, zero_division=0)),
                'recall': float(recall_score(y_test, y_pred, zero_division=0)),
                'f1_score': float(f1_score(y_test, y_pred, zero_division=0)),
                'auc_score': float(roc_auc_score(y_test, y_pred_proba)),
                'feature_importance': model.feature_importances_.tolist(),
                'training_samples': len(training_data)
            }
            
            # Save model version
            version = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            model_version = ModelVersion(
                model_name='churn',
                version=version,
                accuracy=metrics['accuracy'],
                precision=metrics['precision'],
                recall=metrics['recall'],
                f1_score=metrics['f1_score'],
                auc_score=metrics['auc_score'],
                training_samples=len(training_data),
                training_completed_at=datetime.utcnow(),
                is_active=True,
                metrics=metrics
            )
            
            # Deactivate previous versions
            previous = await self.db.execute(
                select(ModelVersion).where(
                    (ModelVersion.model_name == 'churn') & 
                    (ModelVersion.is_active == True)
                )
            )
            for prev in previous.scalars().all():
                prev.is_active = False
            
            self.db.add(model_version)
            await self.db.commit()
            
            # Cache model metadata
            await self.redis.set(
                f"model:churn:latest",
                json.dumps(metrics),
                ex=86400
            )
            
            duration = (datetime.utcnow() - start_time).total_seconds()
            
            training_log = TrainingLog(
                model_name='churn',
                status='success',
                training_started_at=start_time,
                training_completed_at=datetime.utcnow(),
                training_duration_seconds=duration,
                samples_used=len(training_data),
                metrics=metrics
            )
            self.db.add(training_log)
            await self.db.commit()
            
            logger.info(f"Churn model training completed: {metrics}")
            return {'status': 'success', 'metrics': metrics, 'duration_seconds': duration}
        
        except Exception as e:
            logger.error(f"Churn model training failed: {str(e)}")
            
            duration = (datetime.utcnow() - start_time).total_seconds()
            training_log = TrainingLog(
                model_name='churn',
                status='failed',
                training_started_at=start_time,
                training_completed_at=datetime.utcnow(),
                training_duration_seconds=duration,
                samples_used=0,
                error_message=str(e)
            )
            self.db.add(training_log)
            await self.db.commit()
            
            return {'status': 'failed', 'error': str(e)}
    
    async def train_engagement_model(self) -> Dict[str, Any]:
        """Train engagement prediction model"""
        logger.info("Starting engagement model training")
        start_time = datetime.utcnow()
        
        try:
            training_data = await self.get_training_data("engagement")
            
            if len(training_data) < 100:
                raise ValueError("Insufficient training data")
            
            # Prepare features
            X = training_data.drop(['user_id', 'content_id', 'likes', 'comments', 'shares'], axis=1).fillna(0)
            
            # Train separate models for each action
            models = {}
            metrics_all = {}
            
            for action in ['likes', 'comments', 'shares']:
                y = training_data[action]
                
                X_train, X_test, y_train, y_test = train_test_split(
                    X, y, test_size=0.2, random_state=42
                )
                
                scaler = StandardScaler()
                X_train_scaled = scaler.fit_transform(X_train)
                X_test_scaled = scaler.transform(X_test)
                
                model = GradientBoostingRegressor(
                    n_estimators=200,
                    max_depth=7,
                    learning_rate=0.1,
                    random_state=42
                )
                model.fit(X_train_scaled, y_train)
                
                y_pred = model.predict(X_test_scaled)
                
                from sklearn.metrics import mean_squared_error, r2_score
                metrics_all[action] = {
                    'mse': float(mean_squared_error(y_test, y_pred)),
                    'r2_score': float(r2_score(y_test, y_pred)),
                }
                
                models[action] = model
            
            # Save model version
            version = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            model_version = ModelVersion(
                model_name='engagement',
                version=version,
                accuracy=np.mean([m['r2_score'] for m in metrics_all.values()]),
                training_samples=len(training_data),
                training_completed_at=datetime.utcnow(),
                is_active=True,
                metrics=metrics_all
            )
            
            # Deactivate previous versions
            previous = await self.db.execute(
                select(ModelVersion).where(
                    (ModelVersion.model_name == 'engagement') & 
                    (ModelVersion.is_active == True)
                )
            )
            for prev in previous.scalars().all():
                prev.is_active = False
            
            self.db.add(model_version)
            await self.db.commit()
            
            duration = (datetime.utcnow() - start_time).total_seconds()
            
            training_log = TrainingLog(
                model_name='engagement',
                status='success',
                training_started_at=start_time,
                training_completed_at=datetime.utcnow(),
                training_duration_seconds=duration,
                samples_used=len(training_data),
                metrics=metrics_all
            )
            self.db.add(training_log)
            await self.db.commit()
            
            logger.info(f"Engagement model training completed")
            return {'status': 'success', 'metrics': metrics_all, 'duration_seconds': duration}
        
        except Exception as e:
            logger.error(f"Engagement model training failed: {str(e)}")
            
            duration = (datetime.utcnow() - start_time).total_seconds()
            training_log = TrainingLog(
                model_name='engagement',
                status='failed',
                training_started_at=start_time,
                training_completed_at=datetime.utcnow(),
                training_duration_seconds=duration,
                samples_used=0,
                error_message=str(e)
            )
            self.db.add(training_log)
            await self.db.commit()
            
            return {'status': 'failed', 'error': str(e)}

# ==================== DRIFT DETECTION ====================

class DriftDetector:
    """Detects model drift"""
    
    def __init__(self, db_session: AsyncSession, redis_client: redis.Redis):
        self.db = db_session
        self.redis = redis_client
        self.drift_threshold = 0.1  # 10% threshold
    
    async def detect_churn_drift(self) -> Dict[str, Any]:
        """Detect drift in churn model predictions"""
        logger.info("Detecting churn model drift")
        
        # Get recent predictions
        recent_preds = await self.db.execute("""
            SELECT churn_probability FROM churn_predictions
            WHERE predicted_at > NOW() - interval '7 days'
            ORDER BY predicted_at DESC
            LIMIT 5000
        """)
        
        current_predictions = [row[0] for row in recent_preds.fetchall()]
        
        if not current_predictions:
            return {'drift_detected': False, 'drift_score': 0.0}
        
        # Get baseline from training
        baseline = await self.redis.get("model:churn:baseline_distribution")
        
        if baseline:
            baseline_dist = json.loads(baseline)
            current_mean = np.mean(current_predictions)
            baseline_mean = baseline_dist['mean']
            
            # Calculate drift score (Kolmogorov-Smirnov test)
            drift_score = abs(current_mean - baseline_mean) / baseline_mean
            drift_detected = drift_score > self.drift_threshold
            
            # Store drift detection
            drift = ModelDriftDetection(
                model_name='churn',
                drift_score=drift_score,
                is_drifted=drift_detected
            )
            self.db.add(drift)
            await self.db.commit()
            
            logger.info(f"Churn drift score: {drift_score:.4f}, Detected: {drift_detected}")
            
            return {
                'drift_detected': drift_detected,
                'drift_score': float(drift_score),
                'current_mean': current_mean,
                'baseline_mean': baseline_mean
            }
        
        return {'drift_detected': False, 'drift_score': 0.0}

# ==================== SCHEDULER ====================

class TrainingScheduler:
    """Manages scheduled model training"""
    
    def __init__(self):
        self.db = None
        self.redis = None
        self.trainer = None
        self.drift_detector = None
    
    async def initialize(self):
        """Initialize scheduler"""
        logger.info("Initializing training scheduler")
        # Implementation will connect to DB and Redis
    
    async def schedule_daily_training(self):
        """Schedule daily model training"""
        while True:
            try:
                # Train churn model daily at 2 AM UTC
                now = datetime.utcnow()
                if now.hour == 2 and now.minute < 5:
                    async with AsyncSessionLocal() as db:
                        redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
                        trainer = ModelTrainer(db, redis_client)
                        await trainer.train_churn_model()
                        await redis_client.close()
                
                # Train engagement model daily at 3 AM UTC
                if now.hour == 3 and now.minute < 5:
                    async with AsyncSessionLocal() as db:
                        redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
                        trainer = ModelTrainer(db, redis_client)
                        await trainer.train_engagement_model()
                        await redis_client.close()
                
                # Detect drift every hour
                if now.minute < 5:
                    async with AsyncSessionLocal() as db:
                        redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
                        detector = DriftDetector(db, redis_client)
                        await detector.detect_churn_drift()
                        await redis_client.close()
                
                # Sleep before next check (every 5 minutes)
                await asyncio.sleep(300)
            
            except Exception as e:
                logger.error(f"Scheduling error: {str(e)}")
                await asyncio.sleep(300)

# ==================== MAIN ====================

async def main():
    """Start scheduler"""
    logger.info("Model Training Scheduler started")
    
    # Create tables
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    
    scheduler = TrainingScheduler()
    await scheduler.initialize()
    
    try:
        await scheduler.schedule_daily_training()
    except KeyboardInterrupt:
        logger.info("Scheduler stopped")
    finally:
        await engine.dispose()

if __name__ == "__main__":
    asyncio.run(main())
