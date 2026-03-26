"""
Model Serving API
FastAPI service for model predictions and inference
"""

import os
import logging
import time
from datetime import datetime
from typing import Dict, Any, List, Optional

from fastapi import FastAPI, HTTPException, Header, BackgroundTasks
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import sqlalchemy as sa
from sqlalchemy.orm import sessionmaker
from sqlalchemy import create_engine
import redis
from prometheus_client import generate_latest, CONTENT_TYPE_LATEST
from fastapi.responses import Response
from opentelemetry import trace

from .core import MLPipeline, tracer
from .churn_model import ChurnModel
from .anomaly_model import AnomalyDetector
from .engagement_model import EngagementModel
from .monitoring import PredictionMonitor

# Configure logging
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger(__name__)

# Initialize FastAPI
app = FastAPI(
    title="ML Model Serving API",
    description="Production ML models for ViralVine platform",
    version="1.0.0"
)

# Database / cache setup
# NOTE: Defaults are docker-compose friendly; in Kubernetes we set these via Secret.
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://viralvine:password@postgres:5432/viralvine",
)
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")

# Keep probe requests fast: if dependencies are down, health should still respond quickly.
engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    connect_args={"connect_timeout": int(os.getenv("DB_CONNECT_TIMEOUT", "2"))},
)
SessionLocal = sessionmaker(bind=engine)

# ML Pipeline
pipeline = MLPipeline(DATABASE_URL, redis_url=REDIS_URL)
redis_client = redis.from_url(
    REDIS_URL,
    socket_connect_timeout=float(os.getenv("REDIS_CONNECT_TIMEOUT", "1")),
    socket_timeout=float(os.getenv("REDIS_SOCKET_TIMEOUT", "1")),
)
prediction_monitor = PredictionMonitor(REDIS_URL)

# Models
churn_model = ChurnModel(pipeline)
anomaly_detector = AnomalyDetector(pipeline)
engagement_model = EngagementModel(pipeline)


# Pydantic models
class PredictionRequest(BaseModel):
    """Base prediction request"""
    user_ids: Optional[List[str]] = None
    include_top_k: Optional[int] = None


class ChurnPredictionResponse(BaseModel):
    """Churn prediction response"""
    user_id: str
    churn_risk: float
    churn_category: str
    recommendation: str


class AnomalyPredictionResponse(BaseModel):
    """Anomaly detection response"""
    user_id: str
    anomaly_score: float
    is_anomalous: bool
    risk_level: str
    recommendation: str


class EngagementPredictionResponse(BaseModel):
    """Engagement prediction response"""
    user_id: str
    predicted_engagement: float
    engagement_level: str
    recommendation: str


class HealthResponse(BaseModel):
    """Health check response"""
    status: str
    timestamp: str
    models: Dict[str, Dict[str, Any]]
    database: str
    cache: str


@app.get("/metrics", include_in_schema=False)
async def metrics_endpoint():
    """Prometheus scrape endpoint"""
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


# Lightweight probe endpoints for Kubernetes. These should not depend on
# external systems, otherwise transient infra issues can cause unnecessary restarts.
@app.get("/live")
async def live_check():
    return {"status": "alive", "timestamp": datetime.utcnow().isoformat()}


@app.get("/ready")
async def readiness_check():
    return {"status": "ready", "timestamp": datetime.utcnow().isoformat()}


# Health check endpoint
@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Check service health"""
    with tracer.start_as_current_span("health_check"):
        try:
            # Check database
            with engine.connect() as conn:
                result = conn.execute(sa.text("SELECT 1"))
                db_status = "healthy" if result else "unhealthy"
        except Exception as e:
            logger.error(f"Database health check failed: {e}")
            db_status = "unhealthy"
        
        try:
            # Check cache
            redis_client.ping()
            cache_status = "healthy"
        except Exception as e:
            logger.error(f"Cache health check failed: {e}")
            cache_status = "unhealthy"
        
        return HealthResponse(
            status="healthy",
            timestamp=datetime.utcnow().isoformat(),
            models={
                "churn_prediction": {
                    "version": churn_model.current_version or "not_loaded",
                    "status": "ready"
                },
                "anomaly_detection": {
                    "version": anomaly_detector.current_version or "not_loaded",
                    "status": "ready"
                },
                "engagement_prediction": {
                    "version": engagement_model.current_version or "not_loaded",
                    "status": "ready"
                }
            },
            database=db_status,
            cache=cache_status
        )


# Churn prediction endpoints
@app.post("/api/v1/predict/churn", response_model=List[ChurnPredictionResponse])
async def predict_churn(
    request: PredictionRequest,
    authorization: str = Header(None)
):
    """
    Predict user churn risk
    
    Args:
        request: Prediction request with optional user_ids
        authorization: JWT token
        
    Returns:
        List of churn predictions
    """
    with tracer.start_as_current_span("predict_churn_api"):
        if not authorization:
            raise HTTPException(status_code=401, detail="Unauthorized")

        session = None
        started_at = time.perf_counter()
        try:
            session = SessionLocal()
            _t0 = time.perf_counter()
            predictions = churn_model.predict_churn_risk(session, request.user_ids)
            _latency_ms = (time.perf_counter() - _t0) * 1000
            
            results = []
            _per_user_latency = _latency_ms / max(len(predictions), 1)
            for _, row in predictions.iterrows():
                if request.include_top_k and len(results) >= request.include_top_k:
                    break
                
                risk = row["churn_risk"]
                category = row["churn_risk_category"]
                
                if risk > 0.7:
                    recommendation = "High priority for re-engagement campaigns"
                elif risk > 0.4:
                    recommendation = "Consider special offers or content recommendations"
                else:
                    recommendation = "Monitor for changes in engagement patterns"
                
                results.append(ChurnPredictionResponse(
                    user_id=str(row["user_id"]),
                    churn_risk=float(risk),
                    churn_category=str(category),
                    recommendation=recommendation
                ))
                prediction_monitor.record_prediction(
                    "churn_prediction",
                    prediction=float(risk),
                    confidence=float(risk),
                    latency_ms=_per_user_latency,
                    user_id=str(row["user_id"])
                )
            
            logger.info(f"Returned {len(results)} churn predictions")
            return results
        
        except Exception as e:
            logger.error(f"Churn prediction failed: {e}")
            prediction_monitor.record_prediction(
                "churn_prediction",
                prediction="error",
                latency_ms=(time.perf_counter() - started_at) * 1000,
                error=str(e)
            )
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            if session is not None:
                session.close()


# Anomaly detection endpoints
@app.post("/api/v1/predict/anomalies", response_model=List[AnomalyPredictionResponse])
async def predict_anomalies(
    request: PredictionRequest,
    authorization: str = Header(None)
):
    """
    Detect anomalous users
    
    Args:
        request: Prediction request
        authorization: JWT token
        
    Returns:
        List of anomaly predictions
    """
    with tracer.start_as_current_span("predict_anomalies_api"):
        if not authorization:
            raise HTTPException(status_code=401, detail="Unauthorized")

        session = None
        started_at = time.perf_counter()
        try:
            session = SessionLocal()
            _t0 = time.perf_counter()
            predictions = anomaly_detector.detect_anomalies(session, score_threshold=0.4)
            _latency_ms = (time.perf_counter() - _t0) * 1000
            
            results = []
            _per_user_latency = _latency_ms / max(len(predictions), 1)
            for _, row in predictions.iterrows():
                if request.include_top_k and len(results) >= request.include_top_k:
                    break
                
                score = row["anomaly_score"]
                risk = row["risk_level"]
                
                if score > 0.8:
                    recommendation = "Immediate review required - potential bot/spam"
                elif score > 0.5:
                    recommendation = "Flag for manual review"
                else:
                    recommendation = "Continue monitoring"
                
                results.append(AnomalyPredictionResponse(
                    user_id=str(row["user_id"]),
                    anomaly_score=float(score),
                    is_anomalous=bool(row["is_anomalous"]),
                    risk_level=str(risk),
                    recommendation=recommendation
                ))
                prediction_monitor.record_prediction(
                    "anomaly_detection",
                    prediction=float(score),
                    confidence=float(score),
                    latency_ms=_per_user_latency,
                    user_id=str(row["user_id"])
                )
            
            logger.info(f"Returned {len(results)} anomaly predictions")
            return results
        
        except Exception as e:
            logger.error(f"Anomaly detection failed: {e}")
            prediction_monitor.record_prediction(
                "anomaly_detection",
                prediction="error",
                latency_ms=(time.perf_counter() - started_at) * 1000,
                error=str(e)
            )
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            if session is not None:
                session.close()


# Engagement prediction endpoints
@app.post("/api/v1/predict/engagement", response_model=List[EngagementPredictionResponse])
async def predict_engagement(
    request: PredictionRequest,
    authorization: str = Header(None)
):
    """
    Predict user engagement levels
    
    Args:
        request: Prediction request
        authorization: JWT token
        
    Returns:
        List of engagement predictions
    """
    with tracer.start_as_current_span("predict_engagement_api"):
        if not authorization:
            raise HTTPException(status_code=401, detail="Unauthorized")

        session = None
        started_at = time.perf_counter()
        try:
            session = SessionLocal()
            return_k = request.include_top_k or 100
            _t0 = time.perf_counter()
            predictions = engagement_model.predict_engagement(
                session,
                request.user_ids,
                return_top_k=return_k
            )
            _latency_ms = (time.perf_counter() - _t0) * 1000
            
            results = []
            _per_user_latency = _latency_ms / max(len(predictions), 1)
            for _, row in predictions.iterrows():
                engagement = row["predicted_engagement"]
                level = row["engagement_level"]
                
                if level == "high":
                    recommendation = "Ideal candidates for premium features/monetization"
                elif level == "medium":
                    recommendation = "Target with content personalization"
                else:
                    recommendation = "Send re-engagement content"
                
                results.append(EngagementPredictionResponse(
                    user_id=str(row["user_id"]),
                    predicted_engagement=float(engagement),
                    engagement_level=str(level),
                    recommendation=recommendation
                ))
                prediction_monitor.record_prediction(
                    "engagement_prediction",
                    prediction=float(engagement),
                    confidence=float(engagement),
                    latency_ms=_per_user_latency,
                    user_id=str(row["user_id"])
                )
            
            logger.info(f"Returned {len(results)} engagement predictions")
            return results
        
        except Exception as e:
            logger.error(f"Engagement prediction failed: {e}")
            prediction_monitor.record_prediction(
                "engagement_prediction",
                prediction="error",
                latency_ms=(time.perf_counter() - started_at) * 1000,
                error=str(e)
            )
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            if session is not None:
                session.close()


# Multi-model endpoint
@app.post("/api/v1/predict/all")
async def predict_all(
    request: PredictionRequest,
    authorization: str = Header(None)
):
    """
    Get all predictions for users
    
    Args:
        request: Prediction request
        authorization: JWT token
        
    Returns:
        Combined predictions from all models
    """
    with tracer.start_as_current_span("predict_all_api"):
        if not authorization:
            raise HTTPException(status_code=401, detail="Unauthorized")

        session = None
        try:
            session = SessionLocal()
            
            # Get all predictions
            churn_preds = churn_model.predict_churn_risk(session, request.user_ids)
            anomaly_preds = anomaly_detector.detect_anomalies(session)
            engagement_preds = engagement_model.predict_engagement(session, request.user_ids)
            
            # Merge results
            results = []
            for user_id in set(churn_preds["user_id"]) | set(anomaly_preds["user_id"]) | set(engagement_preds["user_id"]):
                churn_row = churn_preds[churn_preds["user_id"] == user_id]
                anomaly_row = anomaly_preds[anomaly_preds["user_id"] == user_id]
                engagement_row = engagement_preds[engagement_preds["user_id"] == user_id]
                
                prediction = {
                    "user_id": str(user_id),
                    "churn": {
                        "risk": float(churn_row["churn_risk"].values[0]) if len(churn_row) > 0 else None,
                        "category": str(churn_row["churn_risk_category"].values[0]) if len(churn_row) > 0 else None
                    },
                    "anomaly": {
                        "score": float(anomaly_row["anomaly_score"].values[0]) if len(anomaly_row) > 0 else None,
                        "is_anomalous": bool(anomaly_row["is_anomalous"].values[0]) if len(anomaly_row) > 0 else None
                    },
                    "engagement": {
                        "predicted": float(engagement_row["predicted_engagement"].values[0]) if len(engagement_row) > 0 else None,
                        "level": str(engagement_row["engagement_level"].values[0]) if len(engagement_row) > 0 else None
                    }
                }
                results.append(prediction)
            
            logger.info(f"Returned combined predictions for {len(results)} users")
            return {"predictions": results, "count": len(results)}
        
        except Exception as e:
            logger.error(f"Combined prediction failed: {e}")
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            if session is not None:
                session.close()


# Training endpoints
@app.post("/api/v1/train/churn")
async def train_churn(
    background_tasks: BackgroundTasks,
    authorization: str = Header(None)
):
    """Trigger churn model retraining"""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    def train_job():
        session = None
        try:
            session = SessionLocal()
            version, metrics = churn_model.train(session)
            logger.info(f"Churn model training complete: v{version}")
        except Exception as e:
            logger.error(f"Churn training failed: {e}")
        finally:
            if session is not None:
                session.close()
    
    background_tasks.add_task(train_job)
    return {"status": "training_started", "model": "churn_prediction"}


@app.post("/api/v1/train/anomaly")
async def train_anomaly(
    background_tasks: BackgroundTasks,
    authorization: str = Header(None)
):
    """Trigger anomaly model retraining"""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    def train_job():
        session = None
        try:
            session = SessionLocal()
            version, metrics = anomaly_detector.train(session)
            logger.info(f"Anomaly model training complete: v{version}")
        except Exception as e:
            logger.error(f"Anomaly training failed: {e}")
        finally:
            if session is not None:
                session.close()
    
    background_tasks.add_task(train_job)
    return {"status": "training_started", "model": "anomaly_detection"}


@app.post("/api/v1/train/engagement")
async def train_engagement(
    background_tasks: BackgroundTasks,
    authorization: str = Header(None)
):
    """Trigger engagement model retraining"""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    def train_job():
        session = None
        try:
            session = SessionLocal()
            version, metrics = engagement_model.train(session)
            logger.info(f"Engagement model training complete: v{version}")
        except Exception as e:
            logger.error(f"Engagement training failed: {e}")
        finally:
            if session is not None:
                session.close()
    
    background_tasks.add_task(train_job)
    return {"status": "training_started", "model": "engagement_prediction"}


# Model info endpoints
@app.get("/api/v1/models/info")
async def get_models_info(authorization: str = Header(None)):
    """Get information about all models"""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    return {
        "models": [
            {
                "name": "churn_prediction",
                "version": churn_model.current_version or "not_loaded",
                "description": "Predicts user churn probability",
                "endpoint": "/api/v1/predict/churn",
                "output_type": "classification"
            },
            {
                "name": "anomaly_detection",
                "version": anomaly_detector.current_version or "not_loaded",
                "description": "Detects anomalous user behavior",
                "endpoint": "/api/v1/predict/anomalies",
                "output_type": "anomaly_detection"
            },
            {
                "name": "engagement_prediction",
                "version": engagement_model.current_version or "not_loaded",
                "description": "Predicts future engagement levels",
                "endpoint": "/api/v1/predict/engagement",
                "output_type": "regression"
            }
        ]
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5001)
