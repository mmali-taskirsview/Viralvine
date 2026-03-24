"""
Churn Prediction Model
Phase 16: ML Models & Advanced Analytics

Predicts user churn risk using gradient boosting and behavior features.
"""

import logging
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional
from sklearn.preprocessing import StandardScaler
from collections import defaultdict

from .base import BaseMLModel, ModelType, FeatureEngineer

logger = logging.getLogger(__name__)


class ChurnPredictionModel(BaseMLModel):
    """
    Gradient boosting-based churn prediction model.
    
    Predicts probability of user churn in next 30 days based on:
    - Activity history (rolling stats)
    - Content affinity patterns
    - Engagement trends
    - Network growth
    """
    
    def __init__(
        self,
        name: str = "churn_prediction",
        churn_threshold_days: int = 30,
        label_horizon_days: int = 30,
        use_xgboost: bool = True,
        version: str = "1.0.0"
    ):
        super().__init__(name, ModelType.CHURN_PREDICTION, version)
        
        self.churn_threshold_days = churn_threshold_days
        self.label_horizon_days = label_horizon_days
        self.use_xgboost = use_xgboost
        
        self.feature_names: Optional[List[str]] = None
        self.feature_scaler = StandardScaler()
        self.booster = None
        
        logger.info(
            f"Initialized {self.__class__.__name__} "
            f"(churn_threshold={churn_threshold_days}d, horizon={label_horizon_days}d)"
        )
    
    def create_features(
        self,
        user_activity: pd.DataFrame
    ) -> Tuple[pd.DataFrame, List[str]]:
        """
        Create churn prediction features from user activity.
        
        Args:
            user_activity: DataFrame with columns [user_id, activity_date, activity_type, ...]
                          activity_type: 'post', 'like', 'comment', 'follow', 'share'
        
        Returns:
            (features_df, feature_names)
        """
        logger.info("Creating churn prediction features...")
        
        features = []
        
        # Group by user
        for user_id, group in user_activity.groupby('user_id'):
            group = group.sort_values('activity_date')
            
            feat_dict = {'user_id': user_id}
            
            # 1. Activity count features (rolling windows)
            for days in [7, 30, 90]:
                cutoff = group['activity_date'].max() - pd.Timedelta(days=days)
                recent = group[group['activity_date'] > cutoff]
                
                feat_dict[f'activity_count_{days}d'] = len(recent)
                feat_dict[f'posts_{days}d'] = len(recent[recent['activity_type'] == 'post'])
                feat_dict[f'likes_{days}d'] = len(recent[recent['activity_type'] == 'like'])
                feat_dict[f'comments_{days}d'] = len(recent[recent['activity_type'] == 'comment'])
            
            # 2. Activity trend (slope)
            if len(group) > 7:
                x = np.arange(len(group[-30:]))
                y = group[-30:].groupby('activity_date').size().values
                if len(x) > 1:
                    from scipy.stats import linregress
                    slope, _, _, _, _ = linregress(x, y)
                    feat_dict['activity_trend_30d'] = float(slope)
            
            # 3. Days since last activity
            last_activity = group['activity_date'].max()
            today = group['activity_date'].max()
            feat_dict['days_since_activity'] = (today - last_activity).days
            
            # 4. Activity consistency (std dev)
            if len(group) > 7:
                daily_activity = group.groupby('activity_date').size()
                feat_dict['activity_consistency'] = float(daily_activity.std())
            
            # 5. Content diversity
            if 'content_category' in group.columns:
                feat_dict['unique_categories'] = group['content_category'].nunique()
                
                # Category entropy (diversity metric)
                category_counts = group['content_category'].value_counts()
                total = category_counts.sum()
                entropy = -sum((count / total) * np.log2(count / total) for count in category_counts)
                feat_dict['content_entropy'] = float(entropy)
            
            # 6. Network metrics
            if 'followers' in group.columns and 'following' in group.columns:
                recent_30 = group[group['activity_date'] > group['activity_date'].max() - pd.Timedelta(days=30)]
                if len(recent_30) > 0:
                    feat_dict['avg_followers'] = float(recent_30['followers'].mean())
                    feat_dict['avg_following'] = float(recent_30['following'].mean())
                    
                    # Follower growth
                    if len(group) > 1:
                        old = group.iloc[0]
                        new = group.iloc[-1]
                        feat_dict['follower_growth_rate'] = float((new['followers'] - old['followers']) / (old['followers'] + 1))
            
            # 7. Engagement quality
            if 'engagement_score' in group.columns:
                feat_dict['avg_engagement'] = float(group['engagement_score'].mean())
                feat_dict['engagement_trend'] = float(group['engagement_score'].iloc[-1] - group['engagement_score'].iloc[0])
            
            # 8. Time-based features
            if len(group) > 0:
                first_activity = group['activity_date'].min()
                account_age = (today - first_activity).days
                feat_dict['account_age_days'] = account_age
                
                # Activity frequency (days between sessions)
                if len(group) > 1:
                    diffs = group['activity_date'].diff().dt.days.dropna()
                    feat_dict['avg_days_between_activity'] = float(diffs.mean()) if len(diffs) > 0 else 999
            
            features.append(feat_dict)
        
        features_df = pd.DataFrame(features)
        
        # Handle missing values
        features_df = features_df.fillna(0)
        
        # Get feature names (exclude user_id)
        self.feature_names = [col for col in features_df.columns if col != 'user_id']
        
        logger.info(f"Created {len(self.feature_names)} features for {len(features_df)} users")
        
        return features_df, self.feature_names
    
    def create_labels(
        self,
        user_activity: pd.DataFrame,
        reference_date: Optional[pd.Timestamp] = None
    ) -> pd.Series:
        """
        Create churn labels based on activity after reference date.
        
        Args:
            user_activity: User activity DataFrame
            reference_date: Date to evaluate churn from (default: max date - horizon)
        
        Returns:
            Series with user_id index and binary churn labels
        """
        if reference_date is None:
            reference_date = user_activity['activity_date'].max() - pd.Timedelta(days=self.label_horizon_days)
        
        churn_threshold = reference_date - pd.Timedelta(days=self.churn_threshold_days)
        
        labels = {}
        
        for user_id, group in user_activity.groupby('user_id'):
            # Activity between reference date and threshold
            future_activity = group[group['activity_date'] > reference_date]
            
            # Churned if no activity in next 30 days
            is_churned = len(future_activity) == 0
            labels[user_id] = 1 if is_churned else 0
        
        return pd.Series(labels, name='churn')
    
    def train(
        self,
        X_features: pd.DataFrame,
        y_labels: pd.Series,
        **kwargs
    ) -> Dict[str, float]:
        """
        Train churn prediction model.
        
        Args:
            X_features: Feature DataFrame (from create_features)
            y_labels: Churn labels (from create_labels)
        
        Returns:
            Training metrics
        """
        logger.info(f"Training with {len(X_features)} users ({y_labels.sum()} churned)")
        
        # Validate alignment
        if not all(X_features['user_id'] == y_labels.index):
            raise ValueError("Feature and label indices don't match")
        
        # Extract features (drop user_id)
        X = X_features.drop('user_id', axis=1).values
        y = y_labels.values
        
        if self.feature_names is None:
            self.feature_names = [col for col in X_features.columns if col != 'user_id']
        
        # Normalize features
        X = self.feature_scaler.fit_transform(X)
        
        # Train with XGBoost if available
        if self.use_xgboost:
            metrics = self._train_xgboost(X, y)
        else:
            metrics = self._train_sklearn(X, y)
        
        logger.info(f"Training complete. Metrics: {metrics}")
        return metrics
    
    def _train_xgboost(self, X: np.ndarray, y: np.ndarray) -> Dict[str, float]:
        """Train using XGBoost."""
        try:
            import xgboost as xgb
            
            self.booster = xgb.XGBClassifier(
                n_estimators=100,
                max_depth=7,
                learning_rate=0.1,
                subsample=0.8,
                colsample_bytree=0.8,
                scale_pos_weight=(y == 0).sum() / (y == 1).sum(),  # Handle imbalance
                random_state=42,
                n_jobs=-1
            )
            
            self.booster.fit(X, y, verbose=False)
            
            train_auc = self.booster.score(X, y)
            
            return {
                'method': 'xgboost',
                'train_auc': float(train_auc),
                'n_features': X.shape[1],
                'class_balance': float((y == 1).sum() / len(y))
            }
            
        except ImportError:
            logger.warning("XGBoost not available. Using sklearn alternative.")
            return self._train_sklearn(X, y)
    
    def _train_sklearn(self, X: np.ndarray, y: np.ndarray) -> Dict[str, float]:
        """Train using sklearn RandomForest."""
        from sklearn.ensemble import RandomForestClassifier
        
        self.booster = RandomForestClassifier(
            n_estimators=100,
            max_depth=15,
            min_samples_split=20,
            class_weight='balanced',
            random_state=42,
            n_jobs=-1
        )
        
        self.booster.fit(X, y)
        
        train_auc = self.booster.score(X, y)
        
        return {
            'method': 'random_forest',
            'train_auc': float(train_auc),
            'n_features': X.shape[1]
        }
    
    def predict(
        self,
        user_features: np.ndarray,
        threshold: float = 0.5
    ) -> Tuple[float, int]:
        """
        Predict churn probability for a user.
        
        Args:
            user_features: Feature vector
            threshold: Classification threshold
        
        Returns:
            (probability, predicted_class)
        """
        if self.booster is None:
            raise ValueError("Model not trained. Call train() first.")
        
        # Normalize features
        user_features = user_features.reshape(1, -1)
        user_features = self.feature_scaler.transform(user_features)
        
        # Predict probability
        if hasattr(self.booster, 'predict_proba'):
            probability = self.booster.predict_proba(user_features)[0, 1]
        else:
            probability = self.booster.predict(user_features)[0]
        
        predicted_class = 1 if probability > threshold else 0
        
        return float(probability), int(predicted_class)
    
    def predict_batch(
        self,
        X_features: pd.DataFrame,
        threshold: float = 0.5
    ) -> pd.DataFrame:
        """
        Predict churn for multiple users.
        
        Returns:
            DataFrame with user_id, churn_probability, predicted_churn
        """
        results = []
        
        for idx, row in X_features.iterrows():
            user_id = row['user_id']
            features = row[[col for col in row.index if col != 'user_id']].values
            
            probability, predicted = self.predict(features, threshold)
            
            results.append({
                'user_id': user_id,
                'churn_probability': probability,
                'predicted_churn': predicted
            })
        
        return pd.DataFrame(results)
    
    def evaluate(
        self,
        X_test: pd.DataFrame,
        y_test: pd.Series
    ) -> Dict[str, float]:
        """Evaluate on test set."""
        from sklearn.metrics import roc_auc_score, precision_score, recall_score, f1_score
        
        X = X_test.drop('user_id', axis=1).values
        X = self.feature_scaler.transform(X)
        y = y_test.values
        
        if hasattr(self.booster, 'predict_proba'):
            y_pred_proba = self.booster.predict_proba(X)[:, 1]
        else:
            y_pred_proba = self.booster.predict(X)
        
        y_pred = (y_pred_proba > 0.5).astype(int)
        
        metrics = {
            'auc': float(roc_auc_score(y, y_pred_proba)),
            'precision': float(precision_score(y, y_pred, zero_division=0)),
            'recall': float(recall_score(y, y_pred, zero_division=0)),
            'f1': float(f1_score(y, y_pred, zero_division=0))
        }
        
        logger.info(f"Evaluation metrics: {metrics}")
        return metrics
    
    def get_feature_importance(self, top_n: int = 10) -> List[Tuple[str, float]]:
        """Get top N most important features."""
        if not hasattr(self.booster, 'feature_importances_'):
            return []
        
        importances = self.booster.feature_importances_
        
        # Sort by importance
        indices = np.argsort(-importances)[:top_n]
        
        return [
            (self.feature_names[i], float(importances[i]))
            for i in indices
        ]
