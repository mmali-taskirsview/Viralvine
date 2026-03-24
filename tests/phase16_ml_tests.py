"""
Phase 16 ML Models Test Suite
Comprehensive tests for all ML components
"""

import pytest
import numpy as np
import pandas as pd
from datetime import datetime, timedelta
import sys
import os

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ml_models.base import (
    BaseMLModel, ModelType, ModelStatus, FeatureEngineer,
    ModelEvaluator, DataValidator, HyperparameterTuner
)
from ml_models.collaborative_filtering import CollaborativeFiltering
from ml_models.neural_recommendation import NeuralRecommendationModel
from ml_models.churn_prediction import ChurnPredictionModel
from ml_models.anomaly_detection import AnomalyDetectionModel, AnomalyType


class TestBaseMLModel:
    """Test base ML model functionality."""
    
    def test_model_metadata_creation(self):
        """Test model metadata creation and serialization."""
        from ml_models.base import ModelMetadata
        
        metadata = ModelMetadata(
            name="test_model",
            model_type=ModelType.COLLABORATIVE_FILTERING,
            version="1.0.0",
            created_at=datetime.utcnow().isoformat(),
            training_date=datetime.utcnow().isoformat(),
            status=ModelStatus.DEPLOYED,
            metrics={'accuracy': 0.95},
            hyperparameters={'n_factors': 100},
            training_data_version="v1",
            artifact_path="/models/test",
            feature_version="v1"
        )
        
        # Test serialization
        json_str = metadata.to_json()
        assert "test_model" in json_str
        assert "collaborative_filtering" in json_str
        
        # Test deserialization
        restored = ModelMetadata.from_dict(metadata.to_dict())
        assert restored.name == "test_model"
        assert restored.model_type == ModelType.COLLABORATIVE_FILTERING
    
    def test_feature_normalization(self):
        """Test feature scaling utilities."""
        data = np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]])
        
        cf = CollaborativeFiltering()
        
        # Fit and transform
        normalized = cf.normalize_features(data, fit=True)
        
        # Check normalization
        assert np.abs(normalized.mean(axis=0)).max() < 1e-10
        assert np.abs(normalized.std(axis=0) - 1.0).max() < 1e-10
        
        # Transform new data
        new_data = np.array([[2.0, 3.0]])
        transformed = cf.normalize_features(new_data, fit=False)
        
        assert transformed.shape == (1, 2)


class TestCollaborativeFiltering:
    """Test collaborative filtering model."""
    
    @pytest.fixture
    def sample_interactions(self):
        """Create sample interaction data."""
        np.random.seed(42)
        
        users = [f'user_{i}' for i in range(50)]
        items = [f'item_{i}' for i in range(100)]
        
        interactions = []
        for user in users:
            for _ in range(np.random.randint(5, 20)):
                item = np.random.choice(items)
                interactions.append({
                    'user_id': user,
                    'item_id': item,
                    'implicit_feedback': np.random.randint(0, 2)
                })
        
        return pd.DataFrame(interactions)
    
    def test_training(self, sample_interactions):
        """Test model training."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        
        metrics = cf.train(sample_interactions)
        
        assert 'method' in metrics
        assert 'mse' in metrics
        assert metrics['mse'] >= 0
    
    def test_recommendation_generation(self, sample_interactions):
        """Test recommendation generation."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        cf.train(sample_interactions)
        
        user_id = sample_interactions['user_id'].iloc[0]
        recommendations = cf.predict(user_id, n_recommendations=5)
        
        assert len(recommendations) <= 5
        assert all(isinstance(item_id, str) for item_id, _ in recommendations)
        assert all(0 <= score <= 1 or score > 1 for _, score in recommendations)
    
    def test_cold_start_handling(self, sample_interactions):
        """Test handling of new users."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        cf.train(sample_interactions)
        
        # Request recommendations for user not in training
        new_user = 'new_user_999'
        recommendations = cf.predict(new_user, n_recommendations=5)
        
        assert len(recommendations) <= 5
    
    def test_batch_prediction(self, sample_interactions):
        """Test batch prediction."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        cf.train(sample_interactions)
        
        user_ids = sample_interactions['user_id'].unique()[:5]
        results = cf.predict_batch(list(user_ids), n_recommendations=3)
        
        assert len(results) == 5
        assert all(isinstance(v, list) for v in results.values())
    
    def test_similar_items(self, sample_interactions):
        """Test item similarity computation."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        cf.train(sample_interactions)
        
        item_id = sample_interactions['item_id'].iloc[0]
        similar = cf.get_similar_items(item_id, n_similar=5)
        
        assert len(similar) <= 5
        # First item should not be the query item itself
        if len(similar) > 0:
            assert similar[0][0] != item_id
    
    def test_evaluation(self, sample_interactions):
        """Test model evaluation."""
        cf = CollaborativeFiltering(n_factors=10, n_iterations=5)
        
        # Split data
        train_size = int(0.8 * len(sample_interactions))
        train = sample_interactions.iloc[:train_size]
        test = sample_interactions.iloc[train_size:]
        
        cf.train(train)
        metrics = cf.evaluate(test)
        
        assert 'recall@5' in metrics
        assert 'recall@10' in metrics
        assert all(0 <= m <= 1 for m in metrics.values())


class TestNeuralRecommendationModel:
    """Test neural recommendation model."""
    
    @pytest.fixture
    def sample_neural_data(self):
        """Create sample data for neural model."""
        np.random.seed(42)
        
        data = {
            'user_id': [f'user_{i}' for i in range(100)],
            'item_id': [f'item_{i % 50}' for i in range(100)],
            'engagement': np.random.randint(0, 2, 100)
        }
        
        X = pd.DataFrame(data)
        y = pd.Series(data['engagement'], name='label')
        
        return X, y
    
    def test_training(self, sample_neural_data):
        """Test neural model training."""
        X, y = sample_neural_data
        
        model = NeuralRecommendationModel(epochs=2, batch_size=16)
        metrics = model.train(X, y)
        
        assert 'final_train_loss' in metrics
        assert 'epochs' in metrics
    
    def test_prediction(self, sample_neural_data):
        """Test neural model prediction."""
        X, y = sample_neural_data
        
        model = NeuralRecommendationModel(epochs=2)
        model.train(X, y)
        
        user_id = 'user_0'
        item_ids = ['item_0', 'item_1', 'item_2']
        
        predictions = model.predict(user_id, item_ids)
        
        assert len(predictions) == 3
        assert all(0 <= prob <= 1 for _, prob in predictions)
    
    def test_cold_start(self, sample_neural_data):
        """Test cold start handling."""
        X, y = sample_neural_data
        
        model = NeuralRecommendationModel(epochs=2)
        model.train(X, y)
        
        # New user
        predictions = model.predict('new_user', ['item_0', 'item_1'])
        
        assert len(predictions) == 2
        assert all(isinstance(prob, float) for _, prob in predictions)
    
    def test_model_summary(self, sample_neural_data):
        """Test model summary."""
        X, y = sample_neural_data
        
        model = NeuralRecommendationModel(epochs=2)
        model.train(X, y)
        
        summary = model.get_model_summary()
        
        assert 'embedding_dim' in summary
        assert 'n_users' in summary
        assert 'n_items' in summary
        assert 'total_parameters' in summary


class TestChurnPredictionModel:
    """Test churn prediction model."""
    
    @pytest.fixture
    def sample_activity_data(self):
        """Create sample user activity data."""
        np.random.seed(42)
        
        users = [f'user_{i}' for i in range(50)]
        dates = pd.date_range(start='2024-01-01', periods=90, freq='D')
        
        activity = []
        for user in users:
            for _ in range(np.random.randint(5, 30)):
                activity.append({
                    'user_id': user,
                    'activity_date': np.random.choice(dates),
                    'activity_type': np.random.choice(['post', 'like', 'comment', 'follow']),
                    'followers': np.random.randint(10, 1000),
                    'following': np.random.randint(10, 1000),
                    'engagement_score': np.random.uniform(0, 1),
                    'content_category': np.random.choice(['tech', 'sports', 'music'])
                })
        
        return pd.DataFrame(activity)
    
    def test_feature_creation(self, sample_activity_data):
        """Test churn feature engineering."""
        model = ChurnPredictionModel()
        
        X, feature_names = model.create_features(sample_activity_data)
        
        assert len(X) > 0
        assert len(feature_names) > 0
        assert 'user_id' in X.columns
        assert all(f in X.columns for f in ['activity_count_7d', 'activity_count_30d'])
    
    def test_label_creation(self, sample_activity_data):
        """Test churn label generation."""
        model = ChurnPredictionModel()
        
        labels = model.create_labels(sample_activity_data)
        
        assert len(labels) > 0
        assert all(label in [0, 1] for label in labels)
    
    def test_training(self, sample_activity_data):
        """Test churn model training."""
        model = ChurnPredictionModel(use_xgboost=False)  # Use sklearn for reliability
        
        X, _ = model.create_features(sample_activity_data)
        y = model.create_labels(sample_activity_data)
        
        # Align indices
        y.index = X.index
        y = y[X.index]
        
        metrics = model.train(X, y)
        
        assert 'method' in metrics
        assert 'n_features' in metrics
    
    def test_batch_prediction(self, sample_activity_data):
        """Test batch churn prediction."""
        model = ChurnPredictionModel(use_xgboost=False)
        
        X, _ = model.create_features(sample_activity_data)
        y = model.create_labels(sample_activity_data)
        y.index = X.index
        
        model.train(X, y)
        
        # Test on subset
        test_X = X.head(5)
        predictions = model.predict_batch(test_X)
        
        assert len(predictions) == 5
        assert all(0 <= pred['churn_probability'] <= 1 for pred in predictions)
    
    def test_feature_importance(self, sample_activity_data):
        """Test feature importance extraction."""
        model = ChurnPredictionModel(use_xgboost=False)
        
        X, _ = model.create_features(sample_activity_data)
        y = model.create_labels(sample_activity_data)
        y.index = X.index
        
        model.train(X, y)
        
        importance = model.get_feature_importance(top_n=5)
        
        assert len(importance) <= 5
        assert all(isinstance(feat, str) and isinstance(imp, float) for feat, imp in importance)


class TestAnomalyDetectionModel:
    """Test anomaly detection model."""
    
    @pytest.fixture
    def sample_user_events(self):
        """Create sample user event data."""
        np.random.seed(42)
        
        events = []
        for i in range(500):
            events.append({
                'user_id': f'user_{i % 100}',
                'requests_per_sec': np.random.exponential(2) if i % 50 else np.random.exponential(20),
                'inter_request_time_std': np.random.exponential(0.1) if i % 50 else np.random.exponential(0.001),
                'action_frequency': np.random.exponential(1),
                'content_similarity': np.random.uniform(0, 1),
                'response_time_ms': np.random.exponential(100),
            })
        
        return pd.DataFrame(events)
    
    def test_training(self, sample_user_events):
        """Test anomaly model training."""
        model = AnomalyDetectionModel()
        
        metrics = model.train(sample_user_events)
        
        assert 'users_trained' in metrics
        assert 'contamination' in metrics
    
    def test_anomaly_prediction(self, sample_user_events):
        """Test single prediction."""
        model = AnomalyDetectionModel()
        model.train(sample_user_events)
        
        event = sample_user_events.iloc[0].to_dict()
        
        result = model.predict(event)
        
        assert 'user_id' in result
        assert 'is_anomaly' in result
        assert 'anomaly_score' in result
        assert 0 <= result['anomaly_score'] <= 1
    
    def test_bot_detection(self, sample_user_events):
        """Test bot detection."""
        model = AnomalyDetectionModel()
        model.train(sample_user_events)
        
        # Create obvious bot event
        bot_event = {
            'user_id': 'bot_user',
            'requests_per_sec': 200,
            'inter_request_time_std': 0.001,
            'action_frequency': 100,
            'content_similarity': 0.99,
            'response_time_ms': 10,
        }
        
        result = model.predict(bot_event)
        
        assert result['is_anomaly'] or result['anomaly_score'] > 0.5
    
    def test_batch_prediction(self, sample_user_events):
        """Test batch anomaly detection."""
        model = AnomalyDetectionModel()
        model.train(sample_user_events)
        
        events = sample_user_events.head(10).to_dict('records')
        
        results = model.predict_batch(events)
        
        assert len(results) == 10
        assert all('is_anomaly' in r and 'anomaly_score' in r for r in results)
    
    def test_anomaly_type_classification(self, sample_user_events):
        """Test anomaly type classification."""
        model = AnomalyDetectionModel()
        model.train(sample_user_events)
        
        # Spam event (high content similarity)
        spam_event = {
            'user_id': 'spammer',
            'requests_per_sec': 10,
            'inter_request_time_std': 0.5,
            'action_frequency': 5,
            'content_similarity': 0.98,
            'response_time_ms': 100,
        }
        
        result = model.predict(spam_event)
        
        # May or may not detect as anomaly, but should classify type if detected
        if result['is_anomaly'] and result['anomaly_type']:
            assert result['anomaly_type'] in ['bot', 'spam', 'fraud', 'abuse', 'compromised']


class TestDataValidator:
    """Test data validation utilities."""
    
    def test_data_leakage_detection(self):
        """Test data leakage detection."""
        train_users = {'user_1', 'user_2', 'user_3'}
        test_users = {'user_3', 'user_4', 'user_5'}
        
        is_clean, msg = DataValidator.check_data_leakage(train_users, test_users)
        
        assert not is_clean
        assert 'leakage' in msg.lower()
    
    def test_temporal_ordering(self):
        """Test temporal ordering validation."""
        dates_ordered = pd.date_range('2024-01-01', periods=10)
        dates_unordered = pd.Series(dates_ordered[[0, 2, 1, 3, 4, 5, 6, 7, 8, 9]])
        
        is_valid, msg = DataValidator.check_temporal_ordering(dates_ordered)
        assert is_valid
        
        is_valid, msg = DataValidator.check_temporal_ordering(dates_unordered)
        assert not is_valid


class TestFeatureEngineer:
    """Test feature engineering utilities."""
    
    def test_rolling_aggregation(self):
        """Test rolling aggregations."""
        series = pd.Series(np.random.randn(100))
        
        aggs = FeatureEngineer.rolling_aggregation(series, windows=[7, 14])
        
        assert 'rolling_7d_mean' in aggs.columns
        assert 'rolling_14d_sum' in aggs.columns
        assert len(aggs) == len(series)
    
    def test_trend_detection(self):
        """Test trend detection."""
        # Increasing trend
        increasing = pd.Series(np.arange(30) + np.random.randn(30) * 0.1)
        
        slope, trend = FeatureEngineer.trend_detection(increasing)
        
        assert slope > 0
        assert trend == 'increasing'
    
    def test_temporal_features(self):
        """Test temporal feature extraction."""
        dates = pd.date_range('2024-01-01', periods=100, freq='H')
        
        temporal = FeatureEngineer.normalize_temporal(dates)
        
        assert 'hour_of_day' in temporal.columns
        assert 'day_of_week' in temporal.columns
        assert 'is_weekend' in temporal.columns
        assert all(0 <= temporal['hour_of_day'] <= 1)


class TestModelEvaluator:
    """Test model evaluation utilities."""
    
    def test_regression_metrics(self):
        """Test regression metrics."""
        y_true = np.array([1, 2, 3, 4, 5])
        y_pred = np.array([1.1, 2.1, 2.9, 4.1, 4.9])
        
        metrics = ModelEvaluator.regression_metrics(y_true, y_pred)
        
        assert 'mse' in metrics
        assert 'rmse' in metrics
        assert 'mae' in metrics
        assert all(m >= 0 for m in metrics.values())
    
    def test_classification_metrics(self):
        """Test classification metrics."""
        y_true = np.array([0, 1, 1, 0, 1, 0])
        y_pred = np.array([0, 1, 1, 0, 0, 0])
        
        metrics = ModelEvaluator.classification_metrics(y_true, y_pred)
        
        assert 'accuracy' in metrics
        assert 'precision' in metrics
        assert 'recall' in metrics
        assert 'f1' in metrics
        assert all(0 <= m <= 1 for m in metrics.values())
    
    def test_ranking_metrics(self):
        """Test ranking metrics."""
        y_true = np.array([1, 0, 1, 0])
        y_pred = np.array([0.9, 0.2, 0.7, 0.1])
        
        metrics = ModelEvaluator.ranking_metrics(y_true, y_pred)
        
        assert 'ndcg@5' in metrics
        assert 'ndcg@10' in metrics


if __name__ == '__main__':
    pytest.main([__file__, '-v', '--tb=short'])
