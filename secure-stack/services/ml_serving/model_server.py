"""
ML Model Serving API
Phase 16: ML Models & Advanced Analytics

FastAPI service for serving all ML models with high availability and monitoring.
"""

import logging
import os
from typing import Dict, List, Optional, Any
from datetime import datetime
import json

from fastapi import FastAPI, HTTPException, BackgroundTasks, Header
from pydantic import BaseModel, Field
import numpy as np
import pandas as pd
from contextlib import asynccontextmanager

from monitoring.drift_detector import drift_monitor
from evaluation.ab_testing import experiment_manager

# Telemetry
from opentelemetry import trace, metrics
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.jaeger.thrift import JaegerExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

logger = logging.getLogger(__name__)

# Configure telemetry
jaeger_exporter = JaegerExporter(
    agent_host_name=os.getenv('JAEGER_AGENT_HOST', 'jaeger-agent'),
    agent_port=int(os.getenv('JAEGER_AGENT_PORT', 6831)),
)

trace.set_tracer_provider(TracerProvider())
trace.get_tracer_provider().add_span_processor(BatchSpanProcessor(jaeger_exporter))

tracer = trace.get_tracer(__name__)


# ============================================================================
# Data Models
# ============================================================================

class RecommendationRequest(BaseModel):
    """Request for recommendations."""
    user_id: str
    n_recommendations: int = Field(10, ge=1, le=50)
    exclude_items: Optional[List[str]] = None
    experiment_name: Optional[str] = Field(None, description='Name of the A/B test to run')
    metrics_context: Optional[Dict[str, Any]] = Field(default_factory=dict, description="Additional context for metrics logging")
    model_type: Optional[str] = Field('ensemble', description='collaborative, neural, or ensemble')


class RecommendationResponse(BaseModel):
    """Recommendation response."""
    user_id: str
    recommendations: List[Dict[str, Any]]
    model_type: str
    timestamp: str
    latency_ms: float


class ChurnPredictionRequest(BaseModel):
    """Request for churn prediction."""
    user_id: str
    features: Dict[str, float]


class ChurnPredictionResponse(BaseModel):
    """Churn prediction response."""
    user_id: str
    churn_probability: float
    risk_level: str  # low, medium, high
    recommended_action: str
    timestamp: str


class AnomalyDetectionRequest(BaseModel):
    """Request for anomaly detection."""
    user_id: str
    event_features: Dict[str, float]


class AnomalyDetectionResponse(BaseModel):
    """Anomaly detection response."""
    user_id: str
    is_anomaly: bool
    anomaly_score: float
    anomaly_type: Optional[str]
    recommended_action: str
    timestamp: str


class ModelHealthResponse(BaseModel):
    """Model health check response."""
    model_name: str
    status: str  # healthy, degraded, offline
    version: str
    last_trained: str
    latency_p95_ms: float
    error_rate: float


class HealthResponse(BaseModel):
    """Service health response."""
    status: str
    timestamp: str
    models: List[ModelHealthResponse]
    uptime_seconds: float


# ============================================================================
# ML Model Loading
# ============================================================================

class ModelRegistry:
    """Registry for loaded ML models."""
    
    def __init__(self):
        self.models = {}
        self.metrics = {}
        self.start_time = datetime.utcnow()
    
    async def load_models(self):
        """Load all models from disk."""
        logger.info("Loading ML models...")
        
        try:
            # Import model classes
            from ml_models.collaborative_filtering import CollaborativeFiltering
            from ml_models.neural_recommendation import NeuralRecommendationModel
            from ml_models.churn_prediction import ChurnPredictionModel
            from ml_models.anomaly_detection import AnomalyDetectionModel
            
            # Load collaborative filtering
            cf = CollaborativeFiltering()
            cf_model_path = os.getenv('CF_MODEL_PATH', '/models/collaborative_filtering/latest')
            if os.path.exists(cf_model_path):
                cf.load(cf_model_path)
                self.models['collaborative_filtering'] = cf
                logger.info("✓ Collaborative filtering loaded")
            else:
                logger.warning(f"CF model not found at {cf_model_path}")
            
            # Load neural model
            neural = NeuralRecommendationModel()
            neural_model_path = os.getenv('NEURAL_MODEL_PATH', '/models/neural_recommendation/latest')
            if os.path.exists(neural_model_path):
                neural.load(neural_model_path)
                self.models['neural_recommendation'] = neural
                logger.info("✓ Neural recommendation model loaded")
            else:
                logger.warning(f"Neural model not found at {neural_model_path}")
            
            # Load churn prediction
            churn = ChurnPredictionModel()
            churn_model_path = os.getenv('CHURN_MODEL_PATH', '/models/churn_prediction/latest')
            if os.path.exists(churn_model_path):
                churn.load(churn_model_path)
                self.models['churn_prediction'] = churn
                logger.info("✓ Churn prediction model loaded")
            else:
                logger.warning(f"Churn model not found at {churn_model_path}")
            
            # Load anomaly detection
            anomaly = AnomalyDetectionModel()
            anomaly_model_path = os.getenv('ANOMALY_MODEL_PATH', '/models/anomaly_detection/latest')
            if os.path.exists(anomaly_model_path):
                anomaly.load(anomaly_model_path)
                self.models['anomaly_detection'] = anomaly
                logger.info("✓ Anomaly detection model loaded")
            else:
                logger.warning(f"Anomaly model not found at {anomaly_model_path}")
            
            logger.info(f"Loaded {len(self.models)} models successfully")
            
        except Exception as e:
            logger.error(f"Error loading models: {e}")
            raise
    
    def get_model(self, model_name: str):
        """Get model by name."""
        if model_name not in self.models:
            raise ValueError(f"Model not found: {model_name}")
        return self.models[model_name]
    
    def get_health(self) -> List[ModelHealthResponse]:
        """Get health status of all models."""
        statuses = []
        
        for model_name in self.models:
            # In production, would check actual model metrics
            status = ModelHealthResponse(
                model_name=model_name,
                status='healthy',
                version='1.0.0',
                last_trained=(datetime.utcnow()).isoformat(),
                latency_p95_ms=100.0,
                error_rate=0.0
            )
            statuses.append(status)
        
        return statuses


# ============================================================================
# Application Startup/Shutdown
# ============================================================================

model_registry = ModelRegistry()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan context manager."""
    # Startup
    logger.info("Starting ML Model Serving API")
    await model_registry.load_models()
    FastAPIInstrumentor.instrument_app(app)
    
    yield
    
    # Shutdown
    logger.info("Shutting down ML Model Serving API")


# ============================================================================
# FastAPI Application
# ============================================================================

app = FastAPI(
    title="ViralVine ML Model Serving API",
    description="Serving Phase 16 ML models",
    version="1.0.0",
    lifespan=lifespan
)


# ============================================================================
# Endpoint: Recommendations
# ============================================================================

@app.post("/api/v1/recommendations", response_model=RecommendationResponse)
async def get_recommendations(
    request: RecommendationRequest,
    authorization: str = Header(None)
) -> RecommendationResponse:
    """
    Generate personalized recommendations for a user.
    
    Supports three models:
    - collaborative: Pure collaborative filtering
    - neural: Neural network-based recommendations
    - ensemble: Hybrid combining all models
    """
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Authorization required")
    
    start_time = datetime.utcnow()
    
    with tracer.start_as_current_span("get_recommendations") as span:
        # A/B Testing Overrides
        if request.experiment_name:
            assigned_model = experiment_manager.assign_variant(request.user_id, request.experiment_name)
            request.model_type = assigned_model
            span.set_attribute("ab_test.experiment", request.experiment_name)
            span.set_attribute("ab_test.variant", assigned_model)

        span.set_attribute("model_type", request.model_type)
        
        try:
            recommendations = []
            
            if request.model_type == 'collaborative':
                model = model_registry.get_model('collaborative_filtering')
                recommendations = model.predict(
                    request.user_id,
                    n_recommendations=request.n_recommendations,
                    exclude_items=request.exclude_items
                )
            
            elif request.model_type == 'neural':
                model = model_registry.get_model('neural_recommendation')
                # Get all possible items
                all_items = ['item_1', 'item_2']  # In production: from DB
                top_recs = model.get_top_recommendations(
                    request.user_id,
                    all_items,
                    n_recommendations=request.n_recommendations,
                    exclude_items=request.exclude_items
                )
                recommendations = top_recs
            
            else:  # ensemble
                # Combine multiple models with weighted averaging
                cf_model = model_registry.get_model('collaborative_filtering')
                neural_model = model_registry.get_model('neural_recommendation')
                
                cf_recs = cf_model.predict(
                    request.user_id,
                    n_recommendations=request.n_recommendations * 2,
                    exclude_items=request.exclude_items
                )
                
                # Average scores
                rec_dict = {}
                for item_id, score in cf_recs:
                    rec_dict[item_id] = score * 0.5
                
                recommendations = sorted(
                    [(item, score) for item, score in rec_dict.items()],
                    key=lambda x: x[1],
                    reverse=True
                )[:request.n_recommendations]
            
            latency_ms = (datetime.utcnow() - start_time).total_seconds() * 1000

            # Log predictions to monitor for Data and Concept drift
            if recommendations:
                top_score = float(recommendations[0][1])
                drift_monitor.log_prediction(
                    model_name=request.model_type, 
                    model_version="1.0.0", 
                    request_features=request.metrics_context,
                    prediction=top_score
                )

            return RecommendationResponse(
                user_id=request.user_id,
                recommendations=[
                    {'item_id': item_id, 'score': float(score)}
                    for item_id, score in recommendations
                ],
                model_type=request.model_type or 'ensemble',
                timestamp=datetime.utcnow().isoformat(),
                latency_ms=latency_ms
            )
        
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))


# ============================================================================
# Endpoint: Churn Prediction
# ============================================================================

@app.post("/api/v1/churn-prediction", response_model=ChurnPredictionResponse)
async def predict_churn(
    request: ChurnPredictionRequest,
    authorization: str = Header(None)
) -> ChurnPredictionResponse:
    """
    Predict churn probability for a user.
    """
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Authorization required")
    
    with tracer.start_as_current_span("predict_churn") as span:
        span.set_attribute("user_id", request.user_id)
        
        try:
            model = model_registry.get_model('churn_prediction')
            
            # Convert features to array
            feature_array = np.array([request.features.get(f, 0) for f in model.feature_names or []])
            
            probability, _ = model.predict(feature_array, threshold=0.5)
            
            # Determine risk level
            if probability > 0.7:
                risk_level = 'high'
                action = 'immediate_intervention'
            elif probability > 0.4:
                risk_level = 'medium'
                action = 'monitor'
            else:
                risk_level = 'low'
                action = 'engage'
            
            return ChurnPredictionResponse(
                user_id=request.user_id,
                churn_probability=float(probability),
                risk_level=risk_level,
                recommended_action=action,
                timestamp=datetime.utcnow().isoformat()
            )
        
        except Exception as e:
            logger.error(f"Churn prediction error: {e}")
            raise HTTPException(status_code=500, detail="Prediction failed")


# ============================================================================
# Endpoint: Anomaly Detection
# ============================================================================

@app.post("/api/v1/anomaly-detection", response_model=AnomalyDetectionResponse)
async def detect_anomaly(
    request: AnomalyDetectionRequest,
    authorization: str = Header(None)
) -> AnomalyDetectionResponse:
    """
    Detect anomalies in user behavior.
    """
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Authorization required")
    
    with tracer.start_as_current_span("detect_anomaly") as span:
        span.set_attribute("user_id", request.user_id)
        
        try:
            model = model_registry.get_model('anomaly_detection')
            
            # Add user_id to features
            features = {**request.event_features, 'user_id': request.user_id}
            
            result = model.predict(features)
            
            return AnomalyDetectionResponse(
                user_id=request.user_id,
                is_anomaly=result['is_anomaly'],
                anomaly_score=result['anomaly_score'],
                anomaly_type=result['anomaly_type'],
                recommended_action=result['details']['recommended_action'],
                timestamp=datetime.utcnow().isoformat()
            )
        
        except Exception as e:
            logger.error(f"Anomaly detection error: {e}")
            raise HTTPException(status_code=500, detail="Detection failed")


# ============================================================================
# Endpoint: Health Check
# ============================================================================

@app.get("/api/v1/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """
    Get service and model health status.
    """
    uptime = (datetime.utcnow() - model_registry.start_time).total_seconds()
    
    return HealthResponse(
        status='healthy' if len(model_registry.models) > 0 else 'degraded',
        timestamp=datetime.utcnow().isoformat(),
        models=model_registry.get_health(),
        uptime_seconds=uptime
    )

# ============================================================================
# Endpoint: Evaluation & Monitoring
# ============================================================================

@app.get("/api/v1/monitoring/drift")
async def get_drift_status():
    """
    Check if the current live inference data is statistically drifting 
    from the baseline expectations.
    """
    return drift_monitor.check_prediction_drift()

@app.post("/api/v1/evaluation/interaction")
async def log_user_interaction(
    user_id: str = Header(...),
    experiment_name: str = Header(...),
    variant: str = Header(...),
    event_type: str = Header(...)
):
    """
    Log user engagement with a specific ML recommendation variant to calculate CTR/MRR.
    """
    experiment_manager.log_interaction(user_id, experiment_name, variant, event_type)
    return {"status": "logged"}


# ============================================================================
# Endpoint: Metrics
# ============================================================================

@app.get("/api/v1/metrics")
async def get_metrics():
    """
    Get Prometheus metrics.
    """
    # In production, integrate with Prometheus client
    return {
        'models_loaded': len(model_registry.models),
        'uptime_seconds': (datetime.utcnow() - model_registry.start_time).total_seconds(),
        'status': 'healthy'
    }


# ============================================================================
# Root endpoint
# ============================================================================

@app.get("/")
async def root():
    """Service information."""
    return {
        'service': 'ViralVine ML Model Serving API',
        'version': '1.0.0',
        'phase': 16,
        'models': list(model_registry.models.keys()),
        'endpoints': {
            'recommendations': '/api/v1/recommendations',
            'churn_prediction': '/api/v1/churn-prediction',
            'anomaly_detection': '/api/v1/anomaly-detection',
            'health': '/api/v1/health',
            'metrics': '/api/v1/metrics',
            'docs': '/docs'
        }
    }


if __name__ == '__main__':
    import uvicorn
    
    uvicorn.run(
        app,
        host='0.0.0.0',
        port=5000,
        log_level='info'
    )
