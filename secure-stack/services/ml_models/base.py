"""
ML Models Base Classes and Utilities
Phase 16: ML Models & Advanced Analytics

This module provides foundational classes and utilities for all ML models.
"""

import logging
import joblib
import json
from abc import ABC, abstractmethod
from datetime import datetime, timedelta
from enum import Enum
from typing import Dict, List, Tuple, Any, Optional
import numpy as np
import pandas as pd
from dataclasses import dataclass, asdict
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import mean_squared_error, mean_absolute_error, roc_auc_score, f1_score

logger = logging.getLogger(__name__)


class ModelType(Enum):
    """Enumeration of supported model types."""
    COLLABORATIVE_FILTERING = "collaborative_filtering"
    NEURAL_RECOMMENDATION = "neural_recommendation"
    CHURN_PREDICTION = "churn_prediction"
    ANOMALY_DETECTION = "anomaly_detection"
    RANKING = "ranking"


class ModelStatus(Enum):
    """Model lifecycle status."""
    TRAINING = "training"
    VALIDATING = "validating"
    DEPLOYED = "deployed"
    ARCHIVED = "archived"
    FAILED = "failed"


@dataclass
class ModelMetadata:
    """Metadata for trained models."""
    name: str
    model_type: ModelType
    version: str
    created_at: str
    training_date: str
    status: ModelStatus
    metrics: Dict[str, float]
    hyperparameters: Dict[str, Any]
    training_data_version: str
    artifact_path: str
    feature_version: str
    
    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for JSON serialization."""
        result = asdict(self)
        result['model_type'] = self.model_type.value
        result['status'] = self.status.value
        return result
    
    def to_json(self) -> str:
        """Serialize to JSON."""
        return json.dumps(self.to_dict(), indent=2)
    
    @staticmethod
    def from_dict(data: Dict[str, Any]) -> 'ModelMetadata':
        """Create from dictionary."""
        data['model_type'] = ModelType(data['model_type'])
        data['status'] = ModelStatus(data['status'])
        return ModelMetadata(**data)


class BaseMLModel(ABC):
    """
    Abstract base class for all ML models.
    Provides common interface and utilities for training, evaluation, and serving.
    """
    
    def __init__(
        self,
        name: str,
        model_type: ModelType,
        version: str = "1.0.0"
    ):
        self.name = name
        self.model_type = model_type
        self.version = version
        self.model = None
        self.metadata: Optional[ModelMetadata] = None
        self.scaler: Optional[StandardScaler] = None
        self.feature_names: Optional[List[str]] = None
        self.created_at = datetime.utcnow()
        
    @abstractmethod
    def train(self, X: np.ndarray, y: np.ndarray, **kwargs) -> Dict[str, float]:
        """Train the model on provided data. Returns metrics."""
        pass
    
    @abstractmethod
    def predict(self, X: np.ndarray) -> np.ndarray:
        """Make predictions on new data."""
        pass
    
    @abstractmethod
    def evaluate(self, X: np.ndarray, y: np.ndarray) -> Dict[str, float]:
        """Evaluate model on test data. Returns metrics."""
        pass
    
    def save(self, path: str) -> None:
        """Save model to disk with metadata."""
        import os
        os.makedirs(path, exist_ok=True)
        
        # Save model artifact
        joblib.dump(self.model, f"{path}/model.pkl")
        
        # Save scaler if exists
        if self.scaler is not None:
            joblib.dump(self.scaler, f"{path}/scaler.pkl")
        
        # Save metadata
        if self.metadata:
            with open(f"{path}/metadata.json", 'w') as f:
                f.write(self.metadata.to_json())
        
        logger.info(f"Model saved to {path}")
    
    def load(self, path: str) -> None:
        """Load model from disk with metadata."""
        self.model = joblib.load(f"{path}/model.pkl")
        
        scaler_path = f"{path}/scaler.pkl"
        if os.path.exists(scaler_path):
            self.scaler = joblib.load(scaler_path)
        
        metadata_path = f"{path}/metadata.json"
        if os.path.exists(metadata_path):
            with open(metadata_path, 'r') as f:
                self.metadata = ModelMetadata.from_dict(json.load(f))
        
        logger.info(f"Model loaded from {path}")
    
    def normalize_features(self, X: np.ndarray, fit: bool = False) -> np.ndarray:
        """Normalize features using StandardScaler."""
        if fit:
            if self.scaler is None:
                self.scaler = StandardScaler()
            return self.scaler.fit_transform(X)
        else:
            if self.scaler is None:
                raise ValueError("Scaler not fitted. Call normalize_features with fit=True first.")
            return self.scaler.transform(X)
    
    def create_metadata(
        self,
        metrics: Dict[str, float],
        hyperparameters: Dict[str, Any],
        training_data_version: str,
        artifact_path: str,
        feature_version: str
    ) -> ModelMetadata:
        """Create metadata object for this trained model."""
        self.metadata = ModelMetadata(
            name=self.name,
            model_type=self.model_type,
            version=self.version,
            created_at=datetime.utcnow().isoformat(),
            training_date=datetime.utcnow().isoformat(),
            status=ModelStatus.DEPLOYED,
            metrics=metrics,
            hyperparameters=hyperparameters,
            training_data_version=training_data_version,
            artifact_path=artifact_path,
            feature_version=feature_version
        )
        return self.metadata


class FeatureEngineer:
    """Base feature engineering utilities."""
    
    @staticmethod
    def rolling_aggregation(
        series: pd.Series,
        windows: List[int] = None,
        agg_funcs: List[str] = None
    ) -> pd.DataFrame:
        """
        Create rolling window aggregations for time series.
        
        Args:
            series: Time series data
            windows: Window sizes (e.g., [7, 30, 90] for 7/30/90 day windows)
            agg_funcs: Aggregation functions (e.g., ['mean', 'sum', 'std'])
        
        Returns:
            DataFrame with rolling aggregations
        """
        if windows is None:
            windows = [7, 30, 90]
        if agg_funcs is None:
            agg_funcs = ['mean', 'sum', 'std']
        
        result = {}
        for window in windows:
            for func in agg_funcs:
                col_name = f"rolling_{window}d_{func}"
                result[col_name] = series.rolling(window=window).agg(func)
        
        return pd.DataFrame(result)
    
    @staticmethod
    def trend_detection(
        series: pd.Series,
        window: int = 30
    ) -> Tuple[float, str]:
        """
        Detect trend in time series using linear regression.
        
        Returns:
            (slope, trend_direction)
        """
        from scipy import stats
        
        x = np.arange(len(series[-window:]))
        y = series[-window:].values
        
        slope, _, _, _, _ = stats.linregress(x, y)
        trend = "increasing" if slope > 0 else "decreasing"
        
        return float(slope), trend
    
    @staticmethod
    def normalize_temporal(timestamps: pd.Series) -> pd.DataFrame:
        """
        Extract and normalize temporal features.
        
        Returns:
            DataFrame with temporal features
        """
        result = {}
        result['hour_of_day'] = timestamps.dt.hour / 24
        result['day_of_week'] = timestamps.dt.dayofweek / 7
        result['day_of_month'] = timestamps.dt.day / 31
        result['month'] = timestamps.dt.month / 12
        result['is_weekend'] = (timestamps.dt.dayofweek >= 5).astype(int)
        
        return pd.DataFrame(result)


class ModelEvaluator:
    """Comprehensive model evaluation utilities."""
    
    @staticmethod
    def regression_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
        """Calculate regression metrics."""
        return {
            'mse': float(mean_squared_error(y_true, y_pred)),
            'rmse': float(np.sqrt(mean_squared_error(y_true, y_pred))),
            'mae': float(mean_absolute_error(y_true, y_pred)),
            'mape': float(np.mean(np.abs((y_true - y_pred) / y_true)) * 100),
        }
    
    @staticmethod
    def classification_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
        """Calculate binary classification metrics."""
        from sklearn.metrics import precision_score, recall_score, accuracy_score, confusion_matrix
        
        return {
            'accuracy': float(accuracy_score(y_true, y_pred)),
            'precision': float(precision_score(y_true, y_pred, zero_division=0)),
            'recall': float(recall_score(y_true, y_pred, zero_division=0)),
            'f1': float(f1_score(y_true, y_pred, zero_division=0)),
        }
    
    @staticmethod
    def ranking_metrics(
        y_true: np.ndarray,
        y_pred: np.ndarray,
        k_values: List[int] = None
    ) -> Dict[str, float]:
        """Calculate ranking metrics (NDCG, Recall@K, etc)."""
        if k_values is None:
            k_values = [5, 10, 20]
        
        metrics = {}
        
        # Simplified NDCG calculation
        for k in k_values:
            top_k_indices = np.argsort(-y_pred)[:k]
            dcg = np.sum(y_true[top_k_indices] / (np.log2(np.arange(1, k + 1) + 1)))
            idcg = np.sum(np.sort(-y_true)[:k] / (np.log2(np.arange(1, k + 1) + 1)))
            ndcg = dcg / idcg if idcg > 0 else 0
            metrics[f'ndcg@{k}'] = float(ndcg)
        
        return metrics
    
    @staticmethod
    def anomaly_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
        """Calculate anomaly detection metrics."""
        from sklearn.metrics import precision_score, recall_score, f1_score
        
        return {
            'precision': float(precision_score(y_true, y_pred, zero_division=0)),
            'recall': float(recall_score(y_true, y_pred, zero_division=0)),
            'f1': float(f1_score(y_true, y_pred, zero_division=0)),
        }
    
    @staticmethod
    def auc_score(y_true: np.ndarray, y_score: np.ndarray) -> float:
        """Calculate ROC AUC score."""
        return float(roc_auc_score(y_true, y_score))


class DataValidator:
    """Data validation utilities for ML pipelines."""
    
    @staticmethod
    def check_data_leakage(
        train_users: set,
        test_users: set
    ) -> Tuple[bool, str]:
        """Check for data leakage between train and test sets."""
        overlap = train_users & test_users
        if overlap:
            return False, f"Data leakage detected: {len(overlap)} users in both sets"
        return True, "No data leakage detected"
    
    @staticmethod
    def check_temporal_ordering(timestamps: pd.Series) -> Tuple[bool, str]:
        """Ensure temporal data is properly ordered."""
        if not timestamps.is_monotonic_increasing:
            return False, "Timestamps not in increasing order"
        return True, "Temporal ordering valid"
    
    @staticmethod
    def detect_drift(
        train_data: np.ndarray,
        test_data: np.ndarray,
        threshold: float = 0.1
    ) -> Tuple[bool, str]:
        """Detect statistical drift between train and test data."""
        from scipy.stats import ks_2samp
        
        p_values = []
        for i in range(train_data.shape[1]):
            _, p_value = ks_2samp(train_data[:, i], test_data[:, i])
            p_values.append(p_value)
        
        drift_detected = np.mean(p_values) < threshold
        msg = f"Drift {'detected' if drift_detected else 'not detected'} (avg p-value: {np.mean(p_values):.4f})"
        
        return drift_detected, msg
    
    @staticmethod
    def validate_features(
        X: np.ndarray,
        feature_names: List[str]
    ) -> Tuple[bool, List[str]]:
        """Validate feature data quality."""
        issues = []
        
        # Check for NaN values
        if np.isnan(X).any():
            issues.append("NaN values detected")
        
        # Check for infinite values
        if np.isinf(X).any():
            issues.append("Infinite values detected")
        
        # Check feature dimensions
        if X.shape[1] != len(feature_names):
            issues.append(f"Feature mismatch: {X.shape[1]} features vs {len(feature_names)} names")
        
        return len(issues) == 0, issues


class HyperparameterTuner:
    """Hyperparameter tuning utilities."""
    
    @staticmethod
    def grid_search(
        model_class,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_val: np.ndarray,
        y_val: np.ndarray,
        param_grid: Dict[str, List[Any]],
        metric_func = None
    ) -> Tuple[Dict[str, Any], float]:
        """
        Simple grid search for hyperparameter tuning.
        
        Returns:
            (best_params, best_score)
        """
        from itertools import product
        
        if metric_func is None:
            metric_func = lambda y_true, y_pred: mean_squared_error(y_true, y_pred)
        
        best_score = float('inf')
        best_params = {}
        results = []
        
        param_names = list(param_grid.keys())
        param_values = list(param_grid.values())
        
        for values in product(*param_values):
            params = dict(zip(param_names, values))
            
            try:
                model = model_class(**params)
                model.train(X_train, y_train)
                y_pred = model.predict(X_val)
                score = metric_func(y_val, y_pred)
                
                results.append((params, score))
                
                if score < best_score:
                    best_score = score
                    best_params = params
                    
            except Exception as e:
                logger.warning(f"Failed to train with params {params}: {e}")
                continue
        
        logger.info(f"Grid search completed. Best score: {best_score:.4f}")
        logger.info(f"Best params: {best_params}")
        
        return best_params, best_score


import os
