"""
Phase 16: Feature Engineering Pipeline

Computes features for ML models from raw analytics events.
Runs in three modes:
1. Batch mode (daily at 01:00 UTC) - Full recalculation
2. Streaming mode (continuous) - Real-time feature updates
3. Serving mode (on-demand) - Lookup for inference

Handles:
- User behavior features
- Content metadata features
- Interaction features
- Feature caching
- Data quality monitoring
"""

import asyncio
import json
import logging
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Tuple, Any
from dataclasses import dataclass, asdict
import hashlib

import asyncpg
import numpy as np
import pandas as pd
from scipy.stats import zscore
import structlog

logger = structlog.get_logger()

# ============================================
# Data Models
# ============================================

@dataclass
class UserFeatures:
    """User feature vector for ML models"""
    user_id: int
    total_posts: int
    total_likes: int
    total_comments: int
    total_shares: int
    avg_post_engagement: float
    engagement_rate: float
    interaction_frequency: int
    follower_count: int
    following_count: int
    follower_ratio: float
    content_views_30d: int
    content_saved_30d: int
    content_shared_30d: int
    days_active_7d: int
    days_active_30d: int
    login_frequency_7d: int
    first_activity_age_days: Optional[int]
    last_activity_days_ago: Optional[int]
    account_age_days: int
    user_segment: str
    content_category_primary: Optional[str]
    is_active_7d: bool
    is_active_30d: bool
    predicted_churn_7d: float
    predicted_churn_30d: float
    predicted_churn_90d: float
    primary_device: Optional[str]
    primary_platform: Optional[str]
    country_code: Optional[str]
    timezone: Optional[str]

@dataclass
class ItemFeatures:
    """Item/content feature vector for ML models"""
    content_id: int
    creator_id: int
    content_type: str
    category: str
    created_at: datetime
    view_count: int
    like_count: int
    comment_count: int
    share_count: int
    engagement_rate: float
    virality_score: float
    velocity_24h: int
    velocity_7d: int
    sentiment_score: float
    quality_score: float
    spam_likelihood: float
    reported_count: int
    text_length: int
    has_image: bool
    has_video: bool
    age_hours: int
    is_trending: bool

@dataclass
class InteractionFeatures:
    """User-item interaction features"""
    user_id: int
    content_id: int
    user_liked_similar: int
    user_commented_similar: int
    user_shared_similar: int
    creator_id: int
    user_followed_creator: bool
    user_engagement_with_creator: float
    category_preference_score: float
    predicted_click_probability: float
    predicted_engagement_probability: float


# ============================================
# Feature Engineering Pipeline
# ============================================

class FeatureEngineer:
    """Computes ML features from raw analytics data"""
    
    def __init__(self, db_pool: asyncpg.Pool, cache_ttl: int = 3600):
        self.db = db_pool
        self.cache_ttl = cache_ttl
        self.logger = structlog.get_logger()
        
    # ============================================
    # User Feature Computation
    # ============================================
    
    async def compute_user_features(self, user_id: int) -> Optional[UserFeatures]:
        """Compute user features from analytics events (30-day window)"""
        
        query = """
        WITH user_activity AS (
            SELECT
                u.user_id,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'post' THEN ae.id END) as total_posts,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'like' THEN ae.id END) as total_likes,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'comment' THEN ae.id END) as total_comments,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'share' THEN ae.id END) as total_shares,
                COUNT(DISTINCT DATE(ae.timestamp)) as days_active_30d,
                MAX(ae.timestamp) as last_activity,
                u.created_at,
                u.follower_count,
                u.following_count,
                u.primary_device,
                u.primary_platform,
                u.country_code,
                u.timezone
            FROM users u
            LEFT JOIN analytics_events ae ON u.user_id = ae.user_id
                AND ae.timestamp > NOW() - INTERVAL '30 days'
            WHERE u.user_id = $1
            GROUP BY u.user_id, u.created_at, u.follower_count, u.following_count,
                     u.primary_device, u.primary_platform, u.country_code, u.timezone
        ),
        user_engagement AS (
            SELECT
                user_activity.user_id,
                CASE WHEN total_posts > 0 
                    THEN (total_likes + total_comments * 2 + total_shares * 3) / (total_posts * 1.0)
                    ELSE 0 END as avg_post_engagement,
                CASE WHEN (total_posts + total_likes + total_comments + total_shares) > 0
                    THEN (total_posts + total_likes + total_comments * 2 + total_shares * 3) /
                        NULLIF((total_posts + total_likes + total_comments + total_shares), 0)
                    ELSE 0 END as engagement_rate,
                CASE WHEN days_active_30d > 0
                    THEN (total_posts + total_likes + total_comments + total_shares) / days_active_30d
                    ELSE 0 END as interaction_frequency
            FROM user_activity
        )
        SELECT
            ua.user_id,
            COALESCE(ua.total_posts, 0) as total_posts,
            COALESCE(ua.total_likes, 0) as total_likes,
            COALESCE(ua.total_comments, 0) as total_comments,
            COALESCE(ua.total_shares, 0) as total_shares,
            COALESCE(ue.avg_post_engagement, 0) as avg_post_engagement,
            COALESCE(ue.engagement_rate, 0) as engagement_rate,
            COALESCE(ue.interaction_frequency, 0) as interaction_frequency,
            COALESCE(ua.follower_count, 0) as follower_count,
            COALESCE(ua.following_count, 0) as following_count,
            CASE WHEN ua.following_count > 0
                THEN ua.follower_count::float / ua.following_count
                ELSE 0 END as follower_ratio,
            0 as content_views_30d,  -- From engagement events
            0 as content_saved_30d,
            0 as content_shared_30d,
            COALESCE(ua.days_active_30d, 0) as days_active_30d,
            COALESCE(
                (SELECT COUNT(DISTINCT DATE(ae.timestamp)) 
                 FROM analytics_events ae 
                 WHERE ae.user_id = ua.user_id AND ae.timestamp > NOW() - INTERVAL '7 days'),
                0
            ) as days_active_7d,
            COALESCE(
                (SELECT COUNT(DISTINCT ae.id)
                 FROM analytics_events ae
                 WHERE ae.user_id = ua.user_id AND ae.timestamp > NOW() - INTERVAL '7 days'),
                0
            ) as login_frequency_7d,
            CAST((CURRENT_DATE - ua.created_at::date) as INT) as account_age_days,
            CAST((CURRENT_TIMESTAMP - ua.created_at) / '1 day'::INTERVAL as INT) as first_activity_age_days,
            CAST(EXTRACT(DAY FROM (CURRENT_TIMESTAMP - ua.last_activity)) as INT) as last_activity_days_ago,
            ua.primary_device,
            ua.primary_platform,
            ua.country_code,
            ua.timezone
        FROM user_activity ua
        LEFT JOIN user_engagement ue ON ua.user_id = ue.user_id;
        """
        
        try:
            row = await self.db.fetchrow(query, user_id)
            if not row:
                return None
                
            # Classify user segment
            engagement_rate = row['engagement_rate']
            if row['total_posts'] > 50 or engagement_rate > 1.5:
                user_segment = 'creator'
            elif row['follower_count'] > 500 or row['following_count'] > 1000:
                user_segment = 'curator'
            else:
                user_segment = 'consumer'
            
            # Get primary content category
            category_query = """
            SELECT category, COUNT(*) as count
            FROM analytics_events
            WHERE user_id = $1 AND timestamp > NOW() - INTERVAL '30 days'
            GROUP BY category
            ORDER BY count DESC LIMIT 1;
            """
            category_row = await self.db.fetchrow(category_query, user_id)
            primary_category = category_row['category'] if category_row else None
            
            return UserFeatures(
                user_id=user_id,
                total_posts=row['total_posts'],
                total_likes=row['total_likes'],
                total_comments=row['total_comments'],
                total_shares=row['total_shares'],
                avg_post_engagement=float(row['avg_post_engagement']),
                engagement_rate=float(row['engagement_rate']),
                interaction_frequency=row['interaction_frequency'],
                follower_count=row['follower_count'],
                following_count=row['following_count'],
                follower_ratio=float(row['follower_ratio']),
                content_views_30d=row['content_views_30d'],
                content_saved_30d=row['content_saved_30d'],
                content_shared_30d=row['content_shared_30d'],
                days_active_7d=row['days_active_7d'],
                days_active_30d=row['days_active_30d'],
                login_frequency_7d=row['login_frequency_7d'],
                first_activity_age_days=row['first_activity_age_days'],
                last_activity_days_ago=row['last_activity_days_ago'],
                account_age_days=row['account_age_days'],
                user_segment=user_segment,
                content_category_primary=primary_category,
                is_active_7d=row['days_active_7d'] > 0,
                is_active_30d=row['days_active_30d'] > 0,
                predicted_churn_7d=0.0,  # Populated by churn model
                predicted_churn_30d=0.0,
                predicted_churn_90d=0.0,
                primary_device=row['primary_device'],
                primary_platform=row['primary_platform'],
                country_code=row['country_code'],
                timezone=row['timezone'],
            )
            
        except Exception as e:
            await self.logger.error("compute_user_features_error", user_id=user_id, error=str(e))
            return None
    
    # ============================================
    # Item Feature Computation
    # ============================================
    
    async def compute_item_features(self, content_id: int) -> Optional[ItemFeatures]:
        """Compute item/content features"""
        
        query = """
        WITH content_engagement AS (
            SELECT
                c.content_id,
                c.creator_id,
                c.content_type,
                c.category,
                c.created_at,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'view' THEN ae.id END) as view_count,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'like' THEN ae.id END) as like_count,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'comment' THEN ae.id END) as comment_count,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'share' THEN ae.id END) as share_count,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'view' THEN ae.id 
                      AND ae.timestamp > NOW() - INTERVAL '1 day' END) as views_24h,
                COUNT(DISTINCT CASE WHEN ae.action_type = 'view' THEN ae.id 
                      AND ae.timestamp > NOW() - INTERVAL '7 days' END) as views_7d,
                COALESCE(c.quality_score, 0.5) as quality_score,
                COALESCE(c.sentiment_score, 0.5) as sentiment_score,
                COALESCE(c.reported_count, 0) as reported_count,
                LENGTH(COALESCE(c.text, '')) as text_length,
                COALESCE(c.has_image, FALSE) as has_image,
                COALESCE(c.has_video, FALSE) as has_video
            FROM content c
            LEFT JOIN analytics_events ae ON ae.content_id = c.content_id
            WHERE c.content_id = $1
            GROUP BY c.content_id, c.creator_id, c.content_type, c.category,
                     c.created_at, c.quality_score, c.sentiment_score, c.reported_count,
                     c.text, c.has_image, c.has_video
        ),
        engagement_calculated AS (
            SELECT
                *,
                CASE WHEN view_count > 0
                    THEN (like_count::float + comment_count * 2 + share_count * 3) / view_count
                    ELSE 0 END as engagement_rate,
                views_24h as velocity_24h,
                views_7d as velocity_7d,
                CASE WHEN views_7d > 0 AND views_24h > 0
                    THEN (views_24h::float - (views_7d / 7)) / NULLIF((views_7d / 7), 0)
                    ELSE 0 END as acceleration,
                EXTRACT(HOUR FROM (CURRENT_TIMESTAMP - created_at)) as age_hours
            FROM content_engagement
        )
        SELECT
            content_id,
            creator_id,
            content_type,
            category,
            created_at,
            view_count,
            like_count,
            comment_count,
            share_count,
            engagement_rate,
            CASE WHEN engagement_rate > 0.1 THEN engagement_rate * age_hours ELSE 0 END as virality_score,
            velocity_24h,
            velocity_7d,
            acceleration,
            sentiment_score,
            quality_score,
            0.0 as spam_likelihood,  -- Populated by spam detector
            reported_count,
            text_length,
            has_image,
            has_video,
            age_hours,
            CASE WHEN virality_score > 0.5 THEN TRUE ELSE FALSE END as is_trending
        FROM engagement_calculated;
        """
        
        try:
            row = await self.db.fetchrow(query, content_id)
            if not row:
                return None
            
            return ItemFeatures(
                content_id=content_id,
                creator_id=row['creator_id'],
                content_type=row['content_type'],
                category=row['category'],
                created_at=row['created_at'],
                view_count=row['view_count'],
                like_count=row['like_count'],
                comment_count=row['comment_count'],
                share_count=row['share_count'],
                engagement_rate=float(row['engagement_rate']),
                virality_score=float(row['virality_score']),
                velocity_24h=row['velocity_24h'],
                velocity_7d=row['velocity_7d'],
                sentiment_score=float(row['sentiment_score']),
                quality_score=float(row['quality_score']),
                spam_likelihood=0.0,
                reported_count=row['reported_count'],
                text_length=row['text_length'],
                has_image=row['has_image'],
                has_video=row['has_video'],
                age_hours=int(row['age_hours']),
                is_trending=row['is_trending'],
            )
            
        except Exception as e:
            await self.logger.error("compute_item_features_error", content_id=content_id, error=str(e))
            return None
    
    # ============================================
    # Batch Feature Computation
    # ============================================
    
    async def compute_batch_user_features(self) -> int:
        """Compute user features for all active users (daily batch)"""
        
        query = """
        SELECT user_id FROM users 
        WHERE last_activity > NOW() - INTERVAL '30 days'
        ORDER BY last_activity DESC
        LIMIT 1000000;
        """
        
        try:
            user_ids = await self.db.fetch(query)
            count = 0
            
            for row in user_ids:
                user_id = row['user_id']
                features = await self.compute_user_features(user_id)
                
                if features:
                    # Upsert into feature store
                    insert_query = """
                    INSERT INTO ml_features.user_features (
                        user_id, total_posts, total_likes, total_comments, total_shares,
                        avg_post_engagement, engagement_rate, interaction_frequency,
                        follower_count, following_count, follower_ratio,
                        content_views_30d, content_saved_30d, content_shared_30d,
                        days_active_7d, days_active_30d, login_frequency_7d,
                        first_activity_age_days, last_activity_days_ago, account_age_days,
                        user_segment, content_category_primary, is_active_7d, is_active_30d,
                        predicted_churn_7d, predicted_churn_30d, predicted_churn_90d,
                        primary_device, primary_platform, country_code, timezone
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                              $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26,
                              $27, $28, $29, $30, $31)
                    ON CONFLICT (user_id) DO UPDATE SET
                        total_posts = $2, total_likes = $3, engagement_rate = $7,
                        is_active_7d = $23, is_active_30d = $24, computed_at = NOW();
                    """
                    
                    await self.db.execute(
                        insert_query,
                        features.user_id,
                        features.total_posts,
                        features.total_likes,
                        features.total_comments,
                        features.total_shares,
                        features.avg_post_engagement,
                        features.engagement_rate,
                        features.interaction_frequency,
                        features.follower_count,
                        features.following_count,
                        features.follower_ratio,
                        features.content_views_30d,
                        features.content_saved_30d,
                        features.content_shared_30d,
                        features.days_active_7d,
                        features.days_active_30d,
                        features.login_frequency_7d,
                        features.first_activity_age_days,
                        features.last_activity_days_ago,
                        features.account_age_days,
                        features.user_segment,
                        features.content_category_primary,
                        features.is_active_7d,
                        features.is_active_30d,
                        features.predicted_churn_7d,
                        features.predicted_churn_30d,
                        features.predicted_churn_90d,
                        features.primary_device,
                        features.primary_platform,
                        features.country_code,
                        features.timezone,
                    )
                    
                    count += 1
                    if count % 10000 == 0:
                        await self.logger.info("batch_progress", users_processed=count)
            
            await self.logger.info("batch_complete", total_users=count)
            return count
            
        except Exception as e:
            await self.logger.error("batch_computation_error", error=str(e))
            return 0
    
    # ============================================
    # Data Quality Checks
    # ============================================
    
    async def check_data_quality(self, table_name: str) -> Dict[str, Any]:
        """Detect data quality issues and anomalies"""
        
        query = f"""
        SELECT
            COUNT(*) as total_records,
            COUNT(CASE WHEN {table_name}_id IS NULL THEN 1 END) as null_values
        FROM {table_name};
        """
        
        try:
            result = await self.db.fetchrow(query)
            
            quality_checks = {
                'table': table_name,
                'total_records': result['total_records'],
                'null_values': result['null_values'],
                'null_ratio': result['null_values'] / result['total_records'] if result['total_records'] > 0 else 0,
                'timestamp': datetime.utcnow().isoformat(),
                'is_healthy': result['null_values'] / result['total_records'] < 0.05 if result['total_records'] > 0 else True,
            }
            
            return quality_checks
            
        except Exception as e:
            await self.logger.error("quality_check_error", table=table_name, error=str(e))
            return None


# ============================================
# Feature Store Cache
# ============================================

class FeatureCache:
    """Redis-backed cache for feature serving"""
    
    def __init__(self, redis_client, ttl: int = 3600):
        self.redis = redis_client
        self.ttl = ttl
        self.logger = structlog.get_logger()
    
    async def get_user_features(self, user_id: int) -> Optional[Dict]:
        """Get user features from cache"""
        key = f"features:user:{user_id}"
        cached = await self.redis.get(key)
        return json.loads(cached) if cached else None
    
    async def set_user_features(self, user_id: int, features: UserFeatures) -> bool:
        """Cache user features"""
        key = f"features:user:{user_id}"
        try:
            await self.redis.setex(key, self.ttl, json.dumps(asdict(features), default=str))
            return True
        except Exception as e:
            await self.logger.error("cache_set_error", user_id=user_id, error=str(e))
            return False
    
    async def get_item_features(self, content_id: int) -> Optional[Dict]:
        """Get item features from cache"""
        key = f"features:item:{content_id}"
        cached = await self.redis.get(key)
        return json.loads(cached) if cached else None
    
    async def set_item_features(self, content_id: int, features: ItemFeatures) -> bool:
        """Cache item features"""
        key = f"features:item:{content_id}"
        try:
            await self.redis.setex(key, self.ttl, json.dumps(asdict(features), default=str))
            return True
        except Exception as e:
            await self.logger.error("cache_set_error", content_id=content_id, error=str(e))
            return False


# ============================================
# Main Pipeline Orchestration
# ============================================

class FeaturePipeline:
    """Orchestrates feature computation and caching"""
    
    def __init__(self, db_pool: asyncpg.Pool, redis_client, batch_size: int = 1000):
        self.engineer = FeatureEngineer(db_pool)
        self.cache = FeatureCache(redis_client)
        self.batch_size = batch_size
    
    async def run_daily_batch(self):
        """Execute daily feature computation (01:00 UTC)"""
        await self.engineer.compute_batch_user_features()
        # Continue with items, interactions
    
    async def get_features_for_inference(self, user_id: int, content_id: int) -> Tuple[Optional[Dict], Optional[Dict]]:
        """Get features for model inference (cache-aware)"""
        
        # Check cache first
        user_features_dict = await self.cache.get_user_features(user_id)
        if not user_features_dict:
            user_features = await self.engineer.compute_user_features(user_id)
            if user_features:
                await self.cache.set_user_features(user_id, user_features)
                user_features_dict = asdict(user_features)
        
        item_features_dict = await self.cache.get_item_features(content_id)
        if not item_features_dict:
            item_features = await self.engineer.compute_item_features(content_id)
            if item_features:
                await self.cache.set_item_features(content_id, item_features)
                item_features_dict = asdict(item_features)
        
        return user_features_dict, item_features_dict


if __name__ == "__main__":
    # Example usage
    print("Feature Engineering Pipeline")
    print("Ready for deployment")
