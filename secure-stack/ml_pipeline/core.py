"""
ML Pipeline Core Infrastructure
Handles model training, evaluation, versioning, and serving
"""

import os
import json
import hashlib
import pickle
import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional, Tuple, Union
from pathlib import Path
import warnings

import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler, RobustScaler, LabelEncoder
from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    roc_auc_score, precision_score, recall_score, f1_score,
    mean_absolute_error, mean_squared_error, r2_score
)
import joblib
import mlflow
import mlflow.sklearn
import mlflow.xgboost
from optuna.pruners import MedianPruner
from optuna.samplers import TPESampler
import sqlalchemy as sa
from sqlalchemy.orm import sessionmaker
import redis
from opentelemetry import trace, metrics
from opentelemetry.exporter.jaeger.thrift import JaegerExporter
from opentelemetry.sdk.resources import SERVICE_NAME, Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from pydantic import BaseModel

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Configure telemetry
_tracer_provider = TracerProvider(
    resource=Resource.create({SERVICE_NAME: "ml-pipeline"})
)
trace.set_tracer_provider(_tracer_provider)
_jaeger_host = os.getenv("JAEGER_AGENT_HOST", "")
if _jaeger_host:
    _jaeger_exporter = JaegerExporter(
        agent_host_name=_jaeger_host,
        agent_port=int(os.getenv("JAEGER_AGENT_PORT", "6831")),
    )
    _tracer_provider.add_span_processor(
        BatchSpanProcessor(_jaeger_exporter)
    )
    logger.info(f"Jaeger tracing enabled: {_jaeger_host}")
else:
    logger.info("Jaeger tracing disabled (set JAEGER_AGENT_HOST to enable)")
tracer = trace.get_tracer(__name__)


class ModelMetadata(BaseModel):
    """Model metadata for versioning and lineage"""
    model_id: str
    model_type: str
    version: str
    created_at: str
    trained_at: str
    features: List[str]
    target: str
    metrics: Dict[str, float]
    training_rows: int
    feature_importance: Dict[str, float]
    hyperparameters: Dict[str, Any]
    data_hash: str
    framework: str


class MLPipeline:
    """Core ML training and evaluation pipeline"""

    def __init__(self, db_url: str, redis_url: str = "redis://redis:6379"):
        """
        Initialize ML pipeline with database and cache connections
        
        Args:
            db_url: PostgreSQL connection URL
            redis_url: Redis connection URL
        """
        self.engine = sa.create_engine(db_url)
        self.SessionLocal = sessionmaker(bind=self.engine)
        self.redis_client = redis.from_url(redis_url)
        self.mlflow_tracking_uri = os.getenv("MLFLOW_TRACKING_URI", "http://mlflow:5000")
        mlflow.set_tracking_uri(self.mlflow_tracking_uri)
        
        # Model registry paths
        self.model_registry = Path("/models")
        self.model_registry.mkdir(exist_ok=True)
        
    def load_training_data(
        self,
        query: str,
        params: Optional[Dict] = None
    ) -> Tuple[pd.DataFrame, str]:
        """
        Load training data from database
        
        Args:
            query: SQL query to fetch training data
            params: Query parameters
            
        Returns:
            Tuple of (DataFrame, data_hash)
        """
        with tracer.start_as_current_span("load_training_data") as span:
            try:
                with self.engine.connect() as conn:
                    df = pd.read_sql(query, conn, params=params)
                
                # Calculate data hash for reproducibility
                data_hash = hashlib.sha256(
                    np.array(pd.util.hash_pandas_object(df, index=True), dtype=np.uint64).tobytes()
                ).hexdigest()[:12]
                
                span.set_attribute("rows_loaded", len(df))
                span.set_attribute("features", df.shape[1])
                span.set_attribute("data_hash", data_hash)
                
                logger.info(f"Loaded {len(df)} rows, {df.shape[1]} features, hash={data_hash}")
                return df, data_hash
            except Exception as e:
                logger.error(f"Failed to load training data: {e}")
                span.record_exception(e)
                raise

    def preprocess_features(
        self,
        df: pd.DataFrame,
        feature_cols: List[str],
        target_col: str,
        fit_scaler: bool = True,
        scaler: Optional[StandardScaler] = None
    ) -> Tuple[np.ndarray, np.ndarray, Dict[str, Any]]:
        """
        Preprocess features for model training
        
        Args:
            df: Input DataFrame
            feature_cols: List of feature columns
            target_col: Target column name
            fit_scaler: Whether to fit new scaler
            scaler: Existing scaler (if not fitting new)
            
        Returns:
            Tuple of (X, y, preprocessing_info)
        """
        with tracer.start_as_current_span("preprocess_features"):
            # Handle missing values
            df_clean = df[feature_cols + [target_col]].dropna()
            logger.info(f"Removed {len(df) - len(df_clean)} rows with missing values")
            
            X = df_clean[feature_cols].values.astype(np.float32)
            y = df_clean[target_col].to_numpy()
            
            # Scale features
            if fit_scaler:
                scaler = StandardScaler()
                X = scaler.fit_transform(X)
            else:
                if scaler is None:
                    raise ValueError("Scaler required when fit_scaler=False")
                X = scaler.transform(X)
            
            _mean = getattr(scaler, 'mean_', None)
            _std = getattr(scaler, 'scale_', None)
            preprocessing_info = {
                "n_features": len(feature_cols),
                "n_samples": len(X),
                "scaler_mean": _mean.tolist() if _mean is not None else None,
                "scaler_std": _std.tolist() if _std is not None else None,
            }
            
            return X, y, preprocessing_info

    def split_data(
        self,
        X: np.ndarray,
        y: np.ndarray,
        test_size: float = 0.2,
        stratify: bool = True
    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """
        Split data into train/test sets
        
        Args:
            X: Features
            y: Target
            test_size: Proportion for test set
            stratify: Use stratified split for classification
            
        Returns:
            Tuple of (X_train, X_test, y_train, y_test)
        """
        with tracer.start_as_current_span("split_data"):
            stratify_arg = y if stratify and len(np.unique(y)) <= 10 else None
            X_train, X_test, y_train, y_test = train_test_split(
                X, y,
                test_size=test_size,
                random_state=42,
                stratify=stratify_arg
            )
            logger.info(f"Split: train={len(X_train)}, test={len(X_test)}")
            return X_train, X_test, y_train, y_test

    def train_model(
        self,
        model,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_test: np.ndarray,
        y_test: np.ndarray,
        model_type: str,
        hyperparams: Dict[str, Any]
    ) -> Tuple[Any, Dict[str, float]]:
        """
        Train model with validation
        
        Args:
            model: Scikit-learn compatible model
            X_train: Training features
            y_train: Training targets
            X_test: Test features
            y_test: Test targets
            model_type: Type of model (classification/regression)
            hyperparams: Hyperparameters used
            
        Returns:
            Tuple of (trained_model, metrics)
        """
        with tracer.start_as_current_span("train_model") as span:
            span.set_attribute("model_type", model_type)
            span.set_attribute("hyperparams", str(hyperparams))
            
            # Train
            model.fit(X_train, y_train)
            train_pred = model.predict(X_train)
            test_pred = model.predict(X_test)
            
            # Calculate metrics
            metrics = {}
            
            if model_type == "classification":
                train_classes = np.unique(y_train)
                test_classes = np.unique(y_test)
                train_prob = model.predict_proba(X_train)[:, 1]
                test_prob = model.predict_proba(X_test)[:, 1]

                if len(train_classes) > 1:
                    metrics["train_auc"] = float(roc_auc_score(y_train, train_prob))
                else:
                    logger.warning("Skipping train AUC: only one class present in y_train")

                if len(test_classes) > 1:
                    metrics["test_auc"] = float(roc_auc_score(y_test, test_prob))
                else:
                    logger.warning("Skipping test AUC: only one class present in y_test")

                metrics["train_f1"] = float(f1_score(y_train, train_pred, zero_division=0))
                metrics["test_f1"] = float(f1_score(y_test, test_pred, zero_division=0))
                metrics["precision"] = float(precision_score(y_test, test_pred, zero_division=0))
                metrics["recall"] = float(recall_score(y_test, test_pred, zero_division=0))
            else:  # regression
                metrics["train_rmse"] = float(np.sqrt(mean_squared_error(y_train, train_pred)))
                metrics["test_rmse"] = float(np.sqrt(mean_squared_error(y_test, test_pred)))
                metrics["train_mae"] = float(mean_absolute_error(y_train, train_pred))
                metrics["test_mae"] = float(mean_absolute_error(y_test, test_pred))
                metrics["test_r2"] = float(r2_score(y_test, test_pred))
            
            metrics["n_train"] = len(X_train)
            metrics["n_test"] = len(X_test)
            
            for key, value in metrics.items():
                span.set_attribute(key, value)
                logger.info(f"{key}: {value}")
            
            return model, metrics

    def get_feature_importance(
        self,
        model,
        feature_names: List[str]
    ) -> Dict[str, float]:
        """
        Extract feature importance from model
        
        Args:
            model: Trained model
            feature_names: List of feature names
            
        Returns:
            Dict mapping feature names to importance scores
        """
        with tracer.start_as_current_span("get_feature_importance"):
            importance = {}
            
            if hasattr(model, "feature_importances_"):
                # Tree-based models
                importances = model.feature_importances_
            elif hasattr(model, "coef_"):
                # Linear models
                importances = np.abs(model.coef_[0] if len(model.coef_.shape) > 1 else model.coef_)
            else:
                logger.warning(f"No feature importance available for {type(model).__name__}")
                return {}
            
            # Normalize
            importances = importances / np.sum(importances)
            
            for name, imp in zip(feature_names, importances):
                importance[name] = float(imp)
            
            # Sort by importance
            importance = dict(sorted(importance.items(), key=lambda x: x[1], reverse=True))
            return importance

    def save_model(
        self,
        model,
        model_id: str,
        version: str,
        features: List[str],
        target: str,
        metrics: Dict[str, float],
        hyperparams: Dict[str, Any],
        data_hash: str,
        scaler: Union[StandardScaler, RobustScaler],
        model_type: str
    ) -> ModelMetadata:
        """
        Save model with metadata
        
        Args:
            model: Trained model
            model_id: Unique model identifier
            version: Model version
            features: Feature names
            target: Target variable name
            metrics: Model metrics
            hyperparams: Hyperparameters
            data_hash: Hash of training data
            scaler: Feature scaler
            model_type: Model type (classification/regression)
            
        Returns:
            ModelMetadata object
        """
        with tracer.start_as_current_span("save_model") as span:
            model_dir = self.model_registry / model_id / version
            model_dir.mkdir(parents=True, exist_ok=True)
            
            # Save model
            model_path = model_dir / "model.pkl"
            joblib.dump(model, model_path)
            
            # Save scaler
            scaler_path = model_dir / "scaler.pkl"
            joblib.dump(scaler, scaler_path)
            
            # Create metadata
            feature_importance = self.get_feature_importance(model, features)
            
            metadata = ModelMetadata(
                model_id=model_id,
                model_type=model_type,
                version=version,
                created_at=datetime.utcnow().isoformat(),
                trained_at=datetime.utcnow().isoformat(),
                features=features,
                target=target,
                metrics=metrics,
                training_rows=int(metrics.get("n_train", 0)),
                feature_importance=feature_importance,
                hyperparameters=hyperparams,
                data_hash=data_hash,
                framework="sklearn"
            )
            
            # Save metadata
            metadata_path = model_dir / "metadata.json"
            with open(metadata_path, "w") as f:
                json.dump(metadata.model_dump(), f, indent=2)
            
            # Cache in Redis
            cache_key = f"model:{model_id}:{version}:metadata"
            self.redis_client.setex(
                cache_key,
                86400,  # 24 hours
                json.dumps(metadata.model_dump())
            )
            
            span.set_attribute("model_id", model_id)
            span.set_attribute("version", version)
            span.set_attribute("features", len(features))
            logger.info(f"Model saved: {model_id}/{version}")
            
            return metadata

    def load_model(
        self,
        model_id: str,
        version: str
    ) -> Tuple[Any, StandardScaler, ModelMetadata]:
        """
        Load model from registry
        
        Args:
            model_id: Model identifier
            version: Model version ("latest" resolves to newest saved version)
            
        Returns:
            Tuple of (model, scaler, metadata)
        """
        with tracer.start_as_current_span("load_model"):
            model_base = self.model_registry / model_id

            # Resolve "latest" to the newest version directory
            if version == "latest":
                candidates = sorted(
                    [d for d in model_base.iterdir() if d.is_dir()],
                    key=lambda d: d.name
                )
                if not candidates:
                    raise FileNotFoundError(
                        f"No saved versions found for model '{model_id}' in {model_base}"
                    )
                version = candidates[-1].name
                logger.info(f"Resolved 'latest' for {model_id} → {version}")

            model_dir = model_base / version
            
            # Load model
            model_path = model_dir / "model.pkl"
            model = joblib.load(model_path)
            
            # Load scaler
            scaler_path = model_dir / "scaler.pkl"
            scaler = joblib.load(scaler_path)
            
            # Load metadata
            metadata_path = model_dir / "metadata.json"
            with open(metadata_path, "r") as f:
                metadata_dict = json.load(f)
            metadata = ModelMetadata(**metadata_dict)
            
            logger.info(f"Loaded model: {model_id}/{version}")
            return model, scaler, metadata

    def register_model(
        self,
        model_id: str,
        version: str,
        metrics: Dict[str, float],
        production: bool = False
    ) -> None:
        """
        Register model in MLflow
        
        Args:
            model_id: Model identifier
            version: Model version
            metrics: Model metrics
            production: Whether to promote to production
        """
        with tracer.start_as_current_span("register_model"):
            with mlflow.start_run(run_name=f"{model_id}-{version}"):
                # Log metrics
                for metric_name, metric_value in metrics.items():
                    mlflow.log_metric(metric_name, metric_value)
                
                # Load and log model
                model_dir = self.model_registry / model_id / version
                mlflow.sklearn.log_model(  # type: ignore[attr-defined]
                    joblib.load(model_dir / "model.pkl"),
                    artifact_path="model"
                )
                
                # Log tags
                mlflow.set_tag("model_id", model_id)
                mlflow.set_tag("version", version)
                if production:
                    mlflow.set_tag("stage", "Production")
                
                logger.info(f"Registered model: {model_id}/{version}")


class ModelEvaluator:
    """Evaluate model performance and generate insights"""
    
    def __init__(self, redis_client):
        self.redis_client = redis_client
    
    def eval_against_baseline(
        self,
        current_metrics: Dict[str, float],
        baseline_version: str,
        model_id: str
    ) -> Dict[str, Any]:
        """
        Compare current model against baseline
        
        Args:
            current_metrics: Metrics for current model
            baseline_version: Baseline model version
            model_id: Model identifier
            
        Returns:
            Dict with comparison results
        """
        with tracer.start_as_current_span("eval_against_baseline"):
            # Get baseline from cache/registry
            baseline_key = f"model:{model_id}:{baseline_version}:metrics"
            baseline_data = self.redis_client.get(baseline_key)
            
            if not baseline_data:
                logger.warning(f"Baseline {baseline_version} not found")
                return {"error": "Baseline not found"}
            
            baseline_metrics = json.loads(baseline_data)
            
            # Compare key metrics
            comparison = {}
            for metric in ["test_auc", "test_f1", "test_rmse"]:
                if metric in current_metrics and metric in baseline_metrics:
                    improvement = (current_metrics[metric] - baseline_metrics[metric]) / baseline_metrics[metric]
                    comparison[metric] = {
                        "baseline": baseline_metrics[metric],
                        "current": current_metrics[metric],
                        "improvement_pct": improvement * 100
                    }
            
            return comparison


def main():
    """Example usage"""
    import xgboost as xgb
    
    # Initialize pipeline
    pipeline = MLPipeline(
        db_url="postgresql://user:password@postgres:5432/viralvine"
    )
    
    logger.info("ML Pipeline initialized successfully")


if __name__ == "__main__":
    main()
