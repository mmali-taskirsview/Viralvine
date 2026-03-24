"""
Model Monitoring & Metrics
Tracks model performance, drift, and prediction quality
"""

import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.metrics import (
    roc_auc_score, precision_score, recall_score, f1_score,
    mean_absolute_error, mean_squared_error
)
import sqlalchemy as sa
from sqlalchemy.orm import Session
from sqlalchemy import create_engine, text
import redis
import json

from opentelemetry import trace, metrics as otel_metrics
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.exporter.prometheus import PrometheusMetricReader

logger = logging.getLogger(__name__)
tracer = trace.get_tracer(__name__)

# Prometheus metrics
prometheus_reader = PrometheusMetricReader()
meter_provider = MeterProvider(metric_readers=[prometheus_reader])
meter = meter_provider.get_meter(__name__)


class DataDriftDetector:
    """Detect data distribution shifts"""
    
    @staticmethod
    def detect_drift(
        reference_data: pd.DataFrame,
        current_data: pd.DataFrame,
        threshold: float = 0.05
    ) -> Dict[str, Any]:
        """
        Detect statistical drift using Kolmogorov-Smirnov test
        
        Args:
            reference_data: Baseline data distribution
            current_data: Current data to check
            threshold: P-value threshold for drift
            
        Returns:
            Dict with drift detection results
        """
        with tracer.start_as_current_span("detect_drift"):
            from scipy import stats
            
            drift_results = {}
            features_with_drift = []
            
            for col in reference_data.columns:
                if reference_data[col].dtype in [np.float64, np.int64]:
                    # KS test
                    stat, pvalue = stats.ks_2samp(
                        reference_data[col].dropna(),
                        current_data[col].dropna()
                    )
                    
                    drift_results[col] = {
                        "statistic": float(stat),
                        "p_value": float(pvalue),
                        "drifted": pvalue < threshold,
                        "mean_reference": float(reference_data[col].mean()),
                        "mean_current": float(current_data[col].mean()),
                        "std_reference": float(reference_data[col].std()),
                        "std_current": float(current_data[col].std())
                    }
                    
                    if pvalue < threshold:
                        features_with_drift.append(col)
            
            drift_detected = len(features_with_drift) > 0
            
            logger.info(
                f"Data drift detection: {len(features_with_drift)} features drifted, "
                f"overall_drift={drift_detected}"
            )
            
            return {
                "drift_detected": drift_detected,
                "features_with_drift": features_with_drift,
                "feature_details": drift_results,
                "drift_ratio": len(features_with_drift) / len(reference_data.columns) if reference_data.columns.tolist() else 0
            }


class PredictionMonitor:
    """Monitor prediction quality and model performance"""
    
    def __init__(self, redis_url: str = "redis://redis:6379"):
        self.redis_client = redis.from_url(redis_url)
        self.prediction_counter = meter.create_counter(
            "model_predictions_total",
            description="Total predictions made",
            unit="1"
        )
        self.prediction_latency = meter.create_histogram(
            "prediction_latency_ms",
            description="Prediction latency in milliseconds",
            unit="ms"
        )
        self.error_counter = meter.create_counter(
            "prediction_errors_total",
            description="Total prediction errors",
            unit="1"
        )
    
    def record_prediction(
        self,
        model_id: str,
        prediction: np.ndarray,
        confidence: Optional[float] = None,
        latency_ms: Optional[float] = None,
        user_id: Optional[str] = None,
        error: Optional[str] = None
    ):
        """
        Record prediction for monitoring
        
        Args:
            model_id: Model identifier
            prediction: Predicted value
            confidence: Prediction confidence (0-1)
            latency_ms: Prediction latency
            user_id: User ID for context
            error: Error message if prediction failed
        """
        with tracer.start_as_current_span("record_prediction"):
            # Update counters
            self.prediction_counter.add(1, {"model": model_id})
            
            if latency_ms:
                self.prediction_latency.record(latency_ms, {"model": model_id})
            
            if error:
                self.error_counter.add(1, {"model": model_id})
                logger.error(f"Prediction error in {model_id}: {error}")
            
            # Store in Redis for analysis
            record = {
                "timestamp": datetime.utcnow().isoformat(),
                "model_id": model_id,
                "prediction": float(prediction) if isinstance(prediction, (int, float, np.number)) else str(prediction),
                "confidence": confidence,
                "latency_ms": latency_ms,
                "user_id": user_id,
                "error": error
            }
            
            # Store in time-series
            key = f"predictions:{model_id}:{datetime.utcnow().strftime('%Y%m%d:%H')}"
            self.redis_client.rpush(key, json.dumps(record))
            self.redis_client.expire(key, 86400 * 30)  # 30-day retention
    
    def get_prediction_stats(
        self,
        model_id: str,
        hours: int = 24
    ) -> Dict[str, Any]:
        """
        Get prediction statistics
        
        Args:
            model_id: Model identifier
            hours: Time window (hours)
            
        Returns:
            Statistics dict
        """
        with tracer.start_as_current_span("get_prediction_stats"):
            predictions = []
            latencies = []
            errors = 0
            
            # Collect predictions from past hours
            for i in range(hours):
                dt = datetime.utcnow() - timedelta(hours=i)
                key = f"predictions:{model_id}:{dt.strftime('%Y%m%d:%H')}"
                
                for item in self.redis_client.lrange(key, 0, -1):
                    record = json.loads(item)
                    if record.get("error"):
                        errors += 1
                    else:
                        predictions.append(record.get("prediction"))
                        if record.get("latency_ms"):
                            latencies.append(record["latency_ms"])
            
            if not predictions:
                return {
                    "model_id": model_id,
                    "count": 0,
                    "error_rate": 0
                }
            
            return {
                "model_id": model_id,
                "count": len(predictions),
                "error_count": errors,
                "error_rate": errors / (len(predictions) + errors) if (len(predictions) + errors) > 0 else 0,
                "latency_mean": np.mean(latencies) if latencies else None,
                "latency_p50": float(np.percentile(latencies, 50)) if latencies else None,
                "latency_p99": float(np.percentile(latencies, 99)) if latencies else None,
                "prediction_mean": float(np.mean(predictions)),
                "prediction_std": float(np.std(predictions))
            }


class ModelPerformanceMonitor:
    """Monitor model performance over time"""
    
    def __init__(self, db_url: str, redis_url: str = "redis://redis:6379"):
        self.engine = create_engine(db_url)
        self.redis_client = redis.from_url(redis_url)
    
    def evaluate_model_on_recent_data(
        self,
        model_id: str,
        model,
        scaler,
        feature_cols: List[str],
        target_col: str,
        lookback_days: int = 7
    ) -> Dict[str, float]:
        """
        Evaluate model on recent data
        
        Args:
            model_id: Model identifier
            model: Trained model
            scaler: Feature scaler
            feature_cols: Feature column names
            target_col: Target column name
            lookback_days: Time window
            
        Returns:
            Performance metrics
        """
        with tracer.start_as_current_span("eval_recent_data"):
            cutoff_date = datetime.utcnow() - timedelta(days=lookback_days)
            
            # Load recent data
            query = """
            SELECT * FROM model_training_data
            WHERE created_at >= :cutoff_date
            """
            
            with self.engine.connect() as conn:
                df = pd.read_sql(text(query), conn, params={"cutoff_date": cutoff_date})
            
            if len(df) == 0:
                logger.warning(f"No recent data available for {model_id}")
                return {}
            
            # Prepare data
            X = df[feature_cols].values.astype(np.float32)
            y = df[target_col].values
            X_scaled = scaler.transform(X)
            
            # Make predictions
            predictions = model.predict(X_scaled)
            
            # Calculate metrics
            metrics = {}
            
            if len(np.unique(y)) <= 10:  # Classification
                metrics["auc"] = float(roc_auc_score(y, model.predict_proba(X_scaled)[:, 1]))
                metrics["precision"] = float(precision_score(y, predictions, zero_division=0))
                metrics["recall"] = float(recall_score(y, predictions, zero_division=0))
                metrics["f1"] = float(f1_score(y, predictions, zero_division=0))
            else:  # Regression
                metrics["mae"] = float(mean_absolute_error(y, predictions))
                metrics["rmse"] = float(np.sqrt(mean_squared_error(y, predictions)))
            
            metrics["samples"] = len(X)
            
            # Cache metrics
            cache_key = f"model:{model_id}:recent_metrics"
            self.redis_client.setex(
                cache_key,
                3600,  # 1 hour
                json.dumps(metrics)
            )
            
            logger.info(f"Evaluated {model_id} on {len(X)} recent samples")
            return metrics
    
    def compare_with_baseline(
        self,
        model_id: str,
        current_metrics: Dict[str, float],
        threshold: float = 0.05
    ) -> Dict[str, Any]:
        """
        Compare current metrics with baseline
        
        Args:
            model_id: Model identifier
            current_metrics: Current performance metrics
            threshold: Degradation threshold (5% = 0.05)
            
        Returns:
            Comparison results
        """
        with tracer.start_as_current_span("compare_baseline"):
            # Get baseline
            baseline_key = f"model:{model_id}:baseline:metrics"
            baseline_data = self.redis_client.get(baseline_key)
            
            if not baseline_data:
                logger.warning(f"No baseline found for {model_id}")
                return {
                    "status": "no_baseline",
                    "current_metrics": current_metrics
                }
            
            baseline = json.loads(baseline_data)
            
            # Compare
            degraded_metrics = []
            improved_metrics = []
            
            for metric, current_value in current_metrics.items():
                if metric in baseline:
                    baseline_value = baseline[metric]
                    
                    # For metrics where higher is better
                    if metric in ["auc", "precision", "recall", "f1"]:
                        change = (baseline_value - current_value) / baseline_value
                    # For metrics where lower is better
                    else:
                        change = (current_value - baseline_value) / baseline_value
                    
                    if change > threshold:  # Degradation
                        degraded_metrics.append({
                            "metric": metric,
                            "baseline": baseline_value,
                            "current": current_value,
                            "degradation_pct": change * 100
                        })
                    elif change < -threshold:  # Improvement
                        improved_metrics.append({
                            "metric": metric,
                            "baseline": baseline_value,
                            "current": current_value,
                            "improvement_pct": abs(change) * 100
                        })
            
            return {
                "status": "ok" if not degraded_metrics else "degraded",
                "degraded_metrics": degraded_metrics,
                "improved_metrics": improved_metrics,
                "alert": len(degraded_metrics) > 0
            }


def main():
    """Example monitoring setup"""
    monitor = PredictionMonitor()
    perf_monitor = ModelPerformanceMonitor(
        "postgresql://user:password@postgres:5432/viralvine"
    )
    
    # Record sample predictions
    for i in range(100):
        monitor.record_prediction(
            model_id="churn_prediction",
            prediction=np.random.random(),
            confidence=np.random.random(),
            latency_ms=np.random.normal(50, 10)
        )
    
    # Get stats
    stats = monitor.get_prediction_stats("churn_prediction", hours=1)
    logger.info(f"Prediction stats: {stats}")


if __name__ == "__main__":
    main()
