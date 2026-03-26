"""
Training Orchestration Service
Manages automated model retraining, versioning, and promotion
"""

import os
import json
import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional
from enum import Enum

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
import sqlalchemy as sa
from sqlalchemy.orm import sessionmaker
from sqlalchemy import create_engine
import redis
from opentelemetry import trace

from .core import MLPipeline, tracer
from .churn_model import ChurnModel
from .anomaly_model import AnomalyDetector
from .engagement_model import EngagementModel

logger = logging.getLogger(__name__)
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))


class ModelStage(str, Enum):
    """Model lifecycle stages"""
    DEVELOPMENT = "development"
    STAGING = "staging"
    PRODUCTION = "production"
    ARCHIVED = "archived"


class TrainingJob:
    """Training job metadata"""
    
    def __init__(
        self,
        job_id: str,
        model_id: str,
        version: str,
        status: str = "pending",
        metrics: Optional[Dict[str, float]] = None,
        error: Optional[str] = None,
        started_at: Optional[str] = None,
        completed_at: Optional[str] = None
    ):
        self.job_id = job_id
        self.model_id = model_id
        self.version = version
        self.status = status
        self.metrics = metrics or {}
        self.error = error
        self.started_at = started_at or datetime.utcnow().isoformat()
        self.completed_at = completed_at
    
    def to_dict(self) -> Dict[str, Any]:
        return {
            "job_id": self.job_id,
            "model_id": self.model_id,
            "version": self.version,
            "status": self.status,
            "metrics": self.metrics,
            "error": self.error,
            "started_at": self.started_at,
            "completed_at": self.completed_at
        }


class TrainingOrchestrator:
    """Orchestrates model training pipelines"""
    
    def __init__(
        self,
        db_url: str,
        redis_url: str = "redis://redis:6379"
    ):
        self.engine = create_engine(
            db_url,
            pool_pre_ping=True,
            connect_args={"connect_timeout": int(os.getenv("DB_CONNECT_TIMEOUT", "2"))},
        )
        self.SessionLocal = sessionmaker(bind=self.engine)
        self.redis_client = redis.from_url(
            redis_url,
            socket_connect_timeout=float(os.getenv("REDIS_CONNECT_TIMEOUT", "1")),
            socket_timeout=float(os.getenv("REDIS_SOCKET_TIMEOUT", "1")),
        )
        self.pipeline = MLPipeline(db_url, redis_url)
        
        # Initialize models
        self.models = {
            "churn_prediction": ChurnModel(self.pipeline),
            "anomaly_detection": AnomalyDetector(self.pipeline),
            "engagement_prediction": EngagementModel(self.pipeline)
        }
        
        # Initialize scheduler
        self.scheduler = BackgroundScheduler()
        self._initialize_jobs()

    @staticmethod
    def _load_cached_json(payload: Any) -> Dict[str, Any]:
        if payload is None:
            return {}
        if isinstance(payload, bytes):
            payload = payload.decode("utf-8")
        if isinstance(payload, str):
            return json.loads(payload)
        return {}
    
    def _initialize_jobs(self):
        """Initialize scheduled training jobs"""
        # Daily model retraining at 2 AM UTC
        self.scheduler.add_job(
            self.train_all_models,
            CronTrigger(hour=2, minute=0),
            id="daily_retrain",
            name="Daily model retraining",
            replace_existing=True
        )
        
        # Hourly anomaly detection (more frequent)
        self.scheduler.add_job(
            self.train_model,
            CronTrigger(minute=0),
            args=["anomaly_detection"],
            id="hourly_anomaly",
            name="Hourly anomaly detection retraining",
            replace_existing=True
        )
        
        # Weekly model evaluation
        self.scheduler.add_job(
            self.evaluate_models,
            CronTrigger(day_of_week=0, hour=3, minute=0),
            id="weekly_eval",
            name="Weekly model evaluation",
            replace_existing=True
        )
        
        logger.info("Training jobs initialized")
    
    def start(self):
        """Start the scheduler"""
        if not self.scheduler.running:
            self.scheduler.start()
            logger.info("Training orchestrator started")
    
    def stop(self):
        """Stop the scheduler"""
        if self.scheduler.running:
            self.scheduler.shutdown()
            logger.info("Training orchestrator stopped")
    
    def train_model(
        self,
        model_id: str,
        hyperparams: Optional[Dict[str, Any]] = None
    ) -> TrainingJob:
        """
        Train a single model
        
        Args:
            model_id: Model identifier
            hyperparams: Custom hyperparameters
            
        Returns:
            TrainingJob object
        """
        with tracer.start_as_current_span("train_model") as span:
            job_id = f"{model_id}_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}"
            job = TrainingJob(job_id, model_id, "", status="running")
            session = None
            
            try:
                span.set_attribute("model_id", model_id)
                span.set_attribute("job_id", job_id)
                
                session = self.SessionLocal()
                
                if model_id == "churn_prediction":
                    version, metrics = self.models["churn_prediction"].train(
                        session,
                        hyperparams=hyperparams
                    )
                elif model_id == "anomaly_detection":
                    version, metrics = self.models["anomaly_detection"].train(
                        session,
                        contamination=hyperparams.get("contamination", 0.05) if hyperparams else 0.05
                    )
                elif model_id == "engagement_prediction":
                    version, metrics = self.models["engagement_prediction"].train(
                        session,
                        hyperparams=hyperparams
                    )
                else:
                    raise ValueError(f"Unknown model: {model_id}")
                
                job.version = version
                job.status = "completed"
                job.metrics = metrics
                job.completed_at = datetime.utcnow().isoformat()
                
                # Cache job info
                self._cache_job(job)
                
                logger.info(f"Training completed: {job_id}")
                span.set_attribute("status", "completed")
                span.set_attribute("version", version)
            
            except Exception as e:
                logger.error(f"Training failed: {e}")
                job.status = "failed"
                job.error = str(e)
                job.completed_at = datetime.utcnow().isoformat()
                self._cache_job(job)
                span.record_exception(e)
            finally:
                if session is not None:
                    session.close()
            
            return job
    
    def train_all_models(self, hyperparams: Optional[Dict[str, Dict[str, Any]]] = None):
        """
        Train all models in parallel
        
        Args:
            hyperparams: Per-model hyperparameters
        """
        with tracer.start_as_current_span("train_all_models"):
            logger.info("Starting full model retraining")
            
            jobs = {}
            for model_id in self.models.keys():
                params = hyperparams.get(model_id) if hyperparams else None
                jobs[model_id] = self.train_model(model_id, params)
            
            # Log results
            for model_id, job in jobs.items():
                if job.status == "completed":
                    logger.info(f"{model_id}: SUCCESS - v{job.version}")
                else:
                    logger.error(f"{model_id}: FAILED - {job.error}")
            
            return jobs
    
    def evaluate_models(self) -> Dict[str, Any]:
        """
        Evaluate current models against baseline
        
        Args:
            Returns: Evaluation results
        """
        with tracer.start_as_current_span("evaluate_models"):
            logger.info("Starting model evaluation")
            
            evaluation = {}
            session = self.SessionLocal()
            
            for model_id, model in self.models.items():
                try:
                    # Load current model metrics
                    try:
                        _, _, metadata = self.pipeline.load_model(
                            model_id,
                            model.current_version or "latest"
                        )
                        current_metrics = metadata.metrics
                    except:
                        current_metrics = {}
                    
                    # Get baseline
                    baseline_key = f"model:{model_id}:baseline:metrics"
                    baseline_data = self.redis_client.get(baseline_key)
                    baseline_metrics = self._load_cached_json(baseline_data)
                    
                    # Compare
                    comparison = {}
                    for metric in current_metrics:
                        if metric in baseline_metrics:
                            improvement = (
                                (current_metrics[metric] - baseline_metrics[metric]) 
                                / abs(baseline_metrics[metric]) * 100
                            ) if baseline_metrics[metric] != 0 else 0
                            comparison[metric] = {
                                "baseline": baseline_metrics[metric],
                                "current": current_metrics[metric],
                                "improvement_pct": improvement
                            }
                    
                    evaluation[model_id] = {
                        "status": "evaluated",
                        "comparison": comparison,
                        "recommendation": self._get_eval_recommendation(comparison)
                    }
                
                except Exception as e:
                    logger.error(f"Evaluation failed for {model_id}: {e}")
                    evaluation[model_id] = {
                        "status": "error",
                        "error": str(e)
                    }
            
            session.close()
            return evaluation
    
    def promote_model(
        self,
        model_id: str,
        version: str,
        stage: ModelStage = ModelStage.PRODUCTION
    ) -> Dict[str, Any]:
        """
        Promote model to new stage
        
        Args:
            model_id: Model identifier
            version: Model version
            stage: Target stage
            
        Returns:
            Promotion result
        """
        with tracer.start_as_current_span("promote_model"):
            try:
                # Load model to verify
                model, scaler, metadata = self.pipeline.load_model(model_id, version)
                
                # Update metadata
                metadata.version = stage.value
                
                # Cache promotion info
                promotion_key = f"model:{model_id}:{stage.value}:promoted_at"
                self.redis_client.setex(
                    promotion_key,
                    86400 * 30,  # 30 days
                    datetime.utcnow().isoformat()
                )
                
                # Log promotion
                logger.info(f"Promoted {model_id} v{version} to {stage.value}")
                
                return {
                    "model_id": model_id,
                    "version": version,
                    "stage": stage.value,
                    "promoted_at": datetime.utcnow().isoformat(),
                    "status": "success"
                }
            
            except Exception as e:
                logger.error(f"Promotion failed: {e}")
                return {
                    "model_id": model_id,
                    "version": version,
                    "stage": stage.value,
                    "status": "failed",
                    "error": str(e)
                }
    
    def get_job_history(
        self,
        model_id: Optional[str] = None,
        limit: int = 100
    ) -> List[Dict[str, Any]]:
        """
        Get training job history
        
        Args:
            model_id: Filter by model (None = all)
            limit: Max results
            
        Returns:
            List of job records
        """
        history = []
        
        # Scan Redis for job records
        pattern = f"job:{model_id or '*'}:*" if model_id else "job:*:*"
        
        for key in self.redis_client.scan_iter(match=pattern, count=limit):
            job_data = self.redis_client.get(key)
            if job_data:
                history.append(self._load_cached_json(job_data))
        
        # Sort by started_at descending
        history.sort(
            key=lambda x: x.get("started_at", ""),
            reverse=True
        )
        
        return history[:limit]
    
    def get_model_versions(self, model_id: str) -> List[Dict[str, Any]]:
        """
        Get available model versions
        
        Args:
            model_id: Model identifier
            
        Returns:
            List of version info
        """
        versions = []
        
        # Scan for model metadata
        pattern = f"model:{model_id}:*:metadata"
        
        for key in self.redis_client.scan_iter(match=pattern):
            metadata = self.redis_client.get(key)
            if metadata:
                versions.append(self._load_cached_json(metadata))
        
        # Sort by created_at descending
        versions.sort(
            key=lambda x: x.get("created_at", ""),
            reverse=True
        )
        
        return versions
    
    def _cache_job(self, job: TrainingJob):
        """Cache job info in Redis"""
        job_key = f"job:{job.model_id}:{job.job_id}"
        try:
            self.redis_client.setex(
                job_key,
                86400 * 7,  # 7 days retention
                json.dumps(job.to_dict())
            )
        except Exception as error:
            logger.warning("Failed to cache job %s: %s", job.job_id, error)
    
    @staticmethod
    def _get_eval_recommendation(comparison: Dict[str, Any]) -> str:
        """Get evaluation recommendation based on metrics"""
        if not comparison:
            return "Insufficient data for evaluation"
        
        improvements = []
        for metric, data in comparison.items():
            if data.get("improvement_pct", 0) > 5:
                improvements.append(f"{metric}: +{data['improvement_pct']:.1f}%")
        
        if improvements:
            return f"Performance improved: {', '.join(improvements[:2])}"
        elif any(data.get("improvement_pct", 0) < -5 for data in comparison.values()):
            return "Performance degraded - consider reverting"
        else:
            return "Performance stable"


def main():
    """Initialize and run orchestrator"""
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql://viralvine:password@postgres:5432/viralvine",
    )
    redis_url = os.getenv("REDIS_URL", "redis://redis:6379")
    run_initial_training = os.getenv("RUN_INITIAL_TRAINING", "true").lower() in {"1", "true", "yes", "on"}

    orchestrator = TrainingOrchestrator(
        db_url=database_url,
        redis_url=redis_url,
    )
    
    orchestrator.start()
    
    # Train models immediately on startup
    if run_initial_training:
        logger.info("Running initial training")
        try:
            orchestrator.train_all_models()
        except Exception as error:
            logger.exception("Initial training failed, continuing scheduler startup: %s", error)
    
    # Keep running
    try:
        import time
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        orchestrator.stop()


if __name__ == "__main__":
    main()
