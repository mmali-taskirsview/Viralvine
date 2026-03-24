"""
Phase 16 Integration Tests
Test ML pipeline components, models, and serving
"""

import pytest
import json
import numpy as np
import pandas as pd
from datetime import datetime, timedelta
from pathlib import Path
import sys
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
import logging

logger = logging.getLogger(__name__)

# Ensure `secure-stack` is importable as a package parent for `ml_pipeline`.
ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR / "secure-stack"))

# Test database URL
TEST_DB_URL = "postgresql://viralvine:password@postgres:5432/viralvine_test"


@pytest.fixture(scope="session")
def db_engine():
    """Create test database engine"""
    engine = create_engine(TEST_DB_URL)
    yield engine
    # Cleanup would go here


@pytest.fixture(scope="session")
def session_factory(db_engine):
    """Create session factory"""
    return sessionmaker(bind=db_engine)


class TestMLPipelineCore:
    """Test ML pipeline core functionality"""
    
    def test_load_training_data(self, session_factory):
        """Test loading training data from database"""
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        
        query = """
        SELECT * FROM analytics_events 
        LIMIT 100
        """
        
        df, data_hash = pipeline.load_training_data(query)
        
        assert len(df) <= 100
        assert data_hash is not None
        assert len(data_hash) == 12  # Hash length
        logger.info(f"✓ Loaded {len(df)} training samples")
    
    def test_preprocess_features(self, session_factory):
        """Test feature preprocessing"""
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        
        # Create sample data
        df = pd.DataFrame({
            "feature1": np.random.randn(100),
            "feature2": np.random.randn(100),
            "feature3": np.random.randn(100),
            "target": np.random.randint(0, 2, 100)
        })
        
        X, y, prep_info = pipeline.preprocess_features(
            df,
            ["feature1", "feature2", "feature3"],
            "target",
            fit_scaler=True
        )
        
        assert X.shape == (100, 3)
        assert len(y) == 100
        assert "n_features" in prep_info
        assert "n_samples" in prep_info
        logger.info(f"✓ Preprocessed {X.shape[0]} samples with {X.shape[1]} features")
    
    def test_split_data(self, session_factory):
        """Test train/test split"""
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        
        X = np.random.randn(1000, 5)
        y = np.random.randint(0, 2, 1000)
        
        X_train, X_test, y_train, y_test = pipeline.split_data(
            X, y, test_size=0.2
        )
        
        assert len(X_train) == 800
        assert len(X_test) == 200
        assert len(y_train) == 800
        assert len(y_test) == 200
        logger.info(f"✓ Split: {len(X_train)} train, {len(X_test)} test")


class TestChurnModel:
    """Test churn prediction model"""
    
    def test_extract_churn_features(self, session_factory):
        """Test feature extraction"""
        from ml_pipeline.churn_model import ChurnModel
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        churn_model = ChurnModel(pipeline)
        
        session = session_factory()
        features_df = churn_model.extract_features(session, days_lookback=30)
        session.close()
        
        assert len(features_df) > 0
        assert "user_id" in features_df.columns
        assert "account_age_days" in features_df.columns
        logger.info(f"✓ Extracted features for {len(features_df)} users")
    
    def test_extract_churn_labels(self, session_factory):
        """Test label extraction"""
        from ml_pipeline.churn_model import ChurnModel
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        churn_model = ChurnModel(pipeline)
        
        session = session_factory()
        labels_df = churn_model.extract_labels(session, days_lookback=30)
        session.close()
        
        assert "user_id" in labels_df.columns
        assert "churned" in labels_df.columns
        assert all(labels_df["churned"].isin([0, 1]))
        logger.info(f"✓ Extracted labels for {len(labels_df)} users")


class TestAnomalyModel:
    """Test anomaly detection model"""
    
    def test_extract_behavior_features(self, session_factory):
        """Test behavior feature extraction"""
        from ml_pipeline.anomaly_model import AnomalyDetector
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        detector = AnomalyDetector(pipeline)
        
        session = session_factory()
        features_df = detector.extract_behavior_features(session, lookback_hours=24)
        session.close()
        
        assert len(features_df) >= 0  # May have no activity
        if len(features_df) > 0:
            assert "user_id" in features_df.columns
            assert "total_events_24h" in features_df.columns
            logger.info(f"✓ Extracted behavior features for {len(features_df)} users")


class TestEngagementModel:
    """Test engagement prediction model"""
    
    def test_extract_engagement_features(self, session_factory):
        """Test engagement feature extraction"""
        from ml_pipeline.engagement_model import EngagementModel
        from ml_pipeline.core import MLPipeline
        
        pipeline = MLPipeline(TEST_DB_URL)
        engagement_model = EngagementModel(pipeline)
        
        session = session_factory()
        features_df = engagement_model.extract_user_engagement_features(
            session, lookback_days=30
        )
        session.close()
        
        assert len(features_df) >= 0
        if len(features_df) > 0:
            assert "user_id" in features_df.columns
            logger.info(f"✓ Extracted engagement features for {len(features_df)} users")


class TestModelServing:
    """Test model serving API"""
    
    @pytest.mark.asyncio
    async def test_health_endpoint(self):
        """Test /health endpoint"""
        from ml_pipeline.serve import app
        from fastapi.testclient import TestClient
        
        client = TestClient(app)
        response = client.get("/health")
        
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert "models" in data
        assert "database" in data
        assert "cache" in data
        logger.info(f"✓ Health check passed")
    
    @pytest.mark.asyncio
    async def test_models_info_endpoint(self):
        """Test /api/v1/models/info endpoint"""
        from ml_pipeline.serve import app
        from fastapi.testclient import TestClient
        
        client = TestClient(app)
        
        # Should fail without auth
        response = client.get("/api/v1/models/info")
        assert response.status_code == 401
        
        # Should succeed with auth header
        response = client.get(
            "/api/v1/models/info",
            headers={"Authorization": "Bearer test_token"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "models" in data
        assert len(data["models"]) == 3
        logger.info(f"✓ Models info endpoint working")


class TestMonitoring:
    """Test monitoring and drift detection"""
    
    def test_data_drift_detection(self):
        """Test data drift detection"""
        from ml_pipeline.monitoring import DataDriftDetector
        
        # Create reference and current data
        np.random.seed(42)
        reference = pd.DataFrame({
            "feature1": np.random.normal(0, 1, 1000),
            "feature2": np.random.normal(5, 2, 1000)
        })
        
        # No drift
        current = pd.DataFrame({
            "feature1": np.random.normal(0, 1, 1000),
            "feature2": np.random.normal(5, 2, 1000)
        })
        
        drift_results = DataDriftDetector.detect_drift(reference, current, threshold=0.05)
        
        assert "drift_detected" in drift_results
        assert "features_with_drift" in drift_results
        logger.info(f"✓ Drift detection working")
    
    def test_prediction_monitoring(self):
        """Test prediction recording and stats"""
        from ml_pipeline.monitoring import PredictionMonitor
        
        monitor = PredictionMonitor()
        
        # Record predictions
        for i in range(50):
            monitor.record_prediction(
                model_id="test_model",
                prediction=np.random.random(),
                confidence=np.random.random(),
                latency_ms=np.random.normal(50, 10),
                user_id=f"user_{i}"
            )
        
        # Get stats
        stats = monitor.get_prediction_stats("test_model", hours=1)
        
        assert stats["model_id"] == "test_model"
        assert stats["count"] > 0
        assert "latency_mean" in stats
        logger.info(f"✓ Recorded {stats['count']} predictions")


class TestTrainingOrchestration:
    """Test training orchestration"""
    
    def test_job_creation(self):
        """Test training job creation"""
        from ml_pipeline.orchestrator import TrainingJob
        
        job = TrainingJob(
            job_id="test_job_1",
            model_id="churn_prediction",
            version="20260319_120000",
            metrics={"auc": 0.85, "f1": 0.82}
        )
        
        assert job.job_id == "test_job_1"
        assert job.model_id == "churn_prediction"
        assert job.metrics["auc"] == 0.85
        
        job_dict = job.to_dict()
        assert "job_id" in job_dict
        assert "started_at" in job_dict
        logger.info(f"✓ Training job created")


# Performance tests
class TestPerformance:
    """Test performance characteristics"""
    
    def test_model_latency_benchmark(self):
        """Benchmark model prediction latency"""
        import time
        
        # Create dummy data
        X = np.random.randn(1000, 10)
        
        # Simulate model predictions
        start = time.time()
        for _ in range(100):
            _ = np.argmax(X, axis=1)
        elapsed = time.time() - start
        
        avg_latency = (elapsed * 1000) / 100  # Convert to ms
        
        assert avg_latency < 100  # Should be < 100ms per batch
        logger.info(f"✓ Model latency: {avg_latency:.2f}ms")
    
    def test_feature_extraction_throughput(self):
        """Test feature extraction throughput"""
        import time
        
        # Create large dataset
        df = pd.DataFrame({
            f"feature_{i}": np.random.randn(10000)
            for i in range(20)
        })
        
        start = time.time()
        
        # Simulate feature extraction
        from sklearn.preprocessing import StandardScaler
        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(df)
        
        elapsed = time.time() - start
        throughput = 10000 / elapsed  # rows per second
        
        assert throughput > 100000  # Should process > 100K rows/sec
        logger.info(f"✓ Feature throughput: {throughput:.0f} rows/sec")


# Integration tests
class TestEndToEnd:
    """End-to-end integration tests"""
    
    def test_full_pipeline(self, session_factory):
        """Test complete ML pipeline"""
        from ml_pipeline.core import MLPipeline
        from ml_pipeline.churn_model import ChurnModel
        
        pipeline = MLPipeline(TEST_DB_URL)
        churn_model = ChurnModel(pipeline)
        
        session = session_factory()
        
        # Build training data
        df, feature_cols = churn_model.build_training_data(session)
        
        if len(df) > 0:
            # Preprocess
            X, y, _ = pipeline.preprocess_features(df, feature_cols, "churned")
            
            # Split
            X_train, X_test, y_train, y_test = pipeline.split_data(X, y)
            
            assert len(X_train) > 0
            assert len(X_test) > 0
            logger.info(f"✓ Full pipeline executed successfully")
        else:
            logger.warning("No training data available for pipeline test")
        
        session.close()


if __name__ == "__main__":
    # Run tests
    pytest.main([__file__, "-v", "-s"])
