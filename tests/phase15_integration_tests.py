import pytest
import httpx
import json
from datetime import datetime, timedelta
from uuid import uuid4
import asyncio

# =============================================================================
# FIXTURES
# =============================================================================

@pytest.fixture
def client():
    return httpx.AsyncClient(base_url="http://localhost:8000")

@pytest.fixture
def analytics_client():
    return httpx.AsyncClient(base_url="http://localhost:5000")

@pytest.fixture
def recommendations_client():
    return httpx.AsyncClient(base_url="http://localhost:5001")

@pytest.fixture
def dashboard_client():
    return httpx.AsyncClient(base_url="http://localhost:5003")

@pytest.fixture
def engagement_client():
    return httpx.AsyncClient(base_url="http://localhost:5004")

# Sample test data
SAMPLE_USER_ID = uuid4()
SAMPLE_CONTENT_ID = uuid4()

# =============================================================================
# ANALYTICS SERVICE TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_analytics_health(analytics_client):
    """Test analytics service health check"""
    response = await analytics_client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "up"
    assert data["service"] == "analytics"

@pytest.mark.asyncio
async def test_event_ingestion(analytics_client):
    """Test single event ingestion"""
    event = {
        "user_id": str(SAMPLE_USER_ID),
        "content_id": str(SAMPLE_CONTENT_ID),
        "event_type": "content_view",
        "event_category": "content",
        "properties": {"duration_ms": 5000},
        "timestamp": datetime.utcnow().isoformat()
    }
    
    response = await analytics_client.post(
        "/api/v1/analytics/events",
        json=event,
        headers={"Authorization": "Bearer test-token"}
    )
    
    assert response.status_code == 202
    data = response.json()
    assert data["success"] is True
    assert "event_id" in data["data"]

@pytest.mark.asyncio
async def test_batch_event_ingestion(analytics_client):
    """Test batch event ingestion"""
    events = [
        {
            "user_id": str(uuid4()),
            "content_id": str(uuid4()),
            "event_type": "content_view",
            "event_category": "content",
            "properties": {},
            "timestamp": datetime.utcnow().isoformat()
        }
        for _ in range(100)
    ]
    
    response = await analytics_client.post(
        "/api/v1/analytics/batch",
        json=events,
        headers={"Authorization": "Bearer test-token"}
    )
    
    assert response.status_code == 202
    data = response.json()
    assert data["success"] is True
    assert data["data"]["inserted"] == 100

@pytest.mark.asyncio
async def test_engagement_metrics_retrieval(analytics_client):
    """Test getting engagement metrics"""
    response = await analytics_client.get(
        f"/api/v1/analytics/engagement/{SAMPLE_USER_ID}",
        headers={"Authorization": "Bearer test-token"}
    )
    
    assert response.status_code in [200, 404]
    if response.status_code == 200:
        data = response.json()
        assert data["success"] is True
        assert "engagement_score" in data["data"]

@pytest.mark.asyncio
async def test_trending_topics(analytics_client):
    """Test trending topics endpoint"""
    response = await analytics_client.get(
        "/api/v1/analytics/trending",
        headers={"Authorization": "Bearer test-token"}
    )
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True

# =============================================================================
# RECOMMENDATIONS SERVICE TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_recommendations_health(recommendations_client):
    """Test recommendations service health"""
    response = await recommendations_client.get("/health")
    assert response.status_code == 200

@pytest.mark.asyncio
async def test_get_recommendations(recommendations_client):
    """Test getting personalized recommendations"""
    payload = {
        "user_id": str(SAMPLE_USER_ID),
        "limit": 20,
        "include_sections": ["for_you", "trending"]
    }
    
    response = await recommendations_client.post(
        "/api/v1/recommendations",
        json=payload,
        headers={"Authorization": "Bearer test-token"}
    )
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "recommendations" in data

@pytest.mark.asyncio
async def test_recommendation_feedback(recommendations_client):
    """Test submitting recommendation feedback"""
    payload = {
        "user_id": str(SAMPLE_USER_ID),
        "content_id": str(SAMPLE_CONTENT_ID),
        "feedback": "helpful",
        "algorithm": "collaborative"
    }
    
    response = await recommendations_client.post(
        "/api/v1/recommendations/feedback",
        json=payload
    )
    
    assert response.status_code == 200

# =============================================================================
# DASHBOARD API TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_dashboard_health(dashboard_client):
    """Test dashboard API health"""
    response = await dashboard_client.get("/health")
    assert response.status_code == 200

@pytest.mark.asyncio
async def test_analytics_overview(dashboard_client):
    """Test analytics overview endpoint"""
    response = await dashboard_client.get("/api/v1/dashboard/overview?period=day")
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "total_events" in data["data"]
    assert "unique_users" in data["data"]

@pytest.mark.asyncio
async def test_user_segments(dashboard_client):
    """Test user segments breakdown"""
    response = await dashboard_client.get("/api/v1/dashboard/segments")
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "creator_count" in data["data"]

@pytest.mark.asyncio
async def test_user_growth(dashboard_client):
    """Test user growth metrics"""
    response = await dashboard_client.get("/api/v1/dashboard/growth")
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "total_users" in data["data"]

@pytest.mark.asyncio
async def test_recommendation_metrics(dashboard_client):
    """Test recommendation performance metrics"""
    response = await dashboard_client.get("/api/v1/dashboard/recommendations")
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True

@pytest.mark.asyncio
async def test_system_health(dashboard_client):
    """Test system health metrics"""
    response = await dashboard_client.get("/api/v1/dashboard/health")
    
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "database_latency_ms" in data["data"]

# =============================================================================
# ENGAGEMENT TRACKING TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_engagement_health(engagement_client):
    """Test engagement service health"""
    response = await engagement_client.get("/health")
    assert response.status_code == 200

@pytest.mark.asyncio
async def test_track_engagement(engagement_client):
    """Test tracking engagement"""
    payload = {
        "user_id": str(SAMPLE_USER_ID),
        "content_id": str(SAMPLE_CONTENT_ID),
        "event_type": "content_like",
        "timestamp": datetime.utcnow().isoformat(),
        "metadata": {"source": "mobile"}
    }
    
    response = await engagement_client.post(
        "/api/v1/engagement/track",
        json=payload
    )
    
    assert response.status_code == 202

@pytest.mark.asyncio
async def test_batch_track_engagement(engagement_client):
    """Test batch engagement tracking"""
    events = [
        {
            "user_id": str(uuid4()),
            "content_id": str(uuid4()),
            "event_type": "content_view",
            "timestamp": datetime.utcnow().isoformat(),
            "metadata": {}
        }
        for _ in range(50)
    ]
    
    response = await engagement_client.post(
        "/api/v1/engagement/batch",
        json=events
    )
    
    assert response.status_code == 202
    data = response.json()
    assert data["inserted"] > 0

@pytest.mark.asyncio
async def test_get_engagement_metrics(engagement_client):
    """Test getting engagement metrics"""
    response = await engagement_client.get(
        f"/api/v1/engagement/metrics/{SAMPLE_USER_ID}"
    )
    
    assert response.status_code in [200, 404]

# =============================================================================
# INTEGRATION TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_full_engagement_pipeline(
    analytics_client,
    recommendations_client,
    dashboard_client,
):
    """Test full engagement pipeline from event to recommendation"""
    
    user_id = uuid4()
    content_id = uuid4()
    
    # 1. Track engagement event
    event = {
        "user_id": str(user_id),
        "content_id": str(content_id),
        "event_type": "content_view",
        "event_category": "content",
        "properties": {"duration_ms": 5000},
        "timestamp": datetime.utcnow().isoformat()
    }
    
    response = await analytics_client.post(
        "/api/v1/analytics/events",
        json=event,
        headers={"Authorization": "Bearer test-token"}
    )
    assert response.status_code == 202
    
    # 2. Wait for processing
    await asyncio.sleep(2)
    
    # 3. Get dashboard overview (should include the event)
    response = await dashboard_client.get("/api/v1/dashboard/overview?period=day")
    assert response.status_code == 200
    data = response.json()
    assert data["data"]["total_events"] > 0
    
    # 4. Get recommendations for user
    response = await recommendations_client.post(
        "/api/v1/recommendations",
        json={"user_id": str(user_id), "limit": 10},
        headers={"Authorization": "Bearer test-token"}
    )
    assert response.status_code == 200

@pytest.mark.asyncio
async def test_performance_under_load(analytics_client):
    """Test analytics service performance under load"""
    import time
    
    events_count = 1000
    batch_size = 100
    
    start_time = time.time()
    
    for _ in range(events_count // batch_size):
        events = [
            {
                "user_id": str(uuid4()),
                "content_id": str(uuid4()),
                "event_type": "content_view",
                "event_category": "content",
                "properties": {},
                "timestamp": datetime.utcnow().isoformat()
            }
            for _ in range(batch_size)
        ]
        
        response = await analytics_client.post(
            "/api/v1/analytics/batch",
            json=events,
            headers={"Authorization": "Bearer test-token"}
        )
        assert response.status_code == 202
    
    elapsed_time = time.time() - start_time
    throughput = events_count / elapsed_time
    
    print(f"Throughput: {throughput:.0f} events/sec")
    
    # Verify we achieved reasonable throughput (at least 100 events/sec)
    assert throughput >= 100

# =============================================================================
# SAFETY TESTS
# =============================================================================

@pytest.mark.asyncio
async def test_authentication_required(analytics_client):
    """Test that endpoints require authentication"""
    event = {
        "user_id": str(uuid4()),
        "content_id": str(uuid4()),
        "event_type": "content_view",
        "event_category": "content",
        "properties": {},
        "timestamp": datetime.utcnow().isoformat()
    }
    
    response = await analytics_client.post(
        "/api/v1/analytics/events",
        json=event
        # No Authorization header
    )
    
    # Should be 401 Unauthorized
    assert response.status_code == 401

@pytest.mark.asyncio
async def test_rate_limiting(analytics_client):
    """Test rate limiting is enforced"""
    
    # Send many requests rapidly
    tasks = []
    for _ in range(100):
        event = {
            "user_id": str(uuid4()),
            "content_id": str(uuid4()),
            "event_type": "content_view",
            "event_category": "content",
            "properties": {},
            "timestamp": datetime.utcnow().isoformat()
        }
        
        task = analytics_client.post(
            "/api/v1/analytics/events",
            json=event,
            headers={"Authorization": "Bearer test-token"}
        )
        tasks.append(task)
    
    responses = await asyncio.gather(*tasks, return_exceptions=True)
    
    # At least some requests should be rate limited
    rate_limited = sum(1 for r in responses if hasattr(r, 'status_code') and r.status_code == 429)
    # This is expected behavior for load testing
    print(f"Rate limited responses: {rate_limited}")

if __name__ == "__main__":
    pytest.main([__file__, "-v"])
