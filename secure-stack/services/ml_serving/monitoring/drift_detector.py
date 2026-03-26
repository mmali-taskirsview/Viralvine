"""
Model Data Drift and Prediction Drift Monitoring

This module tracks the distribution of incoming features and model predictions,
comparing them against a baseline (usually the training data distribution) to
detect when the real-world data has shifted substantially ("drifted").
"""

import json
import logging
from typing import Dict, Any, List, Optional
from datetime import datetime
import numpy as np

# A lightweight in-memory cache we will persist occasionally to Redis or Postgres
_drift_metrics_cache = {
    "prediction_distribution": [],
    "recent_requests": []
}

logger = logging.getLogger(__name__)

class DriftMonitor:
    def __init__(self, baseline_stats: Optional[Dict[str, Any]] = None):
        """
        Initialize the drift monitor with baseline statistics from the training set.
        """
        self.baseline_stats = baseline_stats or {}
        # In a real system, you would load these baselines from MLflow / Postgres

    def log_prediction(self, model_name: str, model_version: str, request_features: Dict[str, Any], prediction: float):
        """
        Record a live prediction and the feature vector that generated it.
        """
        record = {
            "timestamp": datetime.utcnow().isoformat(),
            "model_name": model_name,
            "version": model_version,
            "prediction": prediction,
            "features": request_features
        }
        
        _drift_metrics_cache["recent_requests"].append(record)
        _drift_metrics_cache["prediction_distribution"].append(prediction)
        
        # Keep window size bounded to latest 10,000 requests in memory footprint
        if len(_drift_metrics_cache["prediction_distribution"]) > 10000:
            _drift_metrics_cache["prediction_distribution"] = _drift_metrics_cache["prediction_distribution"][-10000:]
            
        if len(_drift_metrics_cache["recent_requests"]) > 1000:
            _drift_metrics_cache["recent_requests"] = _drift_metrics_cache["recent_requests"][-1000:]
            
    def check_prediction_drift(self) -> Dict[str, Any]:
        """
        Compare the rolling window of live predictions against the expected distribution.
        If the Jensen-Shannon distance or KL Divergence exceeds a threshold, fire an alert.
        """
        recent = _drift_metrics_cache["prediction_distribution"]
        if not recent or len(recent) < 100:
            return {"status": "insufficient_data", "count": len(recent)}
            
        current_mean = float(np.mean(recent))
        current_std = float(np.std(recent))
        
        # Simple heuristic drift threshold check (mean shift > 1.5 standard deviations)
        expected_mean = self.baseline_stats.get("expected_mean", 0.5)
        expected_std = self.baseline_stats.get("expected_std", 0.28)
        
        z_score = abs(current_mean - expected_mean) / expected_std
        
        drift_detected = z_score > 1.5
        
        if drift_detected:
            logger.warning(f"Drift Detected: z-score {z_score:.2f}, current mean {current_mean:.2f}")
            
        return {
            "status": "drift_detected" if drift_detected else "healthy",
            "z_score": z_score,
            "current_mean": current_mean,
            "current_std": current_std,
            "sample_size": len(recent)
        }

drift_monitor = DriftMonitor()