"""
Collaborative Filtering Recommendation Model
Phase 16: ML Models & Advanced Analytics

Implements scalable collaborative filtering using implicit feedback and matrix factorization.
"""

import logging
import numpy as np
import pandas as pd
from typing import Dict, List, Tuple, Optional
from scipy.sparse import csr_matrix, lil_matrix
from sklearn.decomposition import TruncatedSVD
import warnings

from .base import BaseMLModel, ModelType, FeatureEngineer, ModelEvaluator, DataValidator

logger = logging.getLogger(__name__)


class CollaborativeFiltering(BaseMLModel):
    """
    Collaborative filtering model using implicit matrix factorization.
    
    Learns latent factors for users and items from interaction history.
    Supports both dense (SVD) and sparse (ALS) factorization.
    """
    
    def __init__(
        self,
        name: str = "collaborative_filtering",
        n_factors: int = 100,
        n_iterations: int = 10,
        regularization: float = 0.01,
        confidence_scaling: float = 40.0,
        method: str = "svd",
        version: str = "1.0.0"
    ):
        super().__init__(name, ModelType.COLLABORATIVE_FILTERING, version)
        
        self.n_factors = n_factors
        self.n_iterations = n_iterations
        self.regularization = regularization
        self.confidence_scaling = confidence_scaling
        self.method = method  # "svd" or "als"
        
        self.user_factors: Optional[np.ndarray] = None
        self.item_factors: Optional[np.ndarray] = None
        self.user_ids: Optional[np.ndarray] = None
        self.item_ids: Optional[np.ndarray] = None
        self.user_means: Optional[Dict] = None
        
        logger.info(
            f"Initialized {self.__class__.__name__} "
            f"(factors={n_factors}, method={method}, reg={regularization})"
        )
    
    def train(
        self,
        interactions: pd.DataFrame,
        n_jobs: int = -1,
        **kwargs
    ) -> Dict[str, float]:
        """
        Train collaborative filtering model.
        
        Args:
            interactions: DataFrame with columns [user_id, item_id, implicit_feedback]
                         where implicit_feedback is typically binary (0/1) or count
            n_jobs: Number of parallel jobs
        
        Returns:
            Training metrics
        """
        logger.info(f"Starting training with {len(interactions)} interactions")
        
        # Validate input data
        required_cols = ['user_id', 'item_id', 'implicit_feedback']
        if not all(col in interactions.columns for col in required_cols):
            raise ValueError(f"Interactions must have columns: {required_cols}")
        
        # Create user and item mappings
        self.user_ids = np.array(interactions['user_id'].unique())
        self.item_ids = np.array(interactions['item_id'].unique())
        
        user_id_map = {uid: i for i, uid in enumerate(self.user_ids)}
        item_id_map = {iid: i for i, iid in enumerate(self.item_ids)}
        
        # Build sparse interaction matrix
        user_indices = interactions['user_id'].map(user_id_map).values
        item_indices = interactions['item_id'].map(item_id_map).values
        feedback_values = interactions['implicit_feedback'].values
        
        interaction_matrix = csr_matrix(
            (feedback_values, (user_indices, item_indices)),
            shape=(len(self.user_ids), len(self.item_ids))
        )
        
        logger.info(f"Built interaction matrix: {interaction_matrix.shape}")
        logger.info(f"Sparsity: {1 - interaction_matrix.nnz / (interaction_matrix.shape[0] * interaction_matrix.shape[1]):.4f}")
        
        # Train based on method
        if self.method == "svd":
            metrics = self._train_svd(interaction_matrix)
        elif self.method == "als":
            metrics = self._train_als(interaction_matrix, n_jobs)
        else:
            raise ValueError(f"Unknown method: {self.method}")
        
        logger.info(f"Training complete. Metrics: {metrics}")
        return metrics
    
    def _train_svd(self, interaction_matrix: csr_matrix) -> Dict[str, float]:
        """Train using Truncated SVD."""
        logger.info("Training with Truncated SVD...")
        
        with warnings.catch_warnings():
            warnings.filterwarnings('ignore')
            
            svd = TruncatedSVD(
                n_components=min(self.n_factors, min(interaction_matrix.shape) - 1),
                n_iter=self.n_iterations,
                random_state=42
            )
            
            user_factors = svd.fit_transform(interaction_matrix)
            item_factors = svd.components_.T
        
        self.user_factors = user_factors
        self.item_factors = item_factors
        
        # Calculate reconstruction error
        reconstructed = user_factors @ item_factors.T
        mse = np.mean((interaction_matrix.toarray() - reconstructed) ** 2)
        
        return {
            'method': 'svd',
            'mse': float(mse),
            'explained_variance': float(svd.explained_variance_ratio_.sum()),
            'n_factors': self.n_factors
        }
    
    def _train_als(self, interaction_matrix: csr_matrix, n_jobs: int = -1) -> Dict[str, float]:
        """Train using Alternating Least Squares with implicit feedback."""
        logger.info("Training with Implicit ALS...")
        
        try:
            from implicit.als import AlternatingLeastSquares
            
            als = AlternatingLeastSquares(
                factors=self.n_factors,
                iterations=self.n_iterations,
                regularization=self.regularization,
                use_gpu=False,
                num_threads=n_jobs if n_jobs > 0 else None
            )
            
            # Apply confidence scaling to implicit feedback
            confidence_matrix = interaction_matrix.multiply(self.confidence_scaling)
            
            als.fit(confidence_matrix)
            
            self.user_factors = als.user_factors
            self.item_factors = als.item_factors
            
            # Calculate reconstruction error
            reconstructed = self.user_factors @ self.item_factors.T
            mse = np.mean((interaction_matrix.toarray() - reconstructed) ** 2)
            
            return {
                'method': 'als',
                'mse': float(mse),
                'n_factors': self.n_factors,
                'iterations': self.n_iterations
            }
            
        except ImportError:
            logger.warning("implicit library not available. Falling back to SVD.")
            return self._train_svd(interaction_matrix)
    
    def predict(
        self,
        user_id: str,
        n_recommendations: int = 10,
        exclude_items: Optional[List[str]] = None
    ) -> List[Tuple[str, float]]:
        """
        Generate recommendations for a user.
        
        Args:
            user_id: User identifier
            n_recommendations: Number of recommendations to return
            exclude_items: Items to exclude (e.g., already consumed)
        
        Returns:
            List of (item_id, score) tuples sorted by score descending
        """
        if self.user_factors is None or self.item_factors is None:
            raise ValueError("Model not trained. Call train() first.")
        
        # Handle cold start
        if user_id not in self.user_ids:
            logger.warning(f"Cold start user: {user_id}. Returning popular items.")
            return self._get_popular_items(n_recommendations, exclude_items)
        
        user_idx = np.where(self.user_ids == user_id)[0][0]
        user_factor = self.user_factors[user_idx]
        
        # Calculate scores for all items
        scores = self.item_factors @ user_factor
        
        # Exclude already-consumed items
        if exclude_items:
            for item_id in exclude_items:
                if item_id in self.item_ids:
                    item_idx = np.where(self.item_ids == item_id)[0][0]
                    scores[item_idx] = -np.inf
        
        # Get top-N recommendations
        top_indices = np.argsort(-scores)[:n_recommendations]
        
        recommendations = [
            (self.item_ids[i], float(scores[i]))
            for i in top_indices
            if scores[i] > -np.inf
        ]
        
        return recommendations
    
    def predict_batch(
        self,
        user_ids: List[str],
        n_recommendations: int = 10,
        exclude_items_map: Optional[Dict[str, List[str]]] = None
    ) -> Dict[str, List[Tuple[str, float]]]:
        """
        Generate recommendations for multiple users.
        
        Args:
            user_ids: List of user identifiers
            n_recommendations: Number of recommendations per user
            exclude_items_map: Map of user_id -> list of items to exclude
        
        Returns:
            Dict mapping user_id to recommendations
        """
        results = {}
        
        for user_id in user_ids:
            exclude = exclude_items_map.get(user_id) if exclude_items_map else None
            results[user_id] = self.predict(user_id, n_recommendations, exclude)
        
        return results
    
    def _get_popular_items(
        self,
        n_items: int = 10,
        exclude_items: Optional[List[str]] = None
    ) -> List[Tuple[str, float]]:
        """Get most popular items (cold start fallback)."""
        item_popularity = np.sum(self.user_factors @ self.item_factors.T, axis=0)
        
        if exclude_items:
            for item_id in exclude_items:
                if item_id in self.item_ids:
                    item_idx = np.where(self.item_ids == item_id)[0][0]
                    item_popularity[item_idx] = -np.inf
        
        top_indices = np.argsort(-item_popularity)[:n_items]
        
        return [
            (self.item_ids[i], float(item_popularity[i]))
            for i in top_indices
            if item_popularity[i] > -np.inf
        ]
    
    def evaluate(
        self,
        test_interactions: pd.DataFrame,
        k_values: List[int] = None
    ) -> Dict[str, float]:
        """
        Evaluate model on test interactions.
        
        Args:
            test_interactions: Test set with [user_id, item_id, implicit_feedback]
            k_values: K values for recall@k calculation
        
        Returns:
            Evaluation metrics
        """
        if k_values is None:
            k_values = [5, 10, 20]
        
        logger.info(f"Evaluating on {len(test_interactions)} test interactions")
        
        recall_scores = {f'recall@{k}': [] for k in k_values}
        
        for user_id in test_interactions['user_id'].unique():
            user_test = test_interactions[test_interactions['user_id'] == user_id]
            relevant_items = set(user_test['item_id'].values)
            
            if len(relevant_items) == 0:
                continue
            
            # Get current user's recommendations
            recommendations = self.predict(user_id, n_recommendations=max(k_values))
            recommended_items = {item_id for item_id, _ in recommendations}
            
            # Calculate recall@k for each k
            for k in k_values:
                top_k_items = set([item for item, _ in recommendations[:k]])
                hits = len(top_k_items & relevant_items)
                recall = hits / len(relevant_items)
                recall_scores[f'recall@{k}'].append(recall)
        
        # Average metrics
        metrics = {}
        for k in k_values:
            avg_recall = np.mean(recall_scores[f'recall@{k}']) if recall_scores[f'recall@{k}'] else 0
            metrics[f'recall@{k}'] = float(avg_recall)
        
        logger.info(f"Evaluation metrics: {metrics}")
        return metrics
    
    def get_similar_items(
        self,
        item_id: str,
        n_similar: int = 10
    ) -> List[Tuple[str, float]]:
        """Get items similar to a given item based on learned factors."""
        if item_id not in self.item_ids:
            logger.warning(f"Item not in training set: {item_id}")
            return []
        
        item_idx = np.where(self.item_ids == item_id)[0][0]
        item_factor = self.item_factors[item_idx]
        
        # Calculate similarity with all items
        similarities = self.item_factors @ item_factor / (
            np.linalg.norm(self.item_factors, axis=1) * np.linalg.norm(item_factor)
        )
        
        # Exclude the item itself
        similarities[item_idx] = -np.inf
        
        # Get top-N similar
        top_indices = np.argsort(-similarities)[:n_similar]
        
        return [
            (self.item_ids[i], float(similarities[i]))
            for i in top_indices
            if similarities[i] > -np.inf
        ]
    
    def get_user_profile(self, user_id: str) -> Optional[np.ndarray]:
        """Get latent factor representation of user."""
        if user_id not in self.user_ids:
            return None
        
        user_idx = np.where(self.user_ids == user_id)[0][0]
        return self.user_factors[user_idx].copy()
    
    def get_item_profile(self, item_id: str) -> Optional[np.ndarray]:
        """Get latent factor representation of item."""
        if item_id not in self.item_ids:
            return None
        
        item_idx = np.where(self.item_ids == item_id)[0][0]
        return self.item_factors[item_idx].copy()
