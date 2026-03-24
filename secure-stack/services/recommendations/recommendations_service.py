# ViralVine Phase 15: Recommendations Engine
# Advanced ML-based personalized content recommendation service
# Python 3.11+ with FastAPI, scikit-learn, pandas

from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, Session
import numpy as np
import pandas as pd
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import StandardScaler
import joblib
from datetime import datetime, timedelta
from typing import List, Optional, Dict, Tuple
import asyncio
import logging
from pydantic import BaseModel, Field
from enum import Enum
import json
import os
from functools import lru_cache
import psycopg2
from psycopg2.pool import SimpleConnectionPool
import hashlib
import httpx

# =============================================================================
# CONFIGURATION
# =============================================================================

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://viralvine:password@postgres:5432/viralvine")
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
MODEL_DIR = os.getenv("MODEL_DIR", "/models")

# =============================================================================
# TYPES & MODELS
# =============================================================================

class AlgorithmType(str, Enum):
    COLLABORATIVE = "collaborative"
    CONTENT_BASED = "content_based"
    TRENDING = "trending"
    PERSONALIZED = "personalized"
    HYBRID = "hybrid"

class RecommendationSection(str, Enum):
    FOR_YOU = "for_you"
    TRENDING = "trending"
    FOLLOWED = "followed"
    SIMILAR = "similar"
    NEW = "new"
    SPONSORED = "sponsored"

class ContentAffinity(BaseModel):
    """User's interest in content categories"""
    category: str
    score: float  # 0.0-1.0
    strength: str  # weak, moderate, strong

class UserProfile(BaseModel):
    """Complete user profile for recommendations"""
    user_id: str
    engagement_score: float
    virality_score: float
    trust_score: float
    moderation_score: float
    content_affinities: List[ContentAffinity]
    preferred_content_types: List[str]
    follower_count: int
    following_count: int
    avg_interaction_rate: float

class ContentItem(BaseModel):
    """Content item for recommendation"""
    content_id: str
    creator_id: str
    content_type: str
    category: str
    engagement_count: int
    view_count: int
    share_count: int
    comment_count: int
    like_count: int
    report_count: int
    published_at: str
    quality_score: float
    virality_coefficient: float
    embedded_vector: Optional[List[float]] = None

class Recommendation(BaseModel):
    """Single recommendation"""
    content_id: str
    algorithm: AlgorithmType
    confidence_score: float = Field(ge=0.0, le=1.0)
    reason: str
    section: RecommendationSection
    rank: int

class RecommendationBatch(BaseModel):
    """Batch of recommendations"""
    user_id: str
    recommendations: List[Recommendation]
    generated_at: str
    expires_at: str

class RecommendationResponse(BaseModel):
    """API response"""
    success: bool
    data: Optional[RecommendationBatch] = None
    error: Optional[str] = None
    timestamp: str

# =============================================================================
# DATABASE CONNECTION POOL
# =============================================================================

class DatabaseManager:
    def __init__(self, db_url: str):
        self.db_url = db_url
        self.engine = create_engine(db_url, pool_size=20, max_overflow=40)
        self.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
    
    def get_session(self) -> Session:
        return self.SessionLocal()
    
    def get_connection(self):
        return self.engine.raw_connection()

db_manager = DatabaseManager(DATABASE_URL)

def get_db():
    db = db_manager.get_session()
    try:
        yield db
    finally:
        db.close()

# =============================================================================
# RECOMMENDATION ALGORITHMS
# =============================================================================

class CollaborativeFiltering:
    """Recommend based on user-user similarity"""
    
    def __init__(self, db_manager: DatabaseManager):
        self.db_manager = db_manager
        self.user_item_matrix = None
        self.similarity_matrix = None
        self.scaler = StandardScaler()
    
    def build_user_item_matrix(self, user_id: str, lookback_days: int = 30):
        """Build interaction matrix for collaborative filtering"""
        with self.db_manager.get_connection() as conn:
            query = """
            SELECT 
              user_id,
              content_id,
              COUNT(*) as interaction_score
            FROM analytics_events
            WHERE event_timestamp > NOW() - INTERVAL '%d days'
              AND event_type IN ('content_view', 'content_like', 'content_share')
            GROUP BY user_id, content_id
            """ % lookback_days
            
            df = pd.read_sql(query, conn)
            return df.pivot_table(
                index='user_id',
                columns='content_id',
                values='interaction_score',
                fill_value=0
            )
    
    def find_similar_users(self, user_id: str, n_similar: int = 50) -> List[str]:
        """Find N most similar users"""
        matrix = self.build_user_item_matrix(user_id)
        
        if user_id not in matrix.index:
            return []
        
        user_vector = matrix.loc[user_id].values.reshape(1, -1)
        similarities = cosine_similarity(user_vector, matrix.values)[0]
        
        similar_indices = np.argsort(similarities)[-n_similar-1:-1][::-1]
        return [matrix.index[i] for i in similar_indices if similarities[i] > 0.3]
    
    def get_recommendations(self, user_id: str, n: int = 20) -> List[Tuple[str, float]]:
        """Get content recommendations"""
        similar_users = self.find_similar_users(user_id)
        
        if not similar_users:
            return []
        
        with self.db_manager.get_connection() as conn:
            placeholders = ','.join(["'%s'" % u for u in [user_id] + similar_users])
            query = f"""
            SELECT 
              content_id,
              AVG(
                CASE WHEN event_type = 'content_like' THEN 1.0
                     WHEN event_type = 'content_share' THEN 0.8
                     WHEN event_type = 'content_view' THEN 0.1
                     ELSE 0 END
              ) as avg_engagement
            FROM analytics_events
            WHERE user_id IN ({placeholders})
              AND content_id NOT IN (
                SELECT DISTINCT content_id FROM analytics_events
                WHERE user_id = '{user_id}'
              )
            GROUP BY content_id
            ORDER BY avg_engagement DESC
            LIMIT {n}
            """
            
            result = pd.read_sql(query, conn)
            return list(zip(result['content_id'], result['avg_engagement']))


class ContentBased:
    """Recommend based on content similarity"""
    
    def __init__(self, db_manager: DatabaseManager):
        self.db_manager = db_manager
    
    def get_user_interests(self, user_id: str) -> Dict[str, float]:
        """Determine user's content interests"""
        with self.db_manager.get_connection() as conn:
            query = """
            SELECT 
              c.category,
              COUNT(*) as interactions
            FROM analytics_events ae
            JOIN content c ON ae.content_id = c.id
            WHERE ae.user_id = %s
              AND ae.event_type IN ('content_like', 'content_share')
              AND ae.event_timestamp > NOW() - INTERVAL '30 days'
            GROUP BY c.category
            ORDER BY interactions DESC
            """
            
            df = pd.read_sql(query, conn, params=(user_id,))
            total = df['interactions'].sum()
            return dict(zip(df['category'], df['interactions'] / total))
    
    def get_recommendations(self, user_id: str, n: int = 20) -> List[Tuple[str, float]]:
        """Get content-based recommendations"""
        interests = self.get_user_interests(user_id)
        
        if not interests:
            return []
        
        with self.db_manager.get_connection() as conn:
            # Build weighted query for interested categories
            category_weights = ' + '.join([
                f"CASE WHEN category = '{cat}' THEN {score} ELSE 0 END"
                for cat, score in interests.items()
            ])
            
            query = f"""
            SELECT 
              id as content_id,
              ({category_weights}) as affinity_score,
              quality_score
            FROM content
            WHERE id NOT IN (
              SELECT DISTINCT content_id FROM analytics_events
              WHERE user_id = %s
            )
            AND created_at > NOW() - INTERVAL '7 days'
            ORDER BY (affinity_score * quality_score) DESC
            LIMIT {n}
            """
            
            df = pd.read_sql(query, conn, params=(user_id,))
            return list(zip(df['content_id'], df['affinity_score']))


class TrendingAlgorithm:
    """Recommend based on trending topics"""
    
    def __init__(self, db_manager: DatabaseManager):
        self.db_manager = db_manager
    
    def get_trending_content(self, n: int = 20) -> List[Tuple[str, float]]:
        """Get trending content for all users"""
        with self.db_manager.get_connection() as conn:
            query = """
            SELECT 
              content_id,
              (shares + comments) / NULLIF(views, 0) as virality,
              momentum_score
            FROM content_performance
            WHERE published_at > NOW() - INTERVAL '7 days'
              AND trend_status IN ('trending', 'viral')
            ORDER BY momentum_score DESC
            LIMIT %s
            """
            
            df = pd.read_sql(query, conn, params=(n,))
            return list(zip(df['content_id'], df['momentum_score']))
    
    def personalize_trending(self, user_id: str, trending_content: List[str], n: int = 20) -> List[Tuple[str, float]]:
        """Personalize trending recommendations"""
        interests = ContentBased(self.db_manager).get_user_interests(user_id)
        
        if not interests:
            return [(c, 0.5) for c in trending_content[:n]]
        
        with self.db_manager.get_connection() as conn:
            # Score trending content by user interest match
            scored = []
            for content_id in trending_content:
                query = "SELECT category FROM content WHERE id = %s"
                result = pd.read_sql(query, conn, params=(content_id,))
                
                if not result.empty:
                    category = result.iloc[0]['category']
                    interest_score = interests.get(category, 0.3)
                    scored.append((content_id, interest_score))
            
            return sorted(scored, key=lambda x: x[1], reverse=True)[:n]


class HybridRecommender:
    """Combine multiple algorithms"""
    
    def __init__(self, db_manager: DatabaseManager):
        self.db_manager = db_manager
        self.collaborative = CollaborativeFiltering(db_manager)
        self.content_based = ContentBased(db_manager)
        self.trending = TrendingAlgorithm(db_manager)
    
    def get_recommendations(self, user_id: str, n: int = 20) -> List[Recommendation]:
        """Get hybrid recommendations"""
        # Get from each algorithm
        collab = self.collaborative.get_recommendations(user_id, n)
        content = self.content_based.get_recommendations(user_id, n)
        trending = self.trending.get_trending_content(n)
        
        # Combine with weights
        combined = {}
        for content_id, score in collab:
            combined[content_id] = combined.get(content_id, 0) + score * 0.4
        
        for content_id, score in content:
            combined[content_id] = combined.get(content_id, 0) + score * 0.35
        
        for content_id, score in trending:
            combined[content_id] = combined.get(content_id, 0) + score * 0.25
        
        # Sort and return
        ranked = sorted(combined.items(), key=lambda x: x[1], reverse=True)[:n]
        
        recommendations = []
        for rank, (content_id, score) in enumerate(ranked, 1):
            recommendations.append(Recommendation(
                content_id=content_id,
                algorithm=AlgorithmType.HYBRID,
                confidence_score=min(score, 1.0),
                reason=f"Recommended based on your interests and trending content",
                section=RecommendationSection.FOR_YOU,
                rank=rank
            ))
        
        return recommendations

# =============================================================================
# FASTAPI APPLICATION
# =============================================================================

app = FastAPI(
    title="ViralVine Recommendations Engine",
    description="ML-powered personalized content recommendations",
    version="1.0.0"
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize recommenders
recommenders = {
    AlgorithmType.COLLABORATIVE: CollaborativeFiltering(db_manager),
    AlgorithmType.CONTENT_BASED: ContentBased(db_manager),
    AlgorithmType.TRENDING: TrendingAlgorithm(db_manager),
    AlgorithmType.HYBRID: HybridRecommender(db_manager),
}

# =============================================================================
# API ENDPOINTS
# =============================================================================

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "up",
        "service": "recommendations",
        "timestamp": datetime.utcnow().isoformat()
    }

@app.get("/ready")
async def ready_check():
    """Readiness check"""
    try:
        with db_manager.get_connection() as conn:
            conn.cursor().execute("SELECT 1")
        return {"ready": True, "database": "connected"}
    except Exception as e:
        logger.error(f"Readiness check failed: {e}")
        return {"ready": False, "error": str(e)}, 503

@app.post("/api/v1/recommendations/{user_id}")
async def get_recommendations(
    user_id: str,
    algorithm: AlgorithmType = AlgorithmType.HYBRID,
    limit: int = 20,
    section: Optional[RecommendationSection] = None,
    authorization: Optional[str] = Header(None)
) -> RecommendationResponse:
    """Get personalized recommendations for user"""
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing authorization")
    
    try:
        recommender = recommenders.get(algorithm)
        if not recommender:
            raise ValueError(f"Unknown algorithm: {algorithm}")
        
        # Get recommendations
        if algorithm == AlgorithmType.COLLABORATIVE:
            recs = recommender.get_recommendations(user_id, limit)
            recommendations = [
                Recommendation(
                    content_id=c_id,
                    algorithm=algorithm,
                    confidence_score=score,
                    reason="Based on users with similar interests",
                    section=section or RecommendationSection.FOR_YOU,
                    rank=i+1
                )
                for i, (c_id, score) in enumerate(recs)
            ]
        elif algorithm == AlgorithmType.CONTENT_BASED:
            recs = recommender.get_recommendations(user_id, limit)
            recommendations = [
                Recommendation(
                    content_id=c_id,
                    algorithm=algorithm,
                    confidence_score=score,
                    reason="Based on your content preferences",
                    section=section or RecommendationSection.FOR_YOU,
                    rank=i+1
                )
                for i, (c_id, score) in enumerate(recs)
            ]
        elif algorithm == AlgorithmType.TRENDING:
            trending_content = recommender.get_trending_content(limit)
            personalized = recommender.personalize_trending(user_id, [c for c, _ in trending_content], limit)
            recommendations = [
                Recommendation(
                    content_id=c_id,
                    algorithm=algorithm,
                    confidence_score=score,
                    reason="Currently trending in your interests",
                    section=section or RecommendationSection.TRENDING,
                    rank=i+1
                )
                for i, (c_id, score) in enumerate(personalized)
            ]
        else:  # HYBRID
            recommendations = recommender.get_recommendations(user_id, limit)
        
        # Store recommendations in database
        with db_manager.get_connection() as conn:
            for rec in recommendations:
                cursor = conn.cursor()
                cursor.execute("""
                    INSERT INTO recommendations 
                    (user_id, recommended_content_id, algorithm, confidence_score, reason, recommendation_rank, section, recommended_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
                """,
                (user_id, rec.content_id, rec.algorithm.value, rec.confidence_score, rec.reason, rec.rank, rec.section.value))
            conn.commit()
        
        now = datetime.utcnow()
        expires = now + timedelta(hours=24)
        
        batch = RecommendationBatch(
            user_id=user_id,
            recommendations=recommendations,
            generated_at=now.isoformat(),
            expires_at=expires.isoformat()
        )
        
        return RecommendationResponse(
            success=True,
            data=batch,
            timestamp=now.isoformat()
        )
    
    except Exception as e:
        logger.error(f"Recommendation error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/v1/recommendations/{user_id}/feedback")
async def record_recommendation_feedback(
    user_id: str,
    content_id: str,
    feedback: str,  # helpful, not_interested, report_abuse
    authorization: Optional[str] = Header(None)
):
    """Record user feedback on recommendations"""
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing authorization")
    
    try:
        with db_manager.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                UPDATE recommendations
                SET user_feedback = %s
                WHERE user_id = %s AND recommended_content_id = %s
            """, (feedback, user_id, content_id))
            conn.commit()
        
        return {"success": True, "message": "Feedback recorded"}
    
    except Exception as e:
        logger.error(f"Feedback error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/v1/recommendations/trending/global")
async def get_global_trending(
    limit: int = 20,
    authorization: Optional[str] = Header(None)
):
    """Get global trending recommendations"""
    
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing authorization")
    
    try:
        trending_recommender = TrendingAlgorithm(db_manager)
        trending = trending_recommender.get_trending_content(limit)
        
        recommendations = [
            Recommendation(
                content_id=c_id,
                algorithm=AlgorithmType.TRENDING,
                confidence_score=score,
                reason="Trending globally today",
                section=RecommendationSection.TRENDING,
                rank=i+1
            )
            for i, (c_id, score) in enumerate(trending)
        ]
        
        return {
            "success": True,
            "data": [rec.dict() for rec in recommendations],
            "timestamp": datetime.utcnow().isoformat()
        }
    
    except Exception as e:
        logger.error(f"Trending error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# =============================================================================
# BACKGROUND JOBS
# =============================================================================

async def periodic_model_update():
    """Periodically retrain recommendation models"""
    while True:
        try:
            logger.info("Starting model retraining...")
            # This would run ML model training/updates
            await asyncio.sleep(3600)  # Every hour
        except Exception as e:
            logger.error(f"Model update error: {e}")

async def cleanup_expired_recommendations():
    """Remove expired recommendations"""
    while True:
        try:
            with db_manager.get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    DELETE FROM recommendations
                    WHERE expired_at IS NOT NULL AND expired_at < NOW()
                """)
                deleted = cursor.rowcount
                conn.commit()
                logger.info(f"Cleaned up {deleted} expired recommendations")
            
            await asyncio.sleep(3600)  # Daily
        except Exception as e:
            logger.error(f"Cleanup error: {e}")

@app.on_event("startup")
async def startup_event():
    """Start background tasks"""
    asyncio.create_task(periodic_model_update())
    asyncio.create_task(cleanup_expired_recommendations())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5001, workers=4)
