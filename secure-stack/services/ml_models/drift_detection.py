"""
Drift Detection Service - Phase 16
Monitors model performance and data drift in real-time.
"""

from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy import select, Column, Integer, String, Float, DateTime, JSON, Boolean, desc
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
import logging
import os
import json
import redis.asyncio as redis
from pydantic import BaseModel
from typing import Dict, Any, List, Optional
from scipy import stats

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

class DriftMetric(Base):
    __tablename__ = "drift_metrics"
    id = Column(Integer, primary_key=True, index=True)
    model_name = Column(String, index=True)
    metric_type = Column(String)  # ks_statistic, js_divergence, population_stability_index
    drift_score = Column(Float)
    threshold = Column(Float)
    is_anomaly = Column(Boolean, default=False)
    measured_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

class DataDriftMetric(Base):
    __tablename__ = "data_drift_metrics"
    id = Column(Integer, primary_key=True, index=True)
    feature_name = Column(String, index=True)
    feature_drift_score = Column(Float)
    mean_shift = Column(Float)
    variance_shift = Column(Float)
    drift_detected = Column(Boolean, default=False)
    measured_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)

# ==================== RESPONSE MODELS ====================

class DriftDetectionResponse(BaseModel):
    model_name: str
    metric_type: str
    drift_score: float
    threshold: float
    is_anomaly: bool
    severity: str  # low, medium, high
    recommendation: str

class DataDriftResponse(BaseModel):
    feature_name: str
    drift_score: float
    mean_shift: float
    variance_shift: float
    drift_detected: bool
    severity: str

class DriftSummaryResponse(BaseModel):
    model_drifts: List[DriftDetectionResponse]
    data_drifts: List[DataDriftResponse]
    overall_health: str  # healthy, degraded, critical
    last_measured_at: datetime

# ==================== DRIFT DETECTOR ====================

class AdvancedDriftDetector:
    """Advanced drift detection using statistical methods"""
    
    def __init__(self, baseline_window: int = 30, alert_window: int = 7):
        self.baseline_window = baseline_window  # days
        self.alert_window = alert_window  # days
        self.ks_threshold = 0.15
        self.js_threshold = 0.05
        self.psi_threshold = 0.25
    
    async def calculate_ks_statistic(self, baseline: np.ndarray, current: np.ndarray) -> float:
        """Kolmogorov-Smirnov test for distribution shift"""
        if len(baseline) < 30 or len(current) < 30:
            return 0.0
        
        ks_stat, _ = stats.ks_2samp(baseline, current)
        return float(ks_stat)
    
    async def calculate_js_divergence(self, baseline: np.ndarray, current: np.ndarray) -> float:
        """Jensen-Shannon divergence for probability distribution shift"""
        if len(baseline) < 30 or len(current) < 30:
            return 0.0
        
        # Bin data
        hist_baseline, edges = np.histogram(baseline, bins=20)
        hist_current, _ = np.histogram(current, bins=edges)
        
        # Normalize
        p = hist_baseline / hist_baseline.sum()
        q = hist_current / hist_current.sum()
        
        # Calculate JS divergence
        m = 0.5 * (p + q)
        div = 0.5 * stats.entropy(p, m) + 0.5 * stats.entropy(q, m)
        return float(div)
    
    async def calculate_psi(self, baseline: np.ndarray, current: np.ndarray, buckets: int = 10) -> float:
        """Population Stability Index"""
        if len(baseline) < 30 or len(current) < 30:
            return 0.0
        
        # Define bins
        quantiles = np.quantile(baseline, np.linspace(0, 1, buckets + 1))
        quantiles[-1] = quantiles[-1] + 1  # Include max
        
        # Count observations in each bucket
        baseline_counts = np.histogram(baseline, bins=quantiles)[0]
        current_counts = np.histogram(current, bins=quantiles)[0]
        
        # Calculate PSI
        baseline_pct = (baseline_counts + 0.0001) / (baseline_counts.sum() + 0.01)
        current_pct = (current_counts + 0.0001) / (current_counts.sum() + 0.01)
        
        psi = np.sum(current_pct * np.log(current_pct / baseline_pct))
        return float(psi)
    
    async def detect_model_drift(
        self,
        model_name: str,
        predictions_current: List[float],
        predictions_baseline: Optional[List[float]] = None
    ) -> Dict[str, Any]:
        """Detect drift in model predictions"""
        
        current_array = np.array(predictions_current)
        
        if predictions_baseline is None:
            # Use default baseline distribution
            predictions_baseline = np.random.normal(0.5, 0.2, 1000)
        
        baseline_array = np.array(predictions_baseline)
        
        # Calculate multiple drift metrics
        ks_stat = await self.calculate_ks_statistic(baseline_array, current_array)
        js_div = await self.calculate_js_divergence(baseline_array, current_array)
        psi = await self.calculate_psi(baseline_array, current_array)
        
        # Aggregate drift score (0-1)
        ks_anomaly = ks_stat > self.ks_threshold
        js_anomaly = js_div > self.js_threshold
        psi_anomaly = psi > self.psi_threshold
        
        drift_score = (
            (ks_stat / self.ks_threshold) * 0.4 +
            (js_div / self.js_threshold) * 0.3 +
            (psi / self.psi_threshold) * 0.3
        )
        drift_score = min(drift_score, 1.0)
        
        is_drifted = drift_score > 0.7
        
        return {
            'drift_score': float(drift_score),
            'ks_statistic': float(ks_stat),
            'js_divergence': float(js_div),
            'psi': float(psi),
            'is_drifted': is_drifted,
            'metrics': {
                'ks_anomaly': ks_anomaly,
                'js_anomaly': js_anomaly,
                'psi_anomaly': psi_anomaly
            }
        }
    
    async def detect_feature_drift(
        self,
        feature_name: str,
        feature_values_current: List[float],
        feature_values_baseline: Optional[List[float]] = None
    ) -> Dict[str, Any]:
        """Detect drift in input features"""
        
        current_array = np.array(feature_values_current)
        
        if feature_values_baseline is None:
            feature_values_baseline = np.random.normal(0, 1, 1000)
        
        baseline_array = np.array(feature_values_baseline)
        
        # Statistical tests
        current_mean = np.mean(current_array)
        baseline_mean = np.mean(baseline_array)
        current_var = np.var(current_array)
        baseline_var = np.var(baseline_array)
        
        mean_shift = abs(current_mean - baseline_mean) / (abs(baseline_mean) + 1e-6)
        variance_shift = abs(current_var - baseline_var) / (abs(baseline_var) + 1e-6)
        
        # Use t-test for mean shift detection
        if len(baseline_array) > 30 and len(current_array) > 30:
            t_stat, p_value = stats.ttest_ind(baseline_array, current_array)
            mean_shift_detected = p_value < 0.05
        else:
            mean_shift_detected = False
        
        # Overall feature drift score
        drift_score = 0.6 * mean_shift + 0.4 * variance_shift
        drift_detected = (drift_score > 0.3) or mean_shift_detected
        
        return {
            'drift_score': float(drift_score),
            'mean_shift': float(mean_shift),
            'variance_shift': float(variance_shift),
            'drift_detected': drift_detected,
            'current_mean': float(current_mean),
            'baseline_mean': float(baseline_mean),
            'current_variance': float(current_var),
            'baseline_variance': float(baseline_var)
        }

# ==================== FASTAPI SETUP ====================

app = FastAPI(title="Drift Detection Service", version="1.0.0")
detector = AdvancedDriftDetector()
redis_client: Optional[redis.Redis] = None

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session

async def get_redis():
    global redis_client
    if redis_client is None:
        redis_client = await redis.from_url(REDIS_URL, decode_responses=True)
    return redis_client

@app.on_event("startup")
async def startup():
    logger.info("Drift Detection Service starting")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

@app.on_event("shutdown")
async def shutdown():
    if redis_client:
        await redis_client.close()
    await engine.dispose()

# ==================== ENDPOINTS ====================

@app.get("/health")
async def health_check():
    """Health check"""
    return {
        "status": "healthy",
        "service": "drift_detection",
        "version": "1.0.0",
        "timestamp": datetime.utcnow().isoformat()
    }

@app.post("/api/v1/drift/model-drift/{model_name}")
async def detect_model_drift_endpoint(
    model_name: str,
    predictions_current: List[float],
    db: AsyncSession = Depends(get_db),
    redis: redis.Redis = Depends(get_redis)
) -> DriftDetectionResponse:
    """Detect drift in model predictions"""
    
    # Get baseline from cache or DB
    baseline_key = f"model:baseline:{model_name}"
    cached_baseline = await redis.get(baseline_key)
    
    predictions_baseline = None
    if cached_baseline:
        predictions_baseline = json.loads(cached_baseline)
    
    result = await detector.detect_model_drift(
        model_name,
        predictions_current,
        predictions_baseline
    )
    
    # Store metric
    drift_metric = DriftMetric(
        model_name=model_name,
        metric_type='composite',
        drift_score=result['drift_score'],
        threshold=0.7,
        is_anomaly=result['is_drifted']
    )
    db.add(drift_metric)
    await db.commit()
    
    severity = 'high' if result['drift_score'] > 0.8 else 'medium' if result['drift_score'] > 0.5 else 'low'
    
    return DriftDetectionResponse(
        model_name=model_name,
        metric_type='composite_drift',
        drift_score=result['drift_score'],
        threshold=0.7,
        is_anomaly=result['is_drifted'],
        severity=severity,
        recommendation="Retrain model immediately" if result['is_drifted'] else "Continue monitoring"
    )

@app.post("/api/v1/drift/feature-drift/{feature_name}")
async def detect_feature_drift_endpoint(
    feature_name: str,
    feature_values_current: List[float],
    db: AsyncSession = Depends(get_db),
    redis: redis.Redis = Depends(get_redis)
) -> DataDriftResponse:
    """Detect drift in input features"""
    
    # Get baseline
    baseline_key = f"feature:baseline:{feature_name}"
    cached_baseline = await redis.get(baseline_key)
    
    feature_values_baseline = None
    if cached_baseline:
        feature_values_baseline = json.loads(cached_baseline)
    
    result = await detector.detect_feature_drift(
        feature_name,
        feature_values_current,
        feature_values_baseline
    )
    
    # Store metric
    data_drift = DataDriftMetric(
        feature_name=feature_name,
        feature_drift_score=result['drift_score'],
        mean_shift=result['mean_shift'],
        variance_shift=result['variance_shift'],
        drift_detected=result['drift_detected']
    )
    db.add(data_drift)
    await db.commit()
    
    severity = 'high' if result['drift_score'] > 0.6 else 'medium' if result['drift_score'] > 0.3 else 'low'
    
    return DataDriftResponse(
        feature_name=feature_name,
        drift_score=result['drift_score'],
        mean_shift=result['mean_shift'],
        variance_shift=result['variance_shift'],
        drift_detected=result['drift_detected'],
        severity=severity
    )

@app.get("/api/v1/drift/summary")
async def get_drift_summary(
    days: int = 7,
    db: AsyncSession = Depends(get_db)
) -> DriftSummaryResponse:
    """Get drift detection summary"""
    
    cutoff_time = datetime.utcnow() - timedelta(days=days)
    
    # Get model drifts
    model_drifts_result = await db.execute(
        select(DriftMetric)
        .where(DriftMetric.created_at > cutoff_time)
        .order_by(desc(DriftMetric.created_at))
        .limit(20)
    )
    model_drifts_db = model_drifts_result.scalars().all()
    
    model_drifts = [
        DriftDetectionResponse(
            model_name=m.model_name,
            metric_type=m.metric_type,
            drift_score=m.drift_score,
            threshold=m.threshold,
            is_anomaly=m.is_anomaly,
            severity='high' if m.drift_score > 0.8 else 'medium' if m.drift_score > 0.5 else 'low',
            recommendation="Retrain" if m.is_anomaly else "Monitor"
        )
        for m in model_drifts_db
    ]
    
    # Get data drifts
    data_drifts_result = await db.execute(
        select(DataDriftMetric)
        .where(DataDriftMetric.created_at > cutoff_time)
        .order_by(desc(DataDriftMetric.created_at))
        .limit(20)
    )
    data_drifts_db = data_drifts_result.scalars().all()
    
    data_drifts = [
        DataDriftResponse(
            feature_name=d.feature_name,
            drift_score=d.feature_drift_score,
            mean_shift=d.mean_shift,
            variance_shift=d.variance_shift,
            drift_detected=d.drift_detected,
            severity='high' if d.feature_drift_score > 0.6 else 'medium' if d.feature_drift_score > 0.3 else 'low'
        )
        for d in data_drifts_db
    ]
    
    # Determine overall health
    anomalies = len([m for m in model_drifts if m.is_anomaly])
    drifted_features = len([d for d in data_drifts if d.drift_detected])
    
    if anomalies > 0 or drifted_features > 3:
        overall_health = "critical"
    elif drifted_features > 1 or any(m.severity == 'high' for m in model_drifts):
        overall_health = "degraded"
    else:
        overall_health = "healthy"
    
    return DriftSummaryResponse(
        model_drifts=model_drifts,
        data_drifts=data_drifts,
        overall_health=overall_health,
        last_measured_at=datetime.utcnow()
    )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5002)
