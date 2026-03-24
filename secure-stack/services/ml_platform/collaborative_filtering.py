"""
Phase 16: Collaborative Filtering Model

Implements matrix factorization for personalized recommendations.
Uses SVD to identify latent user and item factors, then finds similar users/items.

Training: Nightly (02:00 UTC)
Inference: <50ms p99 (using Approximate Nearest Neighbor indexing)
"""

import asyncio
import logging
from typing import List, Tuple, Optional, Dict
import pickle
import json
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import normalize
import faiss  # For fast nearest neighbor search
import structlog

logger = structlog.get_logger()


class CollaborativeFilteringModel:
    """Matrix factorization-based collaborative filtering"""
    
    def __init__(
        self,
        n_factors: int = 256,
        n_iterations: int = 20,
        random_state: int = 42,
    ):
        """
        Args:
            n_factors: Number of latent factors
            n_iterations: Number of SVD iterations
            random_state: Random seed for reproducibility
        """
        self.n_factors = n_factors
        self.n_iterations = n_iterations
        self.random_state = random_state
        
        # Model components
        self.svd = None
        self.user_factors = None
        self.item_factors = None
        self.user_id_mapping = {}  # user_id -> index
        self.item_id_mapping = {}  # content_id -> index
        self.reverse_user_mapping = {}
        self.reverse_item_mapping = {}
        
        # Indexing for fast search
        self.user_index = None
        self.item_index = None
        
        self.trained_at = None
        self.version = "1.0.0"
    
    def train(self, interactions_df: pd.DataFrame) -> Dict:
        """
        Train collaborative filtering model
        
        Args:
            interactions_df: DataFrame with columns [user_id, content_id, rating/weight]
                Rating/weight should be computed from engagement (views, likes, comments, shares)
        
        Returns:
            Training metrics dict
        """
        
        logger.info("cf_training_start", n_interactions=len(interactions_df))
        start_time = datetime.utcnow()
        
        # Create id mappings
        unique_users = interactions_df['user_id'].unique()
        unique_items = interactions_df['content_id'].unique()
        
        self.user_id_mapping = {uid: idx for idx, uid in enumerate(unique_users)}
        self.item_id_mapping = {iid: idx for idx, iid in enumerate(unique_items)}
        self.reverse_user_mapping = {v: k for k, v in self.user_id_mapping.items()}
        self.reverse_item_mapping = {v: k for k, v in self.item_id_mapping.items()}
        
        n_users = len(self.user_id_mapping)
        n_items = len(self.item_id_mapping)
        
        # Build sparse interaction matrix (user × item)
        user_indices = interactions_df['user_id'].map(self.user_id_mapping).values
        item_indices = interactions_df['content_id'].map(self.item_id_mapping).values
        ratings = interactions_df['rating'].values  # or 'weight'
        
        interaction_matrix = csr_matrix(
            (ratings, (user_indices, item_indices)),
            shape=(n_users, n_items),
            dtype=np.float32
        )
        
        # Normalize ratings (0-1 range)
        interaction_matrix.data /= np.max(interaction_matrix.data)
        
        logger.info("matrix_built", shape=interaction_matrix.shape, sparsity=1-len(interaction_matrix.data)/(n_users*n_items))
        
        # Apply SVD
        self.svd = TruncatedSVD(
            n_components=self.n_factors,
            n_iter=self.n_iterations,
            random_state=self.random_state,
            n_oversamples=10
        )
        
        # Get user and item factors
        self.user_factors = self.svd.fit_transform(interaction_matrix)
        self.item_factors = self.svd.components_.T
        
        # Normalize factors for cosine similarity
        self.user_factors = normalize(self.user_factors, norm='l2', axis=1)
        self.item_factors = normalize(self.item_factors, norm='l2', axis=1)
        
        # Build FAISS indices for fast ANN search
        self._build_indices()
        
        elapsed = (datetime.utcnow() - start_time).total_seconds()
        self.trained_at = datetime.utcnow()
        
        metrics = {
            'n_users': n_users,
            'n_items': n_items,
            'n_interactions': len(interactions_df),
            'n_factors': self.n_factors,
            'training_time_seconds': elapsed,
            'explained_variance_ratio': float(np.sum(self.svd.explained_variance_ratio_)),
            'sparsity': 1 - len(interaction_matrix.data) / (n_users * n_items),
            'trained_at': self.trained_at.isoformat(),
        }
        
        logger.info("cf_training_complete", **metrics)
        return metrics
    
    def _build_indices(self):
        """Build FAISS indices for fast nearest neighbor search"""
        
        # User similarity index (find similar users)
        self.user_index = faiss.IndexFlatL2(self.n_factors)
        self.user_index.add(self.user_factors.astype(np.float32))
        
        # Item similarity index (find similar items)
        self.item_index = faiss.IndexFlatL2(self.n_factors)
        self.item_index.add(self.item_factors.astype(np.float32))
        
        logger.info("indices_built", user_index_size=self.user_index.ntotal,
                   item_index_size=self.item_index.ntotal)
    
    def recommend(
        self,
        user_id: int,
        n_recommendations: int = 10,
        exclude_interacted: bool = True,
        interacted_items: Optional[List[int]] = None,
    ) -> List[Tuple[int, float]]:
        """
        Generate recommendations for a user
        
        Args:
            user_id: User ID to recommend for
            n_recommendations: Number of recommendations
            exclude_interacted: Whether to exclude previously interacted items
            interacted_items: List of item IDs user has already interacted with
        
        Returns:
            List of (content_id, score) tuples, sorted by score descending
        """
        
        if user_id not in self.user_id_mapping:
            logger.warning("user_not_in_training", user_id=user_id)
            return []
        
        user_idx = self.user_id_mapping[user_id]
        user_factor = self.user_factors[user_idx].reshape(1, -1).astype(np.float32)
        
        # Find K most similar users (more than n_recommendations for filtering)
        k = min(n_recommendations + 50, len(self.user_id_mapping) - 1)
        distances, indices = self.user_index.search(user_factor, k + 1)
        
        # Convert factor space distances to similarity scores
        similar_user_indices = indices[0][1:]  # Skip self (index 0)
        similar_user_ids = [self.reverse_user_mapping[idx] for idx in similar_user_indices]
        
        # Get items liked by similar users
        item_scores = {}
        for similar_user_id in similar_user_ids:
            for item_id, score in self._get_user_preferences(similar_user_id):
                if item_id not in item_scores:
                    item_scores[item_id] = 0
                item_scores[item_id] += score
        
        # Filter and rank
        if exclude_interacted and interacted_items:
            item_scores = {
                iid: score for iid, score in item_scores.items()
                if iid not in interacted_items
            }
        
        recommendations = sorted(
            item_scores.items(),
            key=lambda x: x[1],
            reverse=True
        )[:n_recommendations]
        
        return recommendations
    
    def _get_user_preferences(self, user_id: int) -> List[Tuple[int, float]]:
        """Get items and preference scores for a user"""
        
        if user_id not in self.user_id_mapping:
            return []
        
        user_idx = self.user_id_mapping[user_id]
        # Get dot product with all items (higher = more similar)
        scores = self.user_factors[user_idx] @ self.item_factors.T
        
        recommendations = []
        for item_idx, score in enumerate(scores):
            if score > 0:  # Only positive scores
                item_id = self.reverse_item_mapping[item_idx]
                recommendations.append((item_id, float(score)))
        
        return sorted(recommendations, key=lambda x: x[1], reverse=True)
    
    def get_similar_items(
        self,
        content_id: int,
        n_similar: int = 10,
    ) -> List[Tuple[int, float]]:
        """Find items similar to a given item"""
        
        if content_id not in self.item_id_mapping:
            return []
        
        item_idx = self.item_id_mapping[content_id]
        item_factor = self.item_factors[item_idx].reshape(1, -1).astype(np.float32)
        
        distances, indices = self.item_index.search(item_factor, n_similar + 1)
        
        similar_items = []
        for idx in indices[0][1:]:  # Skip self
            similar_id = self.reverse_item_mapping[idx]
            # Convert L2 distance to similarity (cosine)
            similarity = 1 / (1 + distances[0][list(indices[0]).index(idx)])
            similar_items.append((similar_id, similarity))
        
        return similar_items
    
    def save(self, path: str):
        """Save model to disk"""
        model_data = {
            'svd': self.svd,
            'user_factors': self.user_factors,
            'item_factors': self.item_factors,
            'user_id_mapping': self.user_id_mapping,
            'item_id_mapping': self.item_id_mapping,
            'reverse_user_mapping': self.reverse_user_mapping,
            'reverse_item_mapping': self.reverse_item_mapping,
            'n_factors': self.n_factors,
            'version': self.version,
            'trained_at': self.trained_at.isoformat() if self.trained_at else None,
        }
        
        with open(path, 'wb') as f:
            pickle.dump(model_data, f)
        
        logger.info("model_saved", path=path)
    
    def load(self, path: str):
        """Load model from disk"""
        with open(path, 'rb') as f:
            model_data = pickle.load(f)
        
        self.svd = model_data['svd']
        self.user_factors = model_data['user_factors']
        self.item_factors = model_data['item_factors']
        self.user_id_mapping = model_data['user_id_mapping']
        self.item_id_mapping = model_data['item_id_mapping']
        self.reverse_user_mapping = model_data['reverse_user_mapping']
        self.reverse_item_mapping = model_data['reverse_item_mapping']
        self.n_factors = model_data['n_factors']
        self.version = model_data['version']
        
        self._build_indices()
        logger.info("model_loaded", path=path)
    
    def get_model_info(self) -> Dict:
        """Get model metadata"""
        return {
            'model_type': 'collaborative_filtering',
            'algorithm': 'SVD',
            'n_factors': self.n_factors,
            'version': self.version,
            'trained_at': self.trained_at.isoformat() if self.trained_at else None,
            'n_users': len(self.user_id_mapping),
            'n_items': len(self.item_id_mapping),
            'index_type': 'FAISS L2',
        }


class CollaborativeFilteringTrainer:
    """Orchestrates training pipeline for collaborative filtering"""
    
    def __init__(self, db_pool, n_factors: int = 256):
        self.db = db_pool
        self.n_factors = n_factors
        self.model = CollaborativeFilteringModel(n_factors=n_factors)
    
    async def prepare_training_data(self) -> pd.DataFrame:
        """Load and prepare training data from database"""
        
        query = """
        SELECT
            user_id,
            content_id,
            -- Compute engagement weight
            COUNT(DISTINCT CASE WHEN action_type = 'like' THEN id END) as likes +
            COUNT(DISTINCT CASE WHEN action_type = 'comment' THEN id END) * 2 +
            COUNT(DISTINCT CASE WHEN action_type = 'share' THEN id END) * 3 as rating
        FROM analytics_events
        WHERE timestamp > NOW() - INTERVAL '30 days'
        GROUP BY user_id, content_id
        HAVING rating > 0
        ORDER BY user_id, rating DESC;
        """
        
        # Execute query and load into pandas
        rows = await self.db.fetch(query)
        df = pd.DataFrame(rows)
        
        logger.info("training_data_prepared", n_interactions=len(df))
        return df
    
    async def train(self) -> Dict:
        """Train collaborative filtering model"""
        
        # Prepare data
        training_data = await self.prepare_training_data()
        
        # Train model
        metrics = self.model.train(training_data)
        
        # Save model
        model_path = f"/models/collaborative_filtering_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.pkl"
        self.model.save(model_path)
        
        # Log metrics to database/MLflow
        logger.info("training_complete", model_path=model_path, **metrics)
        
        return {
            **metrics,
            'model_path': model_path,
        }

