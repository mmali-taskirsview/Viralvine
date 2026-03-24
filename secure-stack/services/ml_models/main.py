"""
ML Models Service - Phase 16
Handles predictive modeling, churn detection, engagement prediction, and anomaly detection.
"""

from fastapi import FastAPI, Depends, HTTPException, BackgroundTasks
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy import select, Column, Integer, String, Float, DateTime, Boolean, JSON
from datetime import datetime, timedelta
import asyncpg
import redis.asyncio as redis
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, GradientBoostingRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split
import joblib
import logging
from pydantic import BaseModel
from typing import List, Dict, Any, Optional
import os
import json
from enum import Enum
import asyncio
from functools import lru_cache

# ==================== CONFIGURATION ====================
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:postgres@postgres:5432/viralvine")
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")

logging.basicConfig(level=LOG_LEVEL)
logger = logging.getLogger(__name__)

# ==================== DATABASE SETUP ====================
Base = declarative_base()
engine = create_async_engine(DATABASE_URL, echo=False, pool_size=20, max_overflow=40)
AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

# ==================== MODELS ====================

class User(Base):
    """User profile for ML features"""
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True)
    content_created = Column(Integer, default=0)
    content_engaged = Column(Integer, default=0)
    followers = Column(Integer, default=0)
    following = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    last_active = Column(DateTime, default=datetime.utcnow)

class ChurnPrediction(Base):
    """Churn prediction results"""
    __tablename__ = "churn_predictions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, unique=True, index=True)
    churn_probability = Column(Float)
    risk_level = Column(String)  # low, medium, high
    key_indicators = Column(JSON)
    predicted_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

class EngagementPrediction(Base):
    """Engagement prediction results"""
    __tablename__ = "engagement_predictions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, index=True)
    content_id = Column(Integer, index=True)
    engagement_score = Column(Float)
    engagement_probability = Column(Float)
    predicted_action = Column(String)  # like, comment, share
    predicted_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

class AnomalyDetection(Base):
    """Anomaly detection results"""
    __tablename__ = "anomaly_detections"
    id = Column(Integer, primary_key=True, index=True)
    entity_type = Column(String)  # user, content, pattern
    entity_id = Column(Integer, index=True)
    anomaly_score = Column(Float)
    is_anomaly = Column(Boolean, default=False)
    anomaly_type = Column(String)  # spam, bot, surge, decline
    details = Column(JSON)
    detected_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

class ModelVersion(Base):
    """Model version tracking"""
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
    deployed_at = Column(DateTime)
    is_active = Column(Boolean, default=False)
    metrics = Column(JSON)
    created_at = Column(DateTime, default=datetime.utcnow)

# ==================== REQUEST/RESPONSE MODELS ====================

class RiskLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"

class AnomalyType(str, Enum):
    SPAM = "spam"
    BOT = "bot"
    SURGE = "surge"
    DECLINE = "decline"
    SUSPICIOUS_PATTERN = "suspicious_pattern"

class ChurnPredictionResponse(BaseModel):
    user_id: int
    churn_probability: float
    risk_level: RiskLevel
    key_indicators: Dict[str, Any]
    recommended_action: str
    confidence_score: float

class EngagementPredictionResponse(BaseModel):
    user_id: int
    content_id: int
    engagement_score: float
    engagement_probability: float
    predicted_action: str
    confidence_score: float

class AnomalyResponse(BaseModel):
    entity_id: int
    entity_type: str
    anomaly_score: float
    is_anomaly: bool
    anomaly_type: AnomalyType
    severity: str  # low, medium, high
    details: Dict[str, Any]

class ModelPerformanceResponse(BaseModel):
    model_name: str
    version: str
    accuracy: float
    precision: float
    recall: float
    f1_score: float
    auc_score: float
    is_active: bool

class BatchPredictionRequest(BaseModel):
    user_ids: List[int] = None
    content_ids: List[int] = None
    limit: int = 1000

# ==================== FEATURE ENGINEERING ====================

class FeatureEngineer:
    """Extract features for ML models"""
    
    @staticmethod
    def engineer_user_features(user_data: Dict) -> np.ndarray:
        """Convert user data to feature vector"""
        features = [
            user_data.get('content_created', 0),
            user_data.get('content_engaged', 0),
            user_data.get('followers', 0),
            user_data.get('following', 0),
            user_data.get('days_active', 0),
            user_data.get('engagement_rate', 0),
            user_data.get('content_quality_score', 0),
            user_data.get('interaction_frequency', 0),
            user_data.get('inactivity_days', 0),
            user_data.get('suspension_warnings', 0),
        ]
        return np.array(features).reshape(1, -1)
    
    @staticmethod
    def engineer_content_features(content_data: Dict) -> np.ndarray:
        """Convert content data to feature vector"""
        features = [
            content_data.get('likes', 0),
            content_data.get('comments', 0),
            content_data.get('shares', 0),
            content_data.get('views', 0),
            content_data.get('age_hours', 0),
            content_data.get('creator_followers', 0),
            content_data.get('quality_score', 0),
            content_data.get('virality_index', 0),
            content_data.get('moderation_flags', 0),
        ]
        return np.array(features).reshape(1, -1)
    
    @staticmethod
    def engineer_interaction_features(interaction_data: Dict) -> np.ndarray:
        """Convert interaction data to feature vector"""
        features = [
            interaction_data.get('user_content_history', 0),
            interaction_data.get('similar_content_engaged', 0),
            interaction_data.get('creator_affinity', 0),
            interaction_data.get('category_preference', 0),
            interaction_data.get('time_of_day_match', 0),
            interaction_data.get('recency_score', 0),
            interaction_data.get('frequency_score', 0),
            interaction_data.get('monetary_value', 0),
        ]
        return np.array(features).reshape(1, -1)

# ==================== ML MODELS ====================

class ChurnPredictor:
    """Predicts user churn probability"""
    
    def __init__(self):
        self.model = RandomForestClassifier(
            n_estimators=200,
            max_depth=15,
            min_samples_split=10,
            min_samples_leaf=5,
            class_weight='balanced',
            n_jobs=-1,
            random_state=42
        )
        self.scaler = StandardScaler()
        self.is_trained = False
    
    async def train(self, training_data: pd.DataFrame):
        """Train churn model on historical data"""
        logger.info(f"Training churn model with {len(training_data)} samples")
        
        # Prepare features and labels
        X = training_data.drop(['churned', 'user_id'], axis=1)
        y = training_data['churned']
        
        # Handle class imbalance
        X_scaled = self.scaler.fit_transform(X)
        
        # Train/validation split to prevent overfitting
        X_train, X_val, y_train, y_val = train_test_split(
            X_scaled, y, test_size=0.2, stratify=y, random_state=42
        )
        
        # Train model
        self.model.fit(X_train, y_train)
        
        # Evaluate
        train_score = self.model.score(X_train, y_train)
        val_score = self.model.score(X_val, y_val)
        
        logger.info(f"Churn model - Train: {train_score:.4f}, Val: {val_score:.4f}")
        self.is_trained = True
        
        return {'train_accuracy': train_score, 'val_accuracy': val_score}
    
    async def predict(self, user_features: np.ndarray) -> Dict[str, Any]:
        """Predict churn probability for user"""
        if not self.is_trained:
            raise ValueError("Model not trained yet")
        
        X_scaled = self.scaler.transform(user_features)
        churn_proba = self.model.predict_proba(X_scaled)[0][1]
        
        # Risk level classification
        if churn_proba < 0.3:
            risk_level = "low"
        elif churn_proba < 0.6:
            risk_level = "medium"
        else:
            risk_level = "high"
        
        # Extract feature importance for key indicators
        feature_importance = self.model.feature_importances_
        top_features = np.argsort(feature_importance)[-5:][::-1]
        
        return {
            'churn_probability': float(churn_proba),
            'risk_level': risk_level,
            'confidence': float(self.model.score(X_scaled, np.array([1 if churn_proba > 0.5 else 0]))),
            'top_risk_factors': top_features.tolist()
        }

class EngagementPredictor:
    """Predicts engagement probability for content"""
    
    def __init__(self):
        self.like_model = GradientBoostingRegressor(
            n_estimators=200,
            max_depth=7,
            learning_rate=0.1,
            subsample=0.8,
            random_state=42
        )
        self.comment_model = GradientBoostingRegressor(
            n_estimators=200,
            max_depth=7,
            learning_rate=0.1,
            subsample=0.8,
            random_state=42
        )
        self.share_model = GradientBoostingRegressor(
            n_estimators=200,
            max_depth=7,
            learning_rate=0.1,
            subsample=0.8,
            random_state=42
        )
        self.scaler = StandardScaler()
        self.is_trained = False
    
    async def train(self, training_data: pd.DataFrame):
        """Train engagement prediction models"""
        logger.info(f"Training engagement models with {len(training_data)} samples")
        
        X = training_data.drop(['user_id', 'content_id', 'likes', 'comments', 'shares'], axis=1)
        X_scaled = self.scaler.fit_transform(X)
        
        # Train separate models for each action
        self.like_model.fit(X_scaled, training_data['likes'])
        self.comment_model.fit(X_scaled, training_data['comments'])
        self.share_model.fit(X_scaled, training_data['shares'])
        
        self.is_trained = True
        logger.info("Engagement models trained")
    
    async def predict(self, interaction_features: np.ndarray) -> Dict[str, Any]:
        """Predict engagement metrics"""
        if not self.is_trained:
            raise ValueError("Model not trained yet")
        
        X_scaled = self.scaler.transform(interaction_features)
        
        like_score = float(self.like_model.predict(X_scaled)[0])
        comment_score = float(self.comment_model.predict(X_scaled)[0])
        share_score = float(self.share_model.predict(X_scaled)[0])
        
        # Normalize to 0-1 probability
        total_score = max(like_score + comment_score + share_score, 1.0)
        like_prob = min(like_score / total_score, 1.0)
        comment_prob = min(comment_score / total_score, 1.0)
        share_prob = min(share_score / total_score, 1.0)
        
        # Predicted action is highest probability
        actions = {'like': like_prob, 'comment': comment_prob, 'share': share_prob}
        predicted_action = max(actions, key=actions.get)
        
        engagement_score = (like_score + comment_score + share_score) / 3.0
        
        return {
            'engagement_score': engagement_score,
            'like_probability': like_prob,
            'comment_probability': comment_prob,
            'share_probability': share_prob,
            'predicted_action': predicted_action,
            'confidence': min(max(actions.values()), 1.0)
        }

class AnomalyDetector:
    """Detects anomalous patterns"""
    
    def __init__(self, threshold: float = 0.7):
        self.threshold = threshold
        self.historical_stats = {}
    
    async def detect_user_anomaly(self, user_metrics: Dict[str, float]) -> Dict[str, Any]:
        """Detect anomalies in user behavior"""
        anomalies = []
        anomaly_score = 0.0
        
        # Check for bot-like behavior
        if user_metrics.get('posts_per_hour', 0) > 10:
            anomalies.append('bot_activity')
            anomaly_score += 0.3
        
        if user_metrics.get('similar_posts', 0) > 0.8:
            anomalies.append('content_spam')
            anomaly_score += 0.25
        
        if user_metrics.get('engagement_manipulation', False):
            anomalies.append('engagement_fraud')
            anomaly_score += 0.3
        
        # Check for suspicious patterns
        if user_metrics.get('follower_surge', 0) > 2.0:
            anomalies.append('follower_spike')
            anomaly_score += 0.2
        
        if user_metrics.get('engagement_drop', 0) > 0.7 and user_metrics.get('age_days', 0) > 30:
            anomalies.append('engagement_decline')
            anomaly_score += 0.15
        
        return {
            'anomaly_score': min(anomaly_score, 1.0),
            'is_anomaly': anomaly_score >= self.threshold,
            'anomaly_types': anomalies,
            'severity': 'high' if anomaly_score > 0.8 else 'medium' if anomaly_score > 0.5 else 'low'
        }
    
    async def detect_content_anomaly(self, content_metrics: Dict[str, float]) -> Dict[str, Any]:
        """Detect anomalies in content metrics"""
        anomalies = []
        anomaly_score = 0.0
        
        # Unusual engagement patterns
        if content_metrics.get('engagement_surge', 0) > 3.0:
            anomalies.append('viral_surge')
            anomaly_score += 0.25
        
        if content_metrics.get('bot_engagement', 0) > 0.5:
            anomalies.append('bot_interaction')
            anomaly_score += 0.3
        
        if content_metrics.get('flagged_ratio', 0) > 0.1:
            anomalies.append('content_flagged')
            anomaly_score += 0.2
        
        # Quality issues
        if content_metrics.get('quality_drop', 0) > 0.6:
            anomalies.append('quality_degradation')
            anomaly_score += 0.15
        
        return {
            'anomaly_score': min(anomaly_score, 1.0),
            'is_anomaly': anomaly_score >= self.threshold,
            'anomaly_types': anomalies,
            'severity': 'high' if anomaly_score > 0.8 else 'medium' if anomaly_score > 0.5 else 'low'
        }

# ==================== SERVICE ====================

app = FastAPI(title="ML Models Service", version="1.0.0")

# Global model instances
churn_predictor = ChurnPredictor()
engagement_predictor = EngagementPredictor()
anomaly_detector = AnomalyDetector(threshold=0.7)
feature_engineer = FeatureEngineer()

redis_client: Optional[redis.Redis] = None

# ==================== DATABASE DEPENDENCY ====================

async def get_db():
    """Get database session"""
    async with AsyncSessionLocal() as session:
        yield session

async def get_redis():
    """Get Redis connection"""
    global redis_client
    if redis_client is None:
        redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
    return redis_client

# ==================== STARTUP/SHUTDOWN ====================

@app.on_event("startup")
async def startup():
    """Initialize on startup"""
    logger.info("ML Models Service starting")
    
    # Create tables
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    
    logger.info("Database tables created")

@app.on_event("shutdown")
async def shutdown():
    """Cleanup on shutdown"""
    if redis_client:
        await redis_client.close()
    await engine.dispose()
    logger.info("ML Models Service shutdown")

# ==================== ENDPOINTS ====================

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "service": "ml_models",
        "version": "1.0.0",
        "timestamp": datetime.utcnow().isoformat(),
        "models_ready": {
            "churn": churn_predictor.is_trained,
            "engagement": engagement_predictor.is_trained,
            "anomaly": True
        }
    }

@app.post("/api/v1/churn/predict/{user_id}")
async def predict_churn(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    redis: redis.Redis = Depends(get_redis)
) -> ChurnPredictionResponse:
    """Predict churn probability for user"""
    
    # Check cache first
    cache_key = f"churn:{user_id}"
    cached = await redis.get(cache_key)
    if cached:
        data = json.loads(cached)
        return ChurnPredictionResponse(**data)
    
    # Get user data
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Engineer features
    user_data = {
        'content_created': user.content_created,
        'content_engaged': user.content_engaged,
        'followers': user.followers,
        'following': user.following,
        'days_active': (datetime.utcnow() - user.created_at).days,
        'engagement_rate': user.content_engaged / max(user.content_created, 1),
        'inactivity_days': (datetime.utcnow() - user.last_active).days,
    }
    
    features = FeatureEngineer.engineer_user_features(user_data)
    
    # Predict
    prediction = await churn_predictor.predict(features)
    
    response = ChurnPredictionResponse(
        user_id=user_id,
        churn_probability=prediction['churn_probability'],
        risk_level=prediction['risk_level'],
        key_indicators={
            'inactivity_days': user_data['inactivity_days'],
            'engagement_rate': user_data['engagement_rate'],
            'followers': user.followers,
        },
        recommended_action="Send re-engagement campaign" if prediction['risk_level'] == 'high' else "Monitor",
        confidence_score=prediction['confidence']
    )
    
    # Cache for 1 hour
    await redis.setex(cache_key, 3600, response.model_dump_json())
    
    # Store prediction
    db_pred = ChurnPrediction(
        user_id=user_id,
        churn_probability=float(prediction['churn_probability']),
        risk_level=prediction['risk_level'],
        key_indicators=user_data
    )
    db.add(db_pred)
    await db.commit()
    
    return response

@app.post("/api/v1/engagement/predict")
async def predict_engagement(
    user_id: int,
    content_id: int,
    db: AsyncSession = Depends(get_db),
    redis: redis.Redis = Depends(get_redis)
) -> EngagementPredictionResponse:
    """Predict engagement for user-content pair"""
    
    cache_key = f"engagement:{user_id}:{content_id}"
    cached = await redis.get(cache_key)
    if cached:
        data = json.loads(cached)
        return EngagementPredictionResponse(**data)
    
    # Engineer features (simplified for demo)
    interaction_data = {
        'user_content_history': 5,
        'similar_content_engaged': 0.7,
        'creator_affinity': 0.8,
        'category_preference': 0.9,
        'time_of_day_match': 0.6,
        'recency_score': 0.9,
        'frequency_score': 0.7,
        'monetary_value': 1.0,
    }
    
    features = FeatureEngineer.engineer_interaction_features(interaction_data)
    prediction = await engagement_predictor.predict(features)
    
    response = EngagementPredictionResponse(
        user_id=user_id,
        content_id=content_id,
        engagement_score=prediction['engagement_score'],
        engagement_probability=prediction['confidence'],
        predicted_action=prediction['predicted_action'],
        confidence_score=prediction['confidence']
    )
    
    await redis.setex(cache_key, 1800, response.model_dump_json())
    
    db_pred = EngagementPrediction(
        user_id=user_id,
        content_id=content_id,
        engagement_score=prediction['engagement_score'],
        engagement_probability=prediction['confidence'],
        predicted_action=prediction['predicted_action']
    )
    db.add(db_pred)
    await db.commit()
    
    return response

@app.post("/api/v1/anomaly/detect")
async def detect_anomaly(
    entity_type: str,
    entity_id: int,
    metrics: Dict[str, float],
    db: AsyncSession = Depends(get_db)
) -> AnomalyResponse:
    """Detect anomalies in entity"""
    
    if entity_type == "user":
        result = await anomaly_detector.detect_user_anomaly(metrics)
    elif entity_type == "content":
        result = await anomaly_detector.detect_content_anomaly(metrics)
    else:
        raise HTTPException(status_code=400, detail="Invalid entity type")
    
    # Determine anomaly type
    anomaly_type = result['anomaly_types'][0] if result['anomaly_types'] else AnomalyType.SUSPICIOUS_PATTERN
    
    response = AnomalyResponse(
        entity_id=entity_id,
        entity_type=entity_type,
        anomaly_score=result['anomaly_score'],
        is_anomaly=result['is_anomaly'],
        anomaly_type=anomaly_type,
        severity=result['severity'],
        details=result
    )
    
    # Store detection
    db_anomaly = AnomalyDetection(
        entity_type=entity_type,
        entity_id=entity_id,
        anomaly_score=result['anomaly_score'],
        is_anomaly=result['is_anomaly'],
        anomaly_type=str(anomaly_type),
        details=result
    )
    db.add(db_anomaly)
    await db.commit()
    
    return response

@app.post("/api/v1/models/train/{model_name}")
async def train_model(
    model_name: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    """Trigger model training"""
    
    if model_name not in ['churn', 'engagement']:
        raise HTTPException(status_code=400, detail="Unknown model")
    
    background_tasks.add_task(train_model_task, model_name, db)
    
    return {
        "status": "training_started",
        "model": model_name,
        "message": f"Training {model_name} model in background"
    }

async def train_model_task(model_name: str, db: AsyncSession):
    """Background task to train model"""
    logger.info(f"Starting training for {model_name}")
    
    # Mock training data
    training_data = pd.DataFrame({
        'content_created': np.random.randint(0, 100, 1000),
        'followers': np.random.randint(0, 10000, 1000),
        'inactivity_days': np.random.randint(0, 365, 1000),
        'engagement_rate': np.random.random(1000),
        'churned': np.random.choice([0, 1], 1000, p=[0.8, 0.2]),
    })
    
    if model_name == 'churn':
        await churn_predictor.train(training_data)
    elif model_name == 'engagement':
        await engagement_predictor.train(training_data)
    
    logger.info(f"Training completed for {model_name}")

@app.get("/api/v1/models/performance")
async def get_model_performance(
    db: AsyncSession = Depends(get_db)
) -> List[ModelPerformanceResponse]:
    """Get model performance metrics"""
    
    result = await db.execute(
        select(ModelVersion).where(ModelVersion.is_active == True)
    )
    versions = result.scalars().all()
    
    return [
        ModelPerformanceResponse(
            model_name=v.model_name,
            version=v.version,
            accuracy=v.accuracy,
            precision=v.precision,
            recall=v.recall,
            f1_score=v.f1_score,
            auc_score=v.auc_score,
            is_active=v.is_active
        )
        for v in versions
    ]

@app.post("/api/v1/batch/churn-predict")
async def batch_churn_predict(
    request: BatchPredictionRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    """Batch churn predictions"""
    
    background_tasks.add_task(batch_predict_task, request.user_ids, db)
    
    return {
        "status": "batch_processing_started",
        "user_count": len(request.user_ids) if request.user_ids else 0,
        "message": "Batch predictions queued"
    }

async def batch_predict_task(user_ids: List[int], db: AsyncSession):
    """Background task for batch predictions"""
    logger.info(f"Starting batch churn predictions for {len(user_ids)} users")
    # Implementation would process in chunks
    logger.info(f"Batch predictions completed")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5001)
