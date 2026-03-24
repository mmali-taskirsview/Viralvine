"""
ML Model Training Jobs
Phase 16: ML Models & Advanced Analytics

Kubernetes Job definitions for automated model training pipelines.
"""

import logging
import json
import asyncpg
from datetime import datetime
from typing import Dict, List, Optional
import pandas as pd
from enum import Enum

logger = logging.getLogger(__name__)


class TrainingJobStatus(Enum):
    """Training job lifecycle status."""
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class CollaborativeFilteringTrainer:
    """Training pipeline for collaborative filtering model."""
    
    def __init__(
        self,
        db_host: str,
        db_port: int,
        db_name: str,
        db_user: str,
        db_password: str,
        n_factors: int = 100,
        n_iterations: int = 20,
        regularization: float = 0.01
    ):
        self.db_host = db_host
        self.db_port = db_port
        self.db_name = db_name
        self.db_user = db_user
        self.db_password = db_password
        self.n_factors = n_factors
        self.n_iterations = n_iterations
        self.regularization = regularization
        
        self.model = None
        self.training_metrics = {}
    
    async def prepare_data(self) -> pd.DataFrame:
        """Fetch interaction data from database."""
        logger.info("Preparing collaborative filtering training data...")
        
        conn = await asyncpg.connect(
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            user=self.db_user,
            password=self.db_password
        )
        
        try:
            # Fetch recent interactions (last 90 days)
            query = """
                SELECT 
                    user_id,
                    item_id,
                    COUNT(*) as implicit_feedback
                FROM analytics_events
                WHERE event_type IN ('view', 'like', 'share', 'comment')
                    AND timestamp > NOW() - INTERVAL '90 days'
                GROUP BY user_id, item_id
            """
            
            rows = await conn.fetch(query)
            
            data = [{
                'user_id': row['user_id'],
                'item_id': row['item_id'],
                'implicit_feedback': row['implicit_feedback']
            } for row in rows]
            
            logger.info(f"Fetched {len(data)} interaction records")
            
            return pd.DataFrame(data)
            
        finally:
            await conn.close()
    
    async def train(self) -> Dict[str, any]:
        """Execute training pipeline."""
        logger.info("Starting collaborative filtering training job")
        
        # Prepare data
        interactions = await self.prepare_data()
        
        # Import here to avoid circular imports
        from ml_models.collaborative_filtering import CollaborativeFiltering
        
        # Create and train model
        self.model = CollaborativeFiltering(
            n_factors=self.n_factors,
            n_iterations=self.n_iterations,
            regularization=self.regularization
        )
        
        self.training_metrics = self.model.train(interactions)
        
        # Save model
        model_path = f"/models/collaborative_filtering/{datetime.utcnow().isoformat()}"
        self.model.save(model_path)
        
        logger.info(f"Model saved to {model_path}")
        
        return {
            'status': 'completed',
            'training_metrics': self.training_metrics,
            'model_path': model_path,
            'timestamp': datetime.utcnow().isoformat()
        }


class NeuralTrainer:
    """Training pipeline for neural recommendation model."""
    
    def __init__(
        self,
        db_host: str,
        db_port: int,
        db_name: str,
        db_user: str,
        db_password: str,
        embedding_dim: int = 64,
        hidden_layers: List[int] = None,
        epochs: int = 10,
        batch_size: int = 32
    ):
        self.db_host = db_host
        self.db_port = db_port
        self.db_name = db_name
        self.db_user = db_user
        self.db_password = db_password
        self.embedding_dim = embedding_dim
        self.hidden_layers = hidden_layers or [256, 128, 64]
        self.epochs = epochs
        self.batch_size = batch_size
        
        self.model = None
        self.training_metrics = {}
    
    async def prepare_data(self) -> tuple:
        """Fetch and prepare training data for neural model."""
        logger.info("Preparing neural model training data...")
        
        conn = await asyncpg.connect(
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            user=self.db_user,
            password=self.db_password
        )
        
        try:
            query = """
                SELECT 
                    ae.user_id,
                    ae.item_id,
                    ae.engagement_duration > 10 as engaged
                FROM analytics_events ae
                WHERE ae.timestamp > NOW() - INTERVAL '60 days'
                LIMIT 100000
            """
            
            rows = await conn.fetch(query)
            
            data = {
                'user_id': [row['user_id'] for row in rows],
                'item_id': [row['item_id'] for row in rows],
            }
            
            X = pd.DataFrame(data)
            y = pd.Series([row['engaged'] for row in rows], name='engagement')
            
            logger.info(f"Prepared {len(X)} training samples")
            
            return X, y
            
        finally:
            await conn.close()
    
    async def train(self) -> Dict[str, any]:
        """Execute neural network training."""
        logger.info("Starting neural model training job")
        
        X, y = await self.prepare_data()
        
        from ml_models.neural_recommendation import NeuralRecommendationModel
        
        self.model = NeuralRecommendationModel(
            embedding_dim=self.embedding_dim,
            hidden_layers=self.hidden_layers,
            epochs=self.epochs,
            batch_size=self.batch_size
        )
        
        self.training_metrics = self.model.train(X, y)
        
        # Save model
        model_path = f"/models/neural_recommendation/{datetime.utcnow().isoformat()}"
        self.model.save(model_path)
        
        logger.info(f"Model saved to {model_path}")
        
        return {
            'status': 'completed',
            'training_metrics': self.training_metrics,
            'model_path': model_path,
            'timestamp': datetime.utcnow().isoformat()
        }


class ChurnPredictionTrainer:
    """Training pipeline for churn prediction model."""
    
    def __init__(
        self,
        db_host: str,
        db_port: int,
        db_name: str,
        db_user: str,
        db_password: str,
        use_xgboost: bool = True
    ):
        self.db_host = db_host
        self.db_port = db_port
        self.db_name = db_name
        self.db_user = db_user
        self.db_password = db_password
        self.use_xgboost = use_xgboost
        
        self.model = None
        self.training_metrics = {}
    
    async def prepare_data(self) -> tuple:
        """Fetch user activity for churn training."""
        logger.info("Preparing churn prediction training data...")
        
        conn = await asyncpg.connect(
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            user=self.db_user,
            password=self.db_password
        )
        
        try:
            query = """
                SELECT 
                    user_id,
                    timestamp as activity_date,
                    event_type as activity_type,
                    followers,
                    following,
                    engagement_score,
                    content_category
                FROM analytics_events
                WHERE timestamp > NOW() - INTERVAL '120 days'
                ORDER BY user_id, timestamp
            """
            
            rows = await conn.fetch(query)
            
            activity_data = pd.DataFrame(rows)
            activity_data['activity_date'] = pd.to_datetime(activity_data['activity_date'])
            
            logger.info(f"Fetched {len(activity_data)} activity records for {activity_data['user_id'].nunique()} users")
            
            return activity_data
            
        finally:
            await conn.close()
    
    async def train(self) -> Dict[str, any]:
        """Execute churn prediction training."""
        logger.info("Starting churn prediction training job")
        
        activity_data = await self.prepare_data()
        
        from ml_models.churn_prediction import ChurnPredictionModel
        
        self.model = ChurnPredictionModel(use_xgboost=self.use_xgboost)
        
        # Create features and labels
        X, _ = self.model.create_features(activity_data)
        y = self.model.create_labels(activity_data)
        
        # Align indices
        y.index = X.index
        y = y[X.index]
        
        # Train
        self.training_metrics = self.model.train(X, y)
        
        # Save model
        model_path = f"/models/churn_prediction/{datetime.utcnow().isoformat()}"
        self.model.save(model_path)
        
        logger.info(f"Model saved to {model_path}")
        
        return {
            'status': 'completed',
            'training_metrics': self.training_metrics,
            'model_path': model_path,
            'timestamp': datetime.utcnow().isoformat()
        }


class AnomalyDetectionTrainer:
    """Training pipeline for anomaly detection model."""
    
    def __init__(
        self,
        db_host: str,
        db_port: int,
        db_name: str,
        db_user: str,
        db_password: str,
        contamination: float = 0.05,
        sensitivity: float = 0.8
    ):
        self.db_host = db_host
        self.db_port = db_port
        self.db_name = db_name
        self.db_user = db_user
        self.db_password = db_password
        self.contamination = contamination
        self.sensitivity = sensitivity
        
        self.model = None
        self.training_metrics = {}
    
    async def prepare_data(self) -> pd.DataFrame:
        """Fetch user behavior metrics for anomaly detection."""
        logger.info("Preparing anomaly detection training data...")
        
        conn = await asyncpg.connect(
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            user=self.db_user,
            password=self.db_password
        )
        
        try:
            query = """
                SELECT 
                    user_id,
                    requests_per_sec,
                    inter_request_time_std,
                    action_frequency,
                    content_similarity,
                    response_time_ms
                FROM user_behavior_metrics
                WHERE metric_date > NOW() - INTERVAL '30 days'
            """
            
            rows = await conn.fetch(query)
            
            behavior_data = pd.DataFrame(rows)
            
            logger.info(f"Prepared {len(behavior_data)} user behavior records")
            
            return behavior_data
            
        finally:
            await conn.close()
    
    async def train(self) -> Dict[str, any]:
        """Execute anomaly detection training."""
        logger.info("Starting anomaly detection training job")
        
        behavior_data = await self.prepare_data()
        
        from ml_models.anomaly_detection import AnomalyDetectionModel
        
        self.model = AnomalyDetectionModel(
            contamination=self.contamination,
            sensitivity=self.sensitivity
        )
        
        self.training_metrics = self.model.train(behavior_data)
        
        # Save model
        model_path = f"/models/anomaly_detection/{datetime.utcnow().isoformat()}"
        self.model.save(model_path)
        
        logger.info(f"Model saved to {model_path}")
        
        return {
            'status': 'completed',
            'training_metrics': self.training_metrics,
            'model_path': model_path,
            'timestamp': datetime.utcnow().isoformat()
        }


class ModelTrainingScheduler:
    """Orchestrates scheduled model training jobs."""
    
    def __init__(self, db_config: Dict[str, str]):
        self.db_config = db_config
        self.jobs = {}
    
    async def run_all_trainers(self) -> Dict[str, Dict[str, any]]:
        """Run all model trainers in sequence."""
        results = {}
        
        logger.info("Starting scheduled model training")
        
        # Train collaborative filtering
        try:
            cf_trainer = CollaborativeFilteringTrainer(**self.db_config)
            results['collaborative_filtering'] = await cf_trainer.train()
        except Exception as e:
            logger.error(f"CF training failed: {e}")
            results['collaborative_filtering'] = {'status': 'failed', 'error': str(e)}
        
        # Train neural model
        try:
            neural_trainer = NeuralTrainer(**self.db_config)
            results['neural_recommendation'] = await neural_trainer.train()
        except Exception as e:
            logger.error(f"Neural training failed: {e}")
            results['neural_recommendation'] = {'status': 'failed', 'error': str(e)}
        
        # Train churn prediction
        try:
            churn_trainer = ChurnPredictionTrainer(**self.db_config)
            results['churn_prediction'] = await churn_trainer.train()
        except Exception as e:
            logger.error(f"Churn training failed: {e}")
            results['churn_prediction'] = {'status': 'failed', 'error': str(e)}
        
        # Train anomaly detection
        try:
            anomaly_trainer = AnomalyDetectionTrainer(**self.db_config)
            results['anomaly_detection'] = await anomaly_trainer.train()
        except Exception as e:
            logger.error(f"Anomaly training failed: {e}")
            results['anomaly_detection'] = {'status': 'failed', 'error': str(e)}
        
        logger.info("Model training complete")
        
        return results


# Kubernetes Job YAML definitions

COLLABORATIVE_FILTERING_JOB_YAML = """
apiVersion: batch/v1
kind: CronJob
metadata:
  name: train-collaborative-filtering
  namespace: viralvine
spec:
  schedule: "0 2 * * *"  # Daily at 2 AM UTC
  jobTemplate:
    spec:
      template:
        spec:
          serviceAccountName: ml-trainer
          containers:
          - name: cf-trainer
            image: viralvine/ml-trainer:latest
            env:
            - name: DB_HOST
              value: postgres.viralvine
            - name: DB_NAME
              value: viralvine
            - name: DB_USER
              valueFrom:
                secretKeyRef:
                  name: postgres-credentials
                  key: username
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: postgres-credentials
                  key: password
            resources:
              requests:
                memory: "4Gi"
                cpu: "2"
              limits:
                memory: "8Gi"
                cpu: "4"
            volumeMounts:
            - name: model-storage
              mountPath: /models
          volumes:
          - name: model-storage
            persistentVolumeClaim:
              claimName: ml-models-pvc
          restartPolicy: OnFailure
"""

NEURAL_TRAINING_JOB_YAML = """
apiVersion: batch/v1
kind: CronJob
metadata:
  name: train-neural-recommendation
  namespace: viralvine
spec:
  schedule: "0 3 * * *"  # Daily at 3 AM UTC
  jobTemplate:
    spec:
      template:
        spec:
          serviceAccountName: ml-trainer
          containers:
          - name: neural-trainer
            image: viralvine/ml-trainer-gpu:latest
            env:
            - name: DB_HOST
              value: postgres.viralvine
            - name: DB_NAME
              value: viralvine
            - name: CUDA_VISIBLE_DEVICES
              value: "0"
            resources:
              requests:
                memory: "8Gi"
                cpu: "4"
                nvidia.com/gpu: "1"
              limits:
                memory: "16Gi"
                cpu: "8"
                nvidia.com/gpu: "1"
            volumeMounts:
            - name: model-storage
              mountPath: /models
          nodeSelector:
            accelerator: nvidia-tesla-a100
          volumes:
          - name: model-storage
            persistentVolumeClaim:
              claimName: ml-models-pvc
          restartPolicy: OnFailure
"""

CHURN_PREDICTION_JOB_YAML = """
apiVersion: batch/v1
kind: CronJob
metadata:
  name: train-churn-prediction
  namespace: viralvine
spec:
  schedule: "0 4 * * *"  # Daily at 4 AM UTC
  jobTemplate:
    spec:
      template:
        spec:
          serviceAccountName: ml-trainer
          containers:
          - name: churn-trainer
            image: viralvine/ml-trainer:latest
            env:
            - name: DB_HOST
              value: postgres.viralvine
            - name: DB_NAME
              value: viralvine
            resources:
              requests:
                memory: "6Gi"
                cpu: "3"
              limits:
                memory: "12Gi"
                cpu: "6"
            volumeMounts:
            - name: model-storage
              mountPath: /models
          volumes:
          - name: model-storage
            persistentVolumeClaim:
              claimName: ml-models-pvc
          restartPolicy: OnFailure
"""

ANOMALY_DETECTION_JOB_YAML = """
apiVersion: batch/v1
kind: CronJob
metadata:
  name: train-anomaly-detection
  namespace: viralvine
spec:
  schedule: "0 5 * * *"  # Daily at 5 AM UTC
  jobTemplate:
    spec:
      template:
        spec:
          serviceAccountName: ml-trainer
          containers:
          - name: anomaly-trainer
            image: viralvine/ml-trainer:latest
            env:
            - name: DB_HOST
              value: postgres.viralvine
            - name: DB_NAME
              value: viralvine
            resources:
              requests:
                memory: "4Gi"
                cpu: "2"
              limits:
                memory: "8Gi"
                cpu: "4"
            volumeMounts:
            - name: model-storage
              mountPath: /models
          volumes:
          - name: model-storage
            persistentVolumeClaim:
              claimName: ml-models-pvc
          restartPolicy: OnFailure
"""
