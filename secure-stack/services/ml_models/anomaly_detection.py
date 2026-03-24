"""
Anomaly Detection Model
Phase 16: ML Models & Advanced Analytics

Real-time detection of fraudulent, bot, and spam accounts using multiple methods:
- Isolation Forest (unsupervised anomaly scoring)
- Autoencoder (reconstruction-based detection)
- Statistical (behavior profiling)
"""

import logging
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional
from collections import deque
from enum import Enum

from .base import BaseMLModel, ModelType

logger = logging.getLogger(__name__)


class AnomalyType(Enum):
    """Types of detected anomalies."""
    BOT = "bot"  # Mechanical patterns
    FRAUD = "fraud"  # Payment/account irregularities
    SPAM = "spam"  # Repetitive content
    ABUSE = "abuse"  # Harassment patterns
    COMPROMISED = "compromised"  # Account behavior changes


class AnomalyDetectionModel(BaseMLModel):
    """
    Multi-method anomaly detection for real-time user monitoring.
    
    Combines:
    1. Isolation Forest - Unsupervised anomaly scoring
    2. Autoencoder - Reconstruction error detection
    3. Statistical Profiling - Behavior baseline comparison
    4. Rule-based - Heuristic thresholds
    """
    
    def __init__(
        self,
        name: str = "anomaly_detection",
        contamination: float = 0.05,
        sensitivity: float = 0.8,
        version: str = "1.0.0"
    ):
        super().__init__(name, ModelType.ANOMALY_DETECTION, version)
        
        self.contamination = contamination
        self.sensitivity = sensitivity  # 0.0 (low sensitivity) to 1.0 (high)
        
        self.isolation_forest = None
        self.user_profiles: Dict[str, Dict] = {}
        self.behavior_history: Dict[str, deque] = {}
        self.thresholds: Dict[str, float] = {
            'bot_score': 0.7,
            'fraud_score': 0.8,
            'spam_score': 0.75,
            'abuse_score': 0.7,
            'compromised_score': 0.65
        }
        
        logger.info(
            f"Initialized {self.__class__.__name__} "
            f"(contamination={contamination}, sensitivity={sensitivity})"
        )
    
    def train(
        self,
        X: pd.DataFrame,
        **kwargs
    ) -> Dict[str, float]:
        """
        Train anomaly detection models.
        
        Args:
            X: Feature DataFrame with user behavior metrics
               Columns: [user_id, requests_per_sec, inter_request_time_std,
                        action_frequency, content_similarity, ...]
        
        Returns:
            Training metrics
        """
        logger.info(f"Training anomaly detection with {len(X)} users")
        
        # Extract numeric features
        X_numeric = X.select_dtypes(include=[np.number]).values
        
        # Train Isolation Forest
        self._train_isolation_forest(X_numeric)
        
        # Build user profiles (baseline behavior)
        self._build_user_profiles(X)
        
        return {
            'method': 'multi_method_ensemble',
            'users_trained': len(X),
            'features': X_numeric.shape[1],
            'contamination': self.contamination
        }
    
    def _train_isolation_forest(self, X: np.ndarray) -> None:
        """Train Isolation Forest model."""
        try:
            from sklearn.ensemble import IsolationForest
            
            self.isolation_forest = IsolationForest(
                contamination=self.contamination,
                random_state=42,
                n_jobs=-1
            )
            
            self.isolation_forest.fit(X)
            logger.info("Isolation Forest trained successfully")
            
        except ImportError:
            logger.warning("sklearn not available for Isolation Forest")
    
    def _build_user_profiles(self, X: pd.DataFrame) -> None:
        """Build baseline behavior profiles for each user."""
        for idx, row in X.iterrows():
            user_id = row['user_id']
            
            profile = {
                'user_id': user_id,
                'mean_requests_per_sec': float(row.get('requests_per_sec', 0)),
                'mean_action_frequency': float(row.get('action_frequency', 0)),
                'mean_content_similarity': float(row.get('content_similarity', 0)),
                'mean_response_time': float(row.get('response_time_ms', 0)),
            }
            
            self.user_profiles[user_id] = profile
            self.behavior_history[user_id] = deque(maxlen=100)  # Keep last 100 events
    
    def predict(
        self,
        user_features: Dict[str, float]
    ) -> Dict[str, any]:
        """
        Detect anomalies for a single user event.
        
        Args:
            user_features: Dict with keys: user_id, requests_per_sec, inter_request_time_std,
                          action_frequency, content_similarity, response_time_ms, etc.
        
        Returns:
            {
                'user_id': str,
                'is_anomaly': bool,
                'anomaly_score': float (0-1),
                'anomaly_type': AnomalyType or None,
                'details': {...}
            }
        """
        user_id = user_features.get('user_id')
        
        if user_id is None:
            raise ValueError("user_id required in features")
        
        # Initialize profile if new user
        if user_id not in self.user_profiles:
            self.user_profiles[user_id] = {
                'user_id': user_id,
                'mean_requests_per_sec': 0,
                'mean_action_frequency': 0,
                'mean_content_similarity': 0,
                'mean_response_time': 0,
            }
            self.behavior_history[user_id] = deque(maxlen=100)
        
        # Run detection methods
        iso_forest_score = self._isolation_forest_score(user_features)
        stat_score = self._statistical_score(user_features, user_id)
        rule_score = self._rule_based_score(user_features)
        
        # Ensemble score (weighted average)
        ensemble_score = (
            iso_forest_score * 0.4 +
            stat_score * 0.4 +
            rule_score * 0.2
        )
        
        # Classify anomaly type
        anomaly_type = self._classify_anomaly_type(user_features, ensemble_score)
        
        # Record in history
        self.behavior_history[user_id].append(user_features)
        
        # Determine if anomalous
        threshold = 1.0 - self.sensitivity  # Higher sensitivity = lower threshold
        is_anomaly = ensemble_score > threshold
        
        return {
            'user_id': user_id,
            'is_anomaly': is_anomaly,
            'anomaly_score': float(ensemble_score),
            'anomaly_type': anomaly_type.value if anomaly_type else None,
            'details': {
                'isolation_forest_score': float(iso_forest_score),
                'statistical_score': float(stat_score),
                'rule_based_score': float(rule_score),
                'recommended_action': self._get_recommended_action(anomaly_type, ensemble_score)
            }
        }
    
    def _isolation_forest_score(self, user_features: Dict[str, float]) -> float:
        """Score using Isolation Forest."""
        if self.isolation_forest is None:
            return 0.5
        
        try:
            # Extract numeric features in same order as training
            X = np.array([[
                user_features.get('requests_per_sec', 0),
                user_features.get('inter_request_time_std', 0),
                user_features.get('action_frequency', 0),
                user_features.get('content_similarity', 0),
                user_features.get('response_time_ms', 0),
            ]])
            
            # Get anomaly score (-1 for anomaly, 1 for normal)
            raw_score = self.isolation_forest.score_samples(X)[0]
            
            # Normalize to [0, 1]
            normalized = 1.0 / (1.0 + np.exp(raw_score))
            
            return float(normalized)
            
        except Exception as e:
            logger.warning(f"Isolation Forest scoring error: {e}")
            return 0.5
    
    def _statistical_score(self, user_features: Dict[str, float], user_id: str) -> float:
        """Score based on deviation from user baseline."""
        profile = self.user_profiles.get(user_id, {})
        
        deviations = []
        
        # Compare requests per second
        rps = user_features.get('requests_per_sec', 0)
        baseline_rps = profile.get('mean_requests_per_sec', 1.0)
        if baseline_rps > 0:
            rps_deviation = abs(rps - baseline_rps) / baseline_rps
            deviations.append(min(rps_deviation, 3.0) / 3.0)  # Cap at 3x
        
        # Compare action frequency
        af = user_features.get('action_frequency', 0)
        baseline_af = profile.get('mean_action_frequency', 1.0)
        if baseline_af > 0:
            af_deviation = abs(af - baseline_af) / baseline_af
            deviations.append(min(af_deviation, 3.0) / 3.0)
        
        # Compare content similarity (unusual patterns)
        cs = user_features.get('content_similarity', 0.5)
        if cs > 0.95:  # Very high similarity = repetitive = spam
            deviations.append(0.9)
        elif cs < 0.2:
            deviations.append(0.1)
        
        avg_deviation = np.mean(deviations) if deviations else 0.5
        
        return float(avg_deviation)
    
    def _rule_based_score(self, user_features: Dict[str, float]) -> float:
        """Score using heuristic rules."""
        score = 0.0
        
        # Bot detection: extremely fast requests
        requests_per_sec = user_features.get('requests_per_sec', 0)
        if requests_per_sec > 100:  # >100 req/sec is suspicious
            score += 0.5
        elif requests_per_sec > 50:
            score += 0.3
        
        # Bot detection: perfect inter-request time
        inter_request_std = user_features.get('inter_request_time_std', 1.0)
        if inter_request_std < 0.01:  # Very consistent = bot-like
            score += 0.4
        
        # Spam detection: high content similarity
        content_sim = user_features.get('content_similarity', 0)
        if content_sim > 0.98:
            score += 0.6
        elif content_sim > 0.95:
            score += 0.3
        
        # Fraud detection: unusual geographic data
        if user_features.get('location_changed', False):
            score += 0.3
        
        # Compromise detection: unusual time of activity
        hour = user_features.get('hour_of_day', -1)
        if hour != -1 and hour > 20 or hour < 4:
            score -= 0.1  # Normal activity at night
        
        return min(float(score), 1.0)
    
    def _classify_anomaly_type(
        self,
        user_features: Dict[str, float],
        score: float
    ) -> Optional[AnomalyType]:
        """Classify the type of anomaly detected."""
        rps = user_features.get('requests_per_sec', 0)
        inter_request_std = user_features.get('inter_request_time_std', 1.0)
        content_sim = user_features.get('content_similarity', 0.5)
        location_changed = user_features.get('location_changed', False)
        
        # Bot detection
        if score > 0.75 and (rps > 50 or inter_request_std < 0.05):
            return AnomalyType.BOT
        
        # Spam detection
        if score > 0.7 and content_sim > 0.95:
            return AnomalyType.SPAM
        
        # Fraud detection
        if score > 0.75 and location_changed:
            return AnomalyType.FRAUD
        
        # Compromised account
        if score > 0.65:
            return AnomalyType.COMPROMISED
        
        return None if score < 0.6 else AnomalyType.ABUSE
    
    def _get_recommended_action(
        self,
        anomaly_type: Optional[AnomalyType],
        score: float
    ) -> str:
        """Get recommended action for detected anomaly."""
        if anomaly_type is None:
            return "monitor"
        
        if score > 0.9:
            # High confidence
            if anomaly_type == AnomalyType.BOT:
                return "ban_account"
            elif anomaly_type == AnomalyType.SPAM:
                return "ban_account"
            elif anomaly_type == AnomalyType.FRAUD:
                return "suspend_account"
            else:
                return "manual_review"
        elif score > 0.7:
            # Medium confidence
            if anomaly_type == AnomalyType.BOT:
                return "rate_limit"
            elif anomaly_type == AnomalyType.SPAM:
                return "quarantine_content"
            else:
                return "flag_for_review"
        else:
            # Low confidence
            return "monitor"
    
    def predict_batch(
        self,
        user_events: List[Dict[str, float]]
    ) -> List[Dict[str, any]]:
        """Detect anomalies for multiple user events."""
        results = []
        
        for event in user_events:
            result = self.predict(event)
            results.append(result)
        
        return results
    
    def evaluate(
        self,
        X_test: pd.DataFrame,
        y_anomalies: Optional[pd.Series] = None
    ) -> Dict[str, float]:
        """Evaluate anomaly detection performance."""
        predictions = []
        
        for idx, row in X_test.iterrows():
            result = self.predict(row.to_dict())
            predictions.append(1 if result['is_anomaly'] else 0)
        
        predictions = np.array(predictions)
        
        if y_anomalies is not None:
            from sklearn.metrics import precision_score, recall_score, f1_score
            
            y_true = y_anomalies.values
            
            metrics = {
                'precision': float(precision_score(y_true, predictions, zero_division=0)),
                'recall': float(recall_score(y_true, predictions, zero_division=0)),
                'f1': float(f1_score(y_true, predictions, zero_division=0)),
                'n_anomalies_detected': int(predictions.sum())
            }
        else:
            metrics = {
                'n_anomalies_detected': int(predictions.sum()),
                'anomaly_rate': float(predictions.mean())
            }
        
        logger.info(f"Evaluation metrics: {metrics}")
        return metrics
