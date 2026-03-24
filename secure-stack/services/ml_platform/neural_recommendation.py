"""
Phase 16: Neural Recommendation Network

Deep learning-based recommendations using dual-tower architecture.
- User tower: processes user behavioral features
- Item tower: processes content metadata features
- Output: Engagement probability (0.0-1.0)

Architecture: 5-layer DNN with embeddings, batch normalization, dropout
Training: PyTorch Lightning with distributed training
Framework: PyTorch + PyTorch Lightning
"""

import logging
from typing import Dict, List, Tuple, Optional, Any
from datetime import datetime
import json

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import Dataset, DataLoader
import pytorch_lightning as pl
from pytorch_lightning.callbacks import ModelCheckpoint, EarlyStopping
from pytorch_lightning import Trainer
import torchmetrics
import structlog

logger = structlog.get_logger()

# ============================================
# Data Loader
# ============================================

class RecommendationDataset(Dataset):
    """PyTorch Dataset for recommendation training"""
    
    def __init__(
        self,
        user_features: np.ndarray,
        item_features: np.ndarray,
        labels: np.ndarray,
        user_id_indices: np.ndarray,
        item_id_indices: np.ndarray,
    ):
        """
        Args:
            user_features: (n_samples, n_user_features)
            item_features: (n_samples, n_item_features)
            labels: (n_samples,) - binary engagement labels
            user_id_indices: (n_samples,) - user IDs for tracking
            item_id_indices: (n_samples,) - item IDs for tracking
        """
        self.user_features = torch.from_numpy(user_features).float()
        self.item_features = torch.from_numpy(item_features).float()
        self.labels = torch.from_numpy(labels).float()
        self.user_ids = user_id_indices
        self.item_ids = item_id_indices
    
    def __len__(self):
        return len(self.labels)
    
    def __getitem__(self, idx):
        return {
            'user_features': self.user_features[idx],
            'item_features': self.item_features[idx],
            'label': self.labels[idx],
            'user_id': self.user_ids[idx],
            'item_id': self.item_ids[idx],
        }


# ============================================
# Embedding & Tower Modules
# ============================================

class EmbeddingLayer(nn.Module):
    """Embedding layer for categorical features"""
    
    def __init__(self, vocab_size: int, embedding_dim: int = 32):
        super().__init__()
        self.embedding = nn.Embedding(vocab_size, embedding_dim)
        self.embedding_dim = embedding_dim
    
    def forward(self, x):
        return self.embedding(x.long())


class DenseLayer(nn.Module):
    """Dense layer with batch norm and dropout"""
    
    def __init__(self, in_features: int, out_features: int, dropout: float = 0.2):
        super().__init__()
        self.dense = nn.Linear(in_features, out_features)
        self.batch_norm = nn.BatchNorm1d(out_features)
        self.dropout = nn.Dropout(dropout)
    
    def forward(self, x):
        x = self.dense(x)
        x = self.batch_norm(x)
        x = F.relu(x)
        x = self.dropout(x)
        return x


class DualTowerEncoder(nn.Module):
    """Encodes user or item features into embeddings"""
    
    def __init__(
        self,
        input_dim: int,
        hidden_dims: List[int] = [256, 128, 64],
        embedding_dim: int = 32,
        dropout: float = 0.2,
    ):
        """
        Args:
            input_dim: Input feature dimension
            hidden_dims: Dimensions of hidden layers
            embedding_dim: Final embedding dimension
            dropout: Dropout rate
        """
        super().__init__()
        
        layers = []
        prev_dim = input_dim
        
        # Build tower layers
        for hidden_dim in hidden_dims:
            layers.append(DenseLayer(prev_dim, hidden_dim, dropout))
            prev_dim = hidden_dim
        
        # Final embedding layer
        layers.append(nn.Linear(prev_dim, embedding_dim))
        layers.append(nn.BatchNorm1d(embedding_dim))
        
        self.tower = nn.Sequential(*layers)
        self.embedding_dim = embedding_dim
    
    def forward(self, x):
        return self.tower(x)


# ============================================
# Recommendation Model
# ============================================

class NeuralRecommendationModel(pl.LightningModule):
    """Dual-tower neural recommendation model"""
    
    def __init__(
        self,
        n_user_features: int,
        n_item_features: int,
        embedding_dim: int = 32,
        hidden_dims: List[int] = [256, 128, 64],
        learning_rate: float = 0.001,
        dropout: float = 0.2,
    ):
        """
        Args:
            n_user_features: Number of user input features
            n_item_features: Number of item input features
            embedding_dim: Final embedding dimension
            hidden_dims: Hidden layer dimensions for towers
            learning_rate: Learning rate for optimizer
            dropout: Dropout rate
        """
        super().__init__()
        
        self.save_hyperparameters()
        self.learning_rate = learning_rate
        
        # User tower
        self.user_tower = DualTowerEncoder(
            input_dim=n_user_features,
            hidden_dims=hidden_dims,
            embedding_dim=embedding_dim,
            dropout=dropout,
        )
        
        # Item tower
        self.item_tower = DualTowerEncoder(
            input_dim=n_item_features,
            hidden_dims=hidden_dims,
            embedding_dim=embedding_dim,
            dropout=dropout,
        )
        
        # Interaction layer (combine embeddings)
        self.interaction_layer = nn.Sequential(
            nn.Linear(embedding_dim * 2, 64),
            nn.BatchNorm1d(64),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(64, 32),
            nn.BatchNorm1d(32),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(32, 1),
            nn.Sigmoid(),  # Output probability [0, 1]
        )
        
        # Metrics
        self.train_auc = torchmetrics.AUROC(task='binary')
        self.val_auc = torchmetrics.AUROC(task='binary')
        self.test_auc = torchmetrics.AUROC(task='binary')
        
        # Loss
        self.loss_fn = nn.BCELoss()
    
    def forward(self, user_features, item_features):
        """
        Forward pass
        
        Args:
            user_features: (batch_size, n_user_features)
            item_features: (batch_size, n_item_features)
        
        Returns:
            Engagement probability (batch_size, 1)
        """
        # Encode user and item features
        user_embedding = self.user_tower(user_features)
        item_embedding = self.item_tower(item_features)
        
        # Concatenate embeddings
        combined = torch.cat([user_embedding, item_embedding], dim=1)
        
        # Predict engagement
        prediction = self.interaction_layer(combined)
        
        return prediction
    
    def training_step(self, batch, batch_idx):
        """Training step"""
        user_feat = batch['user_features']
        item_feat = batch['item_features']
        labels = batch['label'].unsqueeze(1)
        
        predictions = self.forward(user_feat, item_feat)
        loss = self.loss_fn(predictions, labels)
        
        # Update metrics
        self.train_auc.update(predictions.squeeze(), labels.squeeze())
        
        self.log('train_loss', loss, on_step=True, on_epoch=True)
        
        return loss
    
    def validation_step(self, batch, batch_idx):
        """Validation step"""
        user_feat = batch['user_features']
        item_feat = batch['item_features']
        labels = batch['label'].unsqueeze(1)
        
        predictions = self.forward(user_feat, item_feat)
        loss = self.loss_fn(predictions, labels)
        
        # Update metrics
        self.val_auc.update(predictions.squeeze(), labels.squeeze())
        
        self.log('val_loss', loss, on_step=False, on_epoch=True)
        self.log('val_auc', self.val_auc, on_step=False, on_epoch=True)
        
        return loss
    
    def test_step(self, batch, batch_idx):
        """Test step"""
        user_feat = batch['user_features']
        item_feat = batch['item_features']
        labels = batch['label'].unsqueeze(1)
        
        predictions = self.forward(user_feat, item_feat)
        loss = self.loss_fn(predictions, labels)
        
        # Update metrics
        self.test_auc.update(predictions.squeeze(), labels.squeeze())
        
        self.log('test_loss', loss)
        self.log('test_auc', self.test_auc)
        
        return loss
    
    def on_epoch_end(self):
        """Reset metrics at epoch end"""
        self.train_auc.reset()
        self.val_auc.reset()
    
    def configure_optimizers(self):
        """Configure optimizer and scheduler"""
        optimizer = torch.optim.Adam(self.parameters(), lr=self.learning_rate)
        
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
            optimizer,
            mode='min',
            factor=0.5,
            patience=3,
            verbose=True,
        )
        
        return {
            'optimizer': optimizer,
            'lr_scheduler': {
                'scheduler': scheduler,
                'monitor': 'val_loss',
            }
        }
    
    def predict_proba(self, user_features, item_features, batch_size: int = 256):
        """Generate predictions for new data"""
        self.eval()
        
        dataset = RecommendationDataset(
            user_features=user_features,
            item_features=item_features,
            labels=np.zeros(len(user_features)),
            user_id_indices=np.arange(len(user_features)),
            item_id_indices=np.arange(len(item_features)),
        )
        
        loader = DataLoader(dataset, batch_size=batch_size, shuffle=False)
        
        predictions = []
        with torch.no_grad():
            for batch in loader:
                user_feat = batch['user_features']
                item_feat = batch['item_features']
                preds = self.forward(user_feat, item_feat)
                predictions.append(preds.squeeze().numpy())
        
        return np.concatenate(predictions, axis=0)


# ============================================
# Model Training Orchestrator
# ============================================

class NeuralRecommendationTrainer:
    """Trains neural recommendation model"""
    
    def __init__(
        self,
        db_pool,
        embedding_dim: int = 32,
        epochs: int = 20,
        batch_size: int = 1024,
        gpus: int = 1,
    ):
        self.db = db_pool
        self.embedding_dim = embedding_dim
        self.epochs = epochs
        self.batch_size = batch_size
        self.gpus = gpus
    
    async def prepare_training_data(self) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Load training data from feature store"""
        
        query = """
        SELECT
            uf.user_id,
            if.content_id,
            -- User features (normalize to 0-1)
            COALESCE(uf.engagement_rate, 0) as user_engagement,
            COALESCE(uf.interaction_frequency, 0) as user_frequency,
            COALESCE(uf.follower_count, 0) / 100000.0 as user_followers,
            COALESCE(uf.days_active_30d, 0) / 30.0 as user_activity,
            -- Item features
            COALESCE(if.view_count, 0) / 100000.0 as item_views,
            COALESCE(if.engagement_rate, 0) as item_engagement,
            COALESCE(if.virality_score, 0) / 10.0 as item_virality,
            CASE WHEN if.age_hours < 24 THEN 1 ELSE 0 END as item_fresh,
            -- Label: engaged if liked or commented
            CASE WHEN ief.user_liked_similar > 0 OR ief.user_commented_similar > 0
                THEN 1 ELSE 0 END as label
        FROM ml_features.user_features uf
        JOIN ml_features.item_features if ON 1=1  -- Cross join for sampling
        LEFT JOIN ml_features.interaction_features ief 
            ON uf.user_id = ief.user_id AND if.content_id = ief.content_id
        WHERE uf.computed_at > NOW() - INTERVAL '7 days'
        LIMIT 2000000;  -- 2M training samples
        """
        
        rows = await self.db.fetch(query)
        df = pd.DataFrame(rows)
        
        # Extract features
        user_feature_cols = ['user_engagement', 'user_frequency', 'user_followers', 'user_activity']
        item_feature_cols = ['item_views', 'item_engagement', 'item_virality', 'item_fresh']
        
        user_features = df[user_feature_cols].values.astype(np.float32)
        item_features = df[item_feature_cols].values.astype(np.float32)
        labels = df['label'].values.astype(np.float32)
        
        logger.info("training_data_loaded", n_samples=len(df))
        
        return user_features, item_features, labels
    
    async def train(self) -> Dict:
        """Train neural recommendation model"""
        
        # Prepare data
        user_features, item_features, labels = await self.prepare_training_data()
        
        # Split into train/val/test
        n_samples = len(labels)
        train_idx = np.random.choice(n_samples, int(0.8 * n_samples), replace=False)
        remaining_idx = np.setdiff1d(np.arange(n_samples), train_idx)
        val_idx = remaining_idx[:int(0.5 * len(remaining_idx))]
        test_idx = remaining_idx[int(0.5 * len(remaining_idx)):]
        
        # Create datasets
        train_dataset = RecommendationDataset(
            user_features[train_idx],
            item_features[train_idx],
            labels[train_idx],
            train_idx,
            train_idx,
        )
        
        val_dataset = RecommendationDataset(
            user_features[val_idx],
            item_features[val_idx],
            labels[val_idx],
            val_idx,
            val_idx,
        )
        
        test_dataset = RecommendationDataset(
            user_features[test_idx],
            item_features[test_idx],
            labels[test_idx],
            test_idx,
            test_idx,
        )
        
        # Create dataloaders
        train_loader = DataLoader(train_dataset, batch_size=self.batch_size, shuffle=True)
        val_loader = DataLoader(val_dataset, batch_size=self.batch_size)
        test_loader = DataLoader(test_dataset, batch_size=self.batch_size)
        
        # Create model
        model = NeuralRecommendationModel(
            n_user_features=user_features.shape[1],
            n_item_features=item_features.shape[1],
            embedding_dim=self.embedding_dim,
            learning_rate=0.001,
        )
        
        # Callbacks
        callbacks = [
            ModelCheckpoint(
                monitor='val_auc',
                mode='max',
                save_top_k=3,
                dirpath='./checkpoints',
                filename='neural_rec_{epoch:02d}_{val_auc:.4f}',
            ),
            EarlyStopping(
                monitor='val_auc',
                patience=5,
                mode='max',
            ),
        ]
        
        # Trainer
        trainer = Trainer(
            max_epochs=self.epochs,
            gpus=self.gpus,
            callbacks=callbacks,
            enable_progress_bar=True,
            log_every_n_steps=100,
        )
        
        # Train
        start_time = datetime.utcnow()
        trainer.fit(model, train_loader, val_loader)
        trainer.test(model, test_loader)
        elapsed = (datetime.utcnow() - start_time).total_seconds()
        
        # Save model
        model_path = f"./models/neural_rec_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.pt"
        trainer.save_checkpoint(model_path)
        
        metrics = {
            'model_type': 'neural_recommendation',
            'training_time_seconds': elapsed,
            'n_training_samples': len(train_dataset),
            'n_validation_samples': len(val_dataset),
            'n_test_samples': len(test_dataset),
            'embedding_dim': self.embedding_dim,
            'model_path': model_path,
            'trained_at': datetime.utcnow().isoformat(),
        }
        
        logger.info("neural_training_complete", **metrics)
        
        return metrics
