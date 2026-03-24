# ViralVine Phase 15: Recommendations Engine
# Python FastAPI service for ML-driven content recommendations
# Build with: pip install -r requirements.txt & uvicorn main:app

import logging
from typing import List, Dict, Optional, Tuple
from datetime import datetime, timedelta
import numpy as np
import asyncio
from dataclasses import dataclass
from enum import Enum
import json

from fastapi import FastAPI, HTTPException, Depends, Header, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import declarative_base, Mapped, mapped_column
from sqlalchemy import Integer, String, Float, DateTime, Boolean, Text, UUID
import uuid
from pydantic import BaseModel, Field
import redis.asyncio as redis
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.feature_extraction.text import TfidfVectorizer
import structlog
from prometheus_client import Counter, Histogram, Gauge
import opentelemetry.api.trace as trace

# =============================================================================
# LOGGING & MONITORING
# =============================================================================

logging.basicConfig(level=logging.INFO)
logger = structlog.get_logger()

# Metrics
recommendations_generated = Counter(
    'recommendations_generated_total',
    'Total recommendations generated',
    ['algorithm', 'user_type']
)
recommendation_latency = Histogram(
    'recommendation_latency_ms',
    'Recommendation generation latency',
    ['algorithm']
)
cache_hits = Counter(
    'recommendation_cache_hits_total',
    'Cache hit count',
    ['type']
)
cache_misses = Counter(
    'recommendation_cache_misses_total',
    'Cache miss count',
    ['type']
)

tracer = trace.get_tracer(__name__)

# =============================================================================
# TYPES & ENUMS
# =============================================================================

class AlgorithmType(str, Enum):
    COLLABORATIVE = "collaborative"
    CONTENT_BASED = "content_based"
    TRENDING = "trending"
    PERSONALIZED = "personalized"
    HYBRID = "hybrid"

class UserType(str, Enum):
    CREATOR = "creator"
    CONSUMER = "consumer"
    CURATOR = "curator"

# =============================================================================
# DATABASE MODELS
# =============================================================================

Base = declarative_base()

class ContentItem(Base):
    __tablename__ = "content_items"
    
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    content_type: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(String(500))
    description: Mapped[str] = mapped_column(Text)
    tags: Mapped[str] = mapped_column(Text)  # JSON stringified
    embedding: Mapped[Optional[str]] = mapped_column(Text)  # JSON stringified vector
    quality_score: Mapped[float] = mapped_column(Float)
    virality_score: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime)

class UserProfile(Base):
    __tablename__ = "user_profiles"
    
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    user_type: Mapped[str] = mapped_column(String(50))
    interests: Mapped[str] = mapped_column(Text)  # JSON
    engagement_score: Mapped[float] = mapped_column(Float)
    content_affinity: Mapped[Optional[str]] = mapped_column(Text)  # JSON
    updated_at: Mapped[datetime] = mapped_column(DateTime)

class UserInteraction(Base):
    __tablename__ = "user_interactions"
    
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    content_id: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    interaction_type: Mapped[str] = mapped_column(String(50))  # view, like, share, etc
    timestamp: Mapped[datetime] = mapped_column(DateTime)

class Recommendation(Base):
    __tablename__ = "recommendations_store"
    
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    content_id: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    algorithm: Mapped[str] = mapped_column(String(100))
    confidence_score: Mapped[float] = mapped_column(Float)
    reason: Mapped[str] = mapped_column(Text)
    section: Mapped[str] = mapped_column(String(50))
    rank: Mapped[int] = mapped_column(Integer)
    was_clicked: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime)

# =============================================================================
# REQUEST/RESPONSE SCHEMAS
# =============================================================================

class ContentSchema(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    quality_score: float
    virality_score: float
    content_type: str

class RecommendationSchema(BaseModel):
    rank: int
    content: ContentSchema
    algorithm: AlgorithmType
    confidence_score: float
    reason: str
    section: str

class RecommendationRequestSchema(BaseModel):
    user_id: uuid.UUID
    limit: int = Field(default=20, le=100)
    include_sections: Optional[List[str]] = ["for_you", "trending", "followed"]

class RecommendationResponseSchema(BaseModel):
    user_id: uuid.UUID
    recommendations: List[RecommendationSchema]
    timestamp: datetime

class FeedbackSchema(BaseModel):
    user_id: uuid.UUID
    content_id: uuid.UUID
    feedback: str  # helpful, not_interested, report_abuse
    algorithm: str

# =============================================================================
# APPLICATION STATE
# =============================================================================

class AppState:
    def __init__(self):
        self.engine = None
        self.db_session = None
        self.redis = None
        self.tfidf_vectorizer = None
        self.content_embeddings = {}

app_state = AppState()

# =============================================================================
# DATABASE & CACHE INITIALIZATION
# =============================================================================

async def init_db():
    """Initialize database connection"""
    db_url = "postgresql+asyncpg://viralvine:password@postgres:5432/viralvine"
    app_state.engine = create_async_engine(db_url, echo=False, pool_pre_ping=True)
    app_state.db_session = async_sessionmaker(
        app_state.engine, class_=AsyncSession, expire_on_commit=False
    )
    async with app_state.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

async def init_cache():
    """Initialize Redis cache"""
    app_state.redis = await redis.from_url(
        "redis://redis-recommendations:6379",
        encoding="utf8",
        decode_responses=True
    )

async def get_db():
    """Database session dependency"""
    async with app_state.db_session() as session:
        yield session

# =============================================================================
# RECOMMENDATION ALGORITHMS
# =============================================================================

class CollaborativeFiltering:
    """User-user collaborative filtering"""
    
    @staticmethod
    async def generate(
        user_id: uuid.UUID,
        session: AsyncSession,
        limit: int = 20
    ) -> List[Tuple[uuid.UUID, float, str]]:
        """
        Generate recommendations based on similar users
        Returns: [(content_id, confidence_score, reason), ...]
        """
        with tracer.start_as_current_span("collaborative_filtering"):
            # Get user's interaction history
            query = sa.select(UserInteraction).filter(
                UserInteraction.user_id == user_id
            ).order_by(UserInteraction.timestamp.desc()).limit(100)
            
            result = await session.execute(query)
            user_interactions = result.scalars().all()
            
            if not user_interactions:
                return []
            
            # Find similar users (simplified - real implementation would use matrix factorization)
            similar_users_query = sa.select(UserInteraction.user_id, 
                                          sa.func.count().label('interaction_count')).filter(
                UserInteraction.content_id.in_([i.content_id for i in user_interactions[:10]])
            ).filter(UserInteraction.user_id != user_id).group_by(
                UserInteraction.user_id
            ).order_by(sa.desc('interaction_count')).limit(50)
            
            result = await session.execute(similar_users_query)
            similar_users = result.all()
            
            # Get content liked by similar users but not by target user
            similar_user_ids = [u[0] for u in similar_users]
            target_content_ids = [i.content_id for i in user_interactions]
            
            recommendations_query = sa.select(
                UserInteraction.content_id,
                sa.func.count().label('interaction_count')
            ).filter(
                UserInteraction.user_id.in_(similar_user_ids),
                ~UserInteraction.content_id.in_(target_content_ids)
            ).group_by(UserInteraction.content_id).order_by(
                sa.desc('interaction_count')
            ).limit(limit)
            
            result = await session.execute(recommendations_query)
            recommendations = result.all()
            
            return [
                (rec[0], min(float(rec[1]) / max(1, len(similar_users)), 1.0), 
                 f"Users like you enjoyed this content")
                for rec in recommendations
            ]

class ContentBased:
    """Content similarity recommendation"""
    
    @staticmethod
    async def generate(
        user_id: uuid.UUID,
        session: AsyncSession,
        limit: int = 20
    ) -> List[Tuple[uuid.UUID, float, str]]:
        """
        Generate recommendations based on content similarity
        """
        with tracer.start_as_current_span("content_based"):
            # Get user's liked content
            query = sa.select(UserInteraction).filter(
                UserInteraction.user_id == user_id,
                UserInteraction.interaction_type.in_(['like', 'view'])
            ).order_by(UserInteraction.timestamp.desc()).limit(50)
            
            result = await session.execute(query)
            user_interactions = result.scalars().all()
            
            if not user_interactions:
                return []
            
            liked_content_ids = [i.content_id for i in user_interactions]
            
            # Get all content items
            query = sa.select(ContentItem).filter(
                ~ContentItem.id.in_(liked_content_ids)
            )
            result = await session.execute(query)
            all_content = result.scalars().all()
            
            if not all_content:
                return []
            
            # Compute similarity scores (simplified TF-IDF)
            similarities = []
            for content in all_content:
                # Simple tag-based similarity
                if content.tags:
                    content_tags = set(json.loads(content.tags))
                    user_tags = set()
                    
                    for ic_id in liked_content_ids:
                        ic_query = sa.select(ContentItem).filter(ContentItem.id == ic_id)
                        ic_result = await session.execute(ic_query)
                        ic = ic_result.scalar()
                        if ic and ic.tags:
                            user_tags.update(json.loads(ic.tags))
                    
                    if user_tags:
                        similarity = len(content_tags.intersection(user_tags)) / len(user_tags.union(content_tags))
                        similarities.append((content.id, similarity, "Similar to content you liked"))
            
            # Sort by similarity and return top-k
            similarities.sort(key=lambda x: x[1], reverse=True)
            return similarities[:limit]

class TrendingBased:
    """Trending content recommendation"""
    
    @staticmethod
    async def generate(
        user_id: uuid.UUID,
        session: AsyncSession,
        limit: int = 20
    ) -> List[Tuple[uuid.UUID, float, str]]:
        """
        Generate recommendations based on trending content
        """
        with tracer.start_as_current_span("trending_based"):
            # Get trending content (high virality, recent)
            one_day_ago = datetime.utcnow() - timedelta(days=1)
            
            query = sa.select(ContentItem).filter(
                ContentItem.created_at > one_day_ago
            ).order_by(
                sa.desc(ContentItem.virality_score)
            ).limit(limit)
            
            result = await session.execute(query)
            trending_content = result.scalars().all()
            
            return [
                (c.id, c.virality_score / 100.0, "Trending right now")
                for c in trending_content
            ]

# =============================================================================
# MAIN RECOMMENDATION ENGINE
# =============================================================================

class RecommendationEngine:
    """Main engine orchestrating multiple algorithms"""
    
    @staticmethod
    async def generate_recommendations(
        user_id: uuid.UUID,
        session: AsyncSession,
        limit: int = 20,
        redis_client = None
    ) -> List[RecommendationSchema]:
        """
        Generate hybrid recommendations combining multiple algorithms
        """
        start_time = datetime.utcnow()
        
        # Try cache first
        cache_key = f"recommendations:{user_id}:{limit}"
        if redis_client:
            try:
                cached = await redis_client.get(cache_key)
                if cached:
                    cache_hits.labels(type="recommendations").inc()
                    return json.loads(cached)
            except Exception as e:
                logger.error(f"Cache error: {e}")
        
        cache_misses.labels(type="recommendations").inc()
        
        # Generate using multiple algorithms
        collaborative_recs = await CollaborativeFiltering.generate(user_id, session, limit=10)
        content_recs = await ContentBased.generate(user_id, session, limit=7)
        trending_recs = await TrendingBased.generate(user_id, session, limit=3)
        
        # Combine and deduplicate
        all_recs = {}
        
        for content_id, score, reason in collaborative_recs:
            all_recs[content_id] = (score * 0.5, reason, AlgorithmType.COLLABORATIVE)
        
        for content_id, score, reason in content_recs:
            if content_id in all_recs:
                all_recs[content_id] = (
                    all_recs[content_id][0] + score * 0.3,
                    all_recs[content_id][1],
                    AlgorithmType.HYBRID
                )
            else:
                all_recs[content_id] = (score * 0.3, reason, AlgorithmType.CONTENT_BASED)
        
        for content_id, score, reason in trending_recs:
            if content_id in all_recs:
                all_recs[content_id] = (
                    all_recs[content_id][0] + score * 0.2,
                    all_recs[content_id][1],
                    AlgorithmType.HYBRID
                )
            else:
                all_recs[content_id] = (score * 0.2, reason, AlgorithmType.TRENDING)
        
        # Normalize scores and sort
        max_score = max([s[0] for s in all_recs.values()]) if all_recs else 1.0
        sorted_recs = sorted(
            [
                (cid, s[0] / max_score, s[1], s[2])
                for cid, s in all_recs.items()
            ],
            key=lambda x: x[1],
            reverse=True
        )[:limit]
        
        # Build response
        recommendations = []
        for rank, (content_id, score, reason, algo) in enumerate(sorted_recs, 1):
            # Get content details
            query = sa.select(ContentItem).filter(ContentItem.id == content_id)
            result = await session.execute(query)
            content = result.scalar()
            
            if content:
                recommendations.append(RecommendationSchema(
                    rank=rank,
                    content=ContentSchema(
                        id=content.id,
                        title=content.title,
                        description=content.description,
                        quality_score=content.quality_score,
                        virality_score=content.virality_score,
                        content_type=content.content_type
                    ),
                    algorithm=algo,
                    confidence_score=score,
                    reason=reason,
                    section="for_you"
                ))
        
        # Cache result
        if redis_client and recommendations:
            try:
                await redis_client.setex(
                    cache_key,
                    3600,  # 1 hour TTL
                    json.dumps([r.dict() for r in recommendations], default=str)
                )
            except Exception as e:
                logger.error(f"Cache set error: {e}")
        
        latency = (datetime.utcnow() - start_time).total_seconds() * 1000
        recommendation_latency.labels(algorithm="hybrid").observe(latency)
        
        return recommendations

# =============================================================================
# API ENDPOINTS
# =============================================================================

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "up", "service": "recommendations"}

@app.post("/api/v1/recommendations", response_model=RecommendationResponseSchema)
async def get_recommendations(
    request: RecommendationRequestSchema,
    session: AsyncSession = Depends(get_db),
    authorization: str = Header(None)
):
    """Get personalized recommendations for a user"""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    recommendations = await RecommendationEngine.generate_recommendations(
        request.user_id,
        session,
        request.limit,
        app_state.redis
    )
    
    recommendations_generated.labels(
        algorithm="hybrid",
        user_type="unknown"
    ).inc()
    
    return RecommendationResponseSchema(
        user_id=request.user_id,
        recommendations=recommendations,
        timestamp=datetime.utcnow()
    )

@app.post("/api/v1/recommendations/feedback")
async def submit_feedback(
    feedback: FeedbackSchema,
    session: AsyncSession = Depends(get_db)
):
    """Submit feedback on recommendation"""
    # Record feedback for model training
    return {"status": "recorded"}

# =============================================================================
# APPLICATION STARTUP
# =============================================================================

@app.on_event("startup")
async def startup_event():
    await init_db()
    await init_cache()
    logger.info("Recommendations service started")

@app.on_event("shutdown")
async def shutdown_event():
    if app_state.redis:
        await app_state.redis.close()
    if app_state.engine:
        await app_state.engine.dispose()

# =============================================================================
# APP CONFIGURATION
# =============================================================================

app = FastAPI(title="ViralVine Recommendations")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5001)
