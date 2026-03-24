# Phase 15.1: Analytics Dashboard Architecture

## Overview
Real-time analytics dashboard for content creators, admins, and platform operators. Provides insights into user engagement, content performance, monetization, and platform health.

## Dashboard Types

### 1. Creator Dashboard (Web)
Personal analytics for content creators available at `/dashboard/creator`.

```typescript
// frontend/components/CreatorDashboard.tsx
import React, { useState, useEffect } from 'react';
import { useQuery, useSubscription } from '@apollo/client';
import { AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { 
  GET_CREATOR_STATS, 
  SUBSCRIBE_CREATOR_STATS,
  GET_CONTENT_PERFORMANCE,
  GET_REVENUE_BREAKDOWN
} from '../graphql/analytics';

interface CreatorDashboardProps {
  creatorId: string;
  dateRange: [Date, Date];
}

interface CreatorStats {
  totalViews: number;
  totalEngagement: number;
  followerGrowth: number;
  avgEngagementRate: number;
  revenue: {
    lastDay: number;
    lastMonth: number;
    lastYear: number;
  };
}

interface ContentPerformance {
  postId: string;
  title: string;
  views: number;
  engagement: number;
  revenue: number;
  shareOfVoice: number;
}

export const CreatorDashboard: React.FC<CreatorDashboardProps> = ({ 
  creatorId, 
  dateRange 
}) => {
  const [selectedTimeframe, setSelectedTimeframe] = useState<'day' | 'week' | 'month' | 'year'>('week');
  const [statsData, setStatsData] = useState<CreatorStats | null>(null);

  // Real-time stats subscription
  const { data: statsSubscription } = useSubscription(
    SUBSCRIBE_CREATOR_STATS,
    { 
      variables: { 
        creatorId,
        dateRange
      }
    }
  );

  const { data: performanceData, loading: perfLoading } = useQuery(
    GET_CONTENT_PERFORMANCE,
    {
      variables: { 
        creatorId,
        dateRange,
        limit: 20
      }
    }
  );

  const { data: revenueData } = useQuery(
    GET_REVENUE_BREAKDOWN,
    {
      variables: { 
        creatorId,
        dateRange
      }
    }
  );

  useEffect(() => {
    if (statsSubscription?.creatorStatsUpdated) {
      setStatsData(statsSubscription.creatorStatsUpdated);
    }
  }, [statsSubscription]);

  const contentPerformance: ContentPerformance[] = performanceData?.contentPerformance || [];

  return (
    <div className="creator-dashboard p-6 bg-gradient-to-br from-slate-900 to-slate-800 text-white min-h-screen">
      {/* Header */}
      <div className="flex justify-between items-center mb-8">
        <h1 className="text-4xl font-bold">Creator Analytics</h1>
        <div className="flex gap-2">
          {(['day', 'week', 'month', 'year'] as const).map(period => (
            <button
              key={period}
              onClick={() => setSelectedTimeframe(period)}
              className={`px-4 py-2 rounded-lg transition-all ${
                selectedTimeframe === period
                  ? 'bg-purple-600 text-white'
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {period.charAt(0).toUpperCase() + period.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <KPICard
          title="Total Views"
          value={statsData?.totalViews || 0}
          trend="↑ 12.5%"
          icon="👁️"
        />
        <KPICard
          title="Engagement Rate"
          value={`${(statsData?.avgEngagementRate || 0).toFixed(2)}%`}
          trend="↑ 3.2%"
          icon="💬"
        />
        <KPICard
          title="Follower Growth"
          value={statsData?.followerGrowth || 0}
          trend="↑ 8.1%"
          icon="👥"
        />
        <KPICard
          title="Revenue"
          value={`$${statsData?.revenue.lastMonth || 0}`}
          trend="↑ 15.3%"
          icon="💰"
        />
      </div>

      {/* Views Trend Chart */}
      <div className="bg-slate-800 rounded-lg p-6 mb-8 border border-slate-700">
        <h2 className="text-xl font-semibold mb-4">Views & Engagement Trend</h2>
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={buildChartData(performanceData?.trendData || [])}>
            <defs>
              <linearGradient id="colorViews" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.8}/>
                <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.1}/>
              </linearGradient>
              <linearGradient id="colorEngagement" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#ec4899" stopOpacity={0.8}/>
                <stop offset="95%" stopColor="#ec4899" stopOpacity={0.1}/>
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
            <XAxis dataKey="date" stroke="#94a3b8" />
            <YAxis stroke="#94a3b8" />
            <Tooltip 
              contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #475569' }}
              labelStyle={{ color: '#e2e8f0' }}
            />
            <Legend />
            <Area 
              type="monotone" 
              dataKey="views" 
              stroke="#8b5cf6" 
              fillOpacity={1} 
              fill="url(#colorViews)" 
            />
            <Area 
              type="monotone" 
              dataKey="engagement" 
              stroke="#ec4899" 
              fillOpacity={1} 
              fill="url(#colorEngagement)" 
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Content Performance Table */}
      <div className="bg-slate-800 rounded-lg p-6 border border-slate-700">
        <h2 className="text-xl font-semibold mb-4">Top Performing Content</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-700">
              <tr>
                <th className="text-left py-3 px-4">Title</th>
                <th className="text-right py-3 px-4">Views</th>
                <th className="text-right py-3 px-4">Engagement</th>
                <th className="text-right py-3 px-4">Revenue</th>
                <th className="text-right py-3 px-4">Share</th>
              </tr>
            </thead>
            <tbody>
              {contentPerformance.map((content, idx) => (
                <tr key={content.postId} className="border-b border-slate-700 hover:bg-slate-700/50 transition-colors">
                  <td className="py-3 px-4 font-medium">{content.title}</td>
                  <td className="text-right py-3 px-4">{content.views.toLocaleString()}</td>
                  <td className="text-right py-3 px-4 text-pink-400">{content.engagement.toLocaleString()}</td>
                  <td className="text-right py-3 px-4 text-green-400">${content.revenue.toFixed(2)}</td>
                  <td className="text-right py-3 px-4">{(content.shareOfVoice * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Revenue Breakdown */}
      {revenueData && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8">
          <RevenueBreakdownChart data={revenueData.revenueBySource} />
          <SubscriberMetricsChart data={revenueData.subscriberMetrics} />
        </div>
      )}
    </div>
  );
};

interface KPICardProps {
  title: string;
  value: string | number;
  trend: string;
  icon: string;
}

const KPICard: React.FC<KPICardProps> = ({ title, value, trend, icon }) => (
  <div className="bg-slate-800 rounded-lg p-6 border border-slate-700 hover:border-purple-500 transition-colors group cursor-pointer">
    <div className="flex justify-between items-start mb-2">
      <span className="text-4xl">{icon}</span>
      <span className="text-green-400 text-sm font-semibold">{trend}</span>
    </div>
    <p className="text-slate-400 text-sm mb-1">{title}</p>
    <p className="text-2xl font-bold">{value}</p>
  </div>
);

const RevenueBreakdownChart: React.FC<{ data: any[] }> = ({ data }) => (
  <div className="bg-slate-800 rounded-lg p-6 border border-slate-700">
    <h3 className="text-lg font-semibold mb-4">Revenue by Source</h3>
    <ResponsiveContainer width="100%" height={250}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
        <XAxis dataKey="source" stroke="#94a3b8" />
        <YAxis stroke="#94a3b8" />
        <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #475569' }} />
        <Bar dataKey="amount" fill="#8b5cf6" radius={[8, 8, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  </div>
);

const SubscriberMetricsChart: React.FC<{ data: any[] }> = ({ data }) => (
  <div className="bg-slate-800 rounded-lg p-6 border border-slate-700">
    <h3 className="text-lg font-semibold mb-4">Subscriber Growth</h3>
    <ResponsiveContainer width="100%" height={250}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
        <XAxis dataKey="date" stroke="#94a3b8" />
        <YAxis stroke="#94a3b8" />
        <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #475569' }} />
        <Legend />
        <Line type="monotone" dataKey="newSubscribers" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} />
        <Line type="monotone" dataKey="churnedSubscribers" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
      </LineChart>
    </ResponsiveContainer>
  </div>
);

function buildChartData(trendData: any[]): any[] {
  return trendData.map(item => ({
    date: new Date(item.timestamp).toLocaleDateString(),
    views: item.viewCount,
    engagement: item.engagementCount
  }));
}

// GraphQL Subscriptions for real-time updates
export const SUBSCRIBE_CREATOR_STATS = gql`
  subscription SubscribeCreatorStats($creatorId: ID!, $dateRange: DateRangeInput!) {
    creatorStatsUpdated(creatorId: $creatorId, dateRange: $dateRange) {
      totalViews
      totalEngagement
      followerGrowth
      avgEngagementRate
      revenue {
        lastDay
        lastMonth
        lastYear
      }
      lastUpdated
    }
  }
`;
```

### 2. Admin Dashboard
System-wide analytics for platform administrators available at `/dashboard/admin`.

```typescript
// frontend/components/AdminDashboard.tsx
export const AdminDashboard: React.FC = () => {
  const { data: platformStats } = useSubscription(SUBSCRIBE_PLATFORM_STATS);
  const { data: userGrowth } = useQuery(GET_USER_GROWTH);
  const { data: contentMetrics } = useQuery(GET_CONTENT_METRICS);
  const { data: healthMetrics } = useQuery(GET_HEALTH_METRICS);

  return (
    <div className="admin-dashboard p-6 bg-gradient-to-br from-slate-900 to-slate-800 text-white min-h-screen">
      {/* System Health Overview */}
      <SystemHealthPanel metrics={healthMetrics} />
      
      {/* User Analytics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 my-8">
        <UserGrowthChart data={userGrowth} />
        <ActiveUsersChart data={platformStats?.activeUsers} />
        <RetentionChart data={platformStats?.retention} />
      </div>

      {/* Content Analytics */}
      <ContentAnalyticsSection data={contentMetrics} />
      
      {/* Monetization Summary */}
      <MonetizationSummary data={platformStats?.revenue} />
    </div>
  );
};

const SystemHealthPanel: React.FC<{ metrics: any }> = ({ metrics }) => (
  <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
    <HealthCard title="API Uptime" value={`${(metrics?.apiUptime || 99.9).toFixed(2)}%`} status="healthy" />
    <HealthCard title="Avg Response Time" value={`${metrics?.avgResponseTime || 120}ms`} status="healthy" />
    <HealthCard title="Database Latency" value={`${metrics?.dbLatency || 15}ms`} status="healthy" />
    <HealthCard title="Queue Depth" value={metrics?.queueDepth || 0} status={metrics?.queueDepth > 1000 ? 'degraded' : 'healthy'} />
  </div>
);

const HealthCard: React.FC<{ title: string; value: string | number; status: 'healthy' | 'degraded' | 'critical' }> = ({ title, value, status }) => {
  const statusColors = {
    healthy: 'from-green-900 to-green-800',
    degraded: 'from-yellow-900 to-yellow-800',
    critical: 'from-red-900 to-red-800'
  };

  return (
    <div className={`bg-gradient-to-br ${statusColors[status]} rounded-lg p-6 border border-slate-700`}>
      <p className="text-slate-300 text-sm">{title}</p>
      <p className="text-2xl font-bold mt-2">{value}</p>
      <div className={`h-1 bg-gradient-to-r ${status === 'healthy' ? 'from-green-400 to-green-500' : status === 'degraded' ? 'from-yellow-400 to-yellow-500' : 'from-red-400 to-red-500'} rounded-full mt-3`}></div>
    </div>
  );
};
```

### 3. Analytics API Endpoints

```typescript
// backend/routes/analytics.ts
import express from 'express';
import { analyticsService } from '../services/AnalyticsService';
import { authenticateToken, requireRole } from '../middleware/auth';

const router = express.Router();

// Creator endpoints
router.get('/creator/stats/:creatorId', authenticateToken, async (req, res) => {
  try {
    const stats = await analyticsService.getCreatorStats(
      req.params.creatorId,
      {
        startDate: new Date(req.query.startDate as string),
        endDate: new Date(req.query.endDate as string)
      }
    );
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch creator stats' });
  }
});

router.get('/creator/content/:creatorId', authenticateToken, async (req, res) => {
  try {
    const performance = await analyticsService.getContentPerformance(
      req.params.creatorId,
      parseInt(req.query.limit as string) || 20
    );
    res.json(performance);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch content performance' });
  }
});

// Admin endpoints
router.get('/platform/stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const stats = await analyticsService.getPlatformStats(
      {
        startDate: new Date(req.query.startDate as string),
        endDate: new Date(req.query.endDate as string)
      }
    );
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch platform stats' });
  }
});

router.get('/platform/health', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const health = await analyticsService.getSystemHealth();
    res.json(health);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch system health' });
  }
});

// Export data
router.get('/export/:creatorId', authenticateToken, async (req, res) => {
  try {
    const csv = await analyticsService.exportCreatorAnalytics(req.params.creatorId);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="analytics.csv"');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: 'Failed to export analytics' });
  }
});

export default router;
```

## Data Pipeline Architecture

```typescript
// backend/services/AnalyticsService.ts
import { EventEmitter } from 'events';
import { Connection } from 'typeorm';
import { redis } from '../config/redis';

export class AnalyticsService extends EventEmitter {
  private db: Connection;
  private cache: typeof redis;
  private eventQueue: any[] = [];
  private flushInterval: NodeJS.Timeout;

  constructor(db: Connection) {
    super();
    this.db = db;
    this.cache = redis;
    this.startFlushInterval();
  }

  /**
   * Record analytics event
   */
  async recordEvent(event: AnalyticsEvent): Promise<void> {
    // Add to queue for batch processing
    this.eventQueue.push({
      ...event,
      timestamp: Date.now()
    });

    // Emit real-time update for subscriptions
    this.emit('event', event);
  }

  /**
   * Flush queued events to database
   */
  private async flushEvents(): Promise<void> {
    if (this.eventQueue.length === 0) return;

    const events = this.eventQueue.splice(0, 10000); // Batch 10k records

    try {
      await this.db.query(
        `INSERT INTO analytics_events 
         (user_id, event_type, entity_id, entity_type, metadata, timestamp, session_id)
         VALUES ${events.map((_, i) => `($${i * 7 + 1}, $${i * 7 + 2}, $${i * 7 + 3}, $${i * 7 + 4}, $${i * 7 + 5}, $${i * 7 + 6}, $${i * 7 + 7})`).join(',')}`,
        events.flatMap(e => [
          e.userId,
          e.eventType,
          e.entityId,
          e.entityType,
          JSON.stringify(e.metadata),
          e.timestamp,
          e.sessionId
        ])
      );

      // Update aggregations
      await this.updateAggregations(events);
    } catch (error) {
      console.error('Failed to flush events:', error);
      // Re-add events to queue for retry
      this.eventQueue.unshift(...events);
    }
  }

  /**
   * Update aggregated metrics
   */
  private async updateAggregations(events: AnalyticsEvent[]): Promise<void> {
    const aggregations = new Map<string, any>();

    for (const event of events) {
      const key = this.getAggregationKey(event);
      if (!aggregations.has(key)) {
        aggregations.set(key, {
          eventCount: 0,
          uniqueUsers: new Set(),
          metadata: {}
        });
      }

      const agg = aggregations.get(key)!;
      agg.eventCount++;
      agg.uniqueUsers.add(event.userId);
    }

    // Batch upsert aggregations
    for (const [key, agg] of aggregations) {
      const [creatorId, date, eventType] = key.split(':');
      
      await this.db.query(
        `INSERT INTO analytics_aggregations (creator_id, date, event_type, event_count, unique_users, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (creator_id, date, event_type) 
         DO UPDATE SET 
           event_count = event_count + $4,
           unique_users = unique_users + $5,
           updated_at = NOW()`,
        [creatorId, date, eventType, agg.eventCount, agg.uniqueUsers.size]
      );
    }

    // Update cache
    for (const [key] of aggregations) {
      await this.cache.del(`analytics:${key}`);
    }
  }

  /**
   * Get creator statistics
   */
  async getCreatorStats(creatorId: string, dateRange: DateRange): Promise<CreatorStats> {
    const cacheKey = `creator:stats:${creatorId}:${dateRange.startDate}:${dateRange.endDate}`;
    const cached = await this.cache.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const stats = await this.db.query(
      `SELECT 
        COUNT(DISTINCT CASE WHEN event_type = 'view' THEN event_id END) as total_views,
        COUNT(DISTINCT CASE WHEN event_type IN ('like', 'comment', 'share') THEN event_id END) as total_engagement,
        COUNT(DISTINCT user_id) as unique_users,
        COUNT(DISTINCT CASE WHEN event_type = 'follow' THEN user_id END) as follower_growth
       FROM analytics_events
       WHERE creator_id = $1 AND timestamp BETWEEN $2 AND $3`,
      [creatorId, dateRange.startDate.getTime(), dateRange.endDate.getTime()]
    );

    const result: CreatorStats = {
      totalViews: parseInt(stats[0].total_views || 0),
      totalEngagement: parseInt(stats[0].total_engagement || 0),
      uniqueUsers: parseInt(stats[0].unique_users || 0),
      followerGrowth: parseInt(stats[0].follower_growth || 0),
      avgEngagementRate: stats[0].total_engagement / (stats[0].total_views || 1)
    };

    // Cache for 5 minutes
    await this.cache.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  /**
   * Get content performance metrics
   */
  async getContentPerformance(creatorId: string, limit: number = 20): Promise<ContentPerformance[]> {
    return this.db.query(
      `SELECT 
        p.id, p.title,
        COUNT(DISTINCT ae.event_id) FILTER (WHERE ae.event_type = 'view') as views,
        COUNT(DISTINCT ae.event_id) FILTER (WHERE ae.event_type IN ('like', 'comment', 'share')) as engagement,
        COALESCE(SUM(CASE WHEN ae.event_type = 'purchase' THEN ae.metadata->>'amount'::numeric END), 0) as revenue
      FROM posts p
      LEFT JOIN analytics_events ae ON ae.entity_id = p.id AND ae.entity_type = 'post'
      WHERE p.creator_id = $1
      GROUP BY p.id, p.title
      ORDER BY views DESC
      LIMIT $2`,
      [creatorId, limit]
    );
  }

  private getAggregationKey(event: AnalyticsEvent): string {
    const date = new Date(event.timestamp).toISOString().split('T')[0];
    return `${event.userId}:${date}:${event.eventType}`;
  }

  private startFlushInterval(): void {
    this.flushInterval = setInterval(() => this.flushEvents(), 5000); // Flush every 5 seconds
  }

  destroy(): void {
    clearInterval(this.flushInterval);
  }
}

interface AnalyticsEvent {
  userId: string;
  eventType: string;
  entityId: string;
  entityType: string;
  metadata?: Record<string, any>;
  sessionId: string;
}

interface DateRange {
  startDate: Date;
  endDate: Date;
}

interface CreatorStats {
  totalViews: number;
  totalEngagement: number;
  uniqueUsers: number;
  followerGrowth: number;
  avgEngagementRate: number;
}

interface ContentPerformance {
  id: string;
  title: string;
  views: number;
  engagement: number;
  revenue: number;
}
```

## Event Tracking

```typescript
// frontend/utils/analytics.ts
import { useCallback } from 'react';
import { AuthContext } from '../context/AuthContext';

export class AnalyticsTracker {
  private sessionId: string;
  private eventBuffer: any[] = [];
  private flushTimer: NodeJS.Timeout;
  private endpoint: string;

  constructor(endpoint: string = '/api/analytics/events') {
    this.sessionId = this.generateSessionId();
    this.endpoint = endpoint;
    this.startAutoFlush();
  }

  /**
   * Track user event
   */
  trackEvent(
    eventType: string,
    entityId: string,
    entityType: string,
    metadata?: Record<string, any>
  ): void {
    this.eventBuffer.push({
      eventType,
      entityId,
      entityType,
      metadata,
      timestamp: Date.now(),
      sessionId: this.sessionId
    });

    if (this.eventBuffer.length >= 100) {
      this.flush();
    }
  }

  /**
   * Track view event
   */
  trackView(postId: string, duration: number): void {
    this.trackEvent('view', postId, 'post', { duration });
  }

  /**
   * Track engagement event
   */
  trackEngagement(postId: string, type: 'like' | 'comment' | 'share'): void {
    this.trackEvent(type, postId, 'post');
  }

  /**
   * Track page view
   */
  trackPageView(pageName: string): void {
    this.trackEvent('page_view', pageName, 'page');
  }

  /**
   * Flush buffered events
   */
  async flush(): Promise<void> {
    if (this.eventBuffer.length === 0) return;

    const events = this.eventBuffer.splice(0);
    try {
      await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events })
      });
    } catch (error) {
      console.error('Failed to flush analytics:', error);
      this.eventBuffer.unshift(...events);
    }
  }

  private startAutoFlush(): void {
    this.flushTimer = setInterval(() => this.flush(), 30000); // Every 30 seconds
  }

  private generateSessionId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  destroy(): void {
    clearInterval(this.flushTimer);
    this.flush();
  }
}

// React hook
export const useAnalytics = () => {
  const { user } = useContext(AuthContext);
  const trackerRef = useRef<AnalyticsTracker | null>(null);

  useEffect(() => {
    trackerRef.current = new AnalyticsTracker();
    return () => trackerRef.current?.destroy();
  }, []);

  return {
    trackEvent: useCallback((eventType: string, entityId: string, entityType: string, metadata?: any) => {
      trackerRef.current?.trackEvent(eventType, entityId, entityType, metadata);
    }, []),
    trackView: useCallback((postId: string, duration: number) => {
      trackerRef.current?.trackView(postId, duration);
    }, []),
    trackEngagement: useCallback((postId: string, type: 'like' | 'comment' | 'share') => {
      trackerRef.current?.trackEngagement(postId, type);
    }, [])
  };
};
```

## Database Schema

```sql
-- Analytics Events
CREATE TABLE analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_id UUID REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  entity_id UUID,
  entity_type VARCHAR(50),
  metadata JSONB,
  timestamp BIGINT NOT NULL,
  session_id VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_timestamp (user_id, timestamp),
  INDEX idx_creator_timestamp (creator_id, timestamp),
  INDEX idx_event_type (event_type),
  INDEX idx_entity (entity_id, entity_type)
);

-- Aggregated Metrics
CREATE TABLE analytics_aggregations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  event_count INT DEFAULT 0,
  unique_users INT DEFAULT 0,
  revenue DECIMAL(10, 2) DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (creator_id, date, event_type),
  INDEX idx_creator_date (creator_id, date)
);

-- Real-time Metrics (updated every minute)
CREATE TABLE realtime_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  metric_type VARCHAR(50) NOT NULL,
  value DECIMAL(15, 2),
  tags JSONB,
  measured_at TIMESTAMP NOT NULL,
  INDEX idx_metric_time (metric_type, measured_at)
);

-- Anomaly Detection Log
CREATE TABLE anomalies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID REFERENCES users(id) ON DELETE CASCADE,
  anomaly_type VARCHAR(100),
  severity VARCHAR(20),
  value DECIMAL(15, 2),
  expected_value DECIMAL(15, 2),
  detected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP,
  INDEX idx_creator_detected (creator_id, detected_at)
);
```

## Real-time Metrics via WebSocket

```typescript
// backend/websocket/AnalyticsGateway.ts
import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  namespace: 'analytics',
  cors: { origin: process.env.FRONTEND_URL }
})
export class AnalyticsGateway {
  @WebSocketServer() server: Server;

  private subscriptions = new Map<string, Set<string>>();

  @SubscribeMessage('subscribe_creator_stats')
  handleSubscribeCreatorStats(
    @MessageBody() data: { creatorId: string },
    client: Socket
  ): void {
    const key = `creator:${data.creatorId}`;
    if (!this.subscriptions.has(key)) {
      this.subscriptions.set(key, new Set());
    }
    this.subscriptions.get(key)!.add(client.id);
    client.join(key);
  }

  @SubscribeMessage('unsubscribe_creator_stats')
  handleUnsubscribeCreatorStats(
    @MessageBody() data: { creatorId: string },
    client: Socket
  ): void {
    const key = `creator:${data.creatorId}`;
    this.subscriptions.get(key)?.delete(client.id);
    client.leave(key);
  }

  /**
   * Broadcast real-time stats update
   */
  broadcastStatsUpdate(creatorId: string, stats: any): void {
    const key = `creator:${creatorId}`;
    this.server.to(key).emit('stats_update', stats);
  }

  /**
   * Broadcast anomaly detection
   */
  broadcastAnomaly(creatorId: string, anomaly: Anomaly): void {
    const key = `creator:${creatorId}`;
    this.server.to(key).emit('anomaly_detected', anomaly);
  }
}
```

## Summary
- Real-time dashboards for creators and admins
- Event tracking and aggregation pipeline
- Performance analytics with trend visualization
- Revenue and monetization metrics
- System health monitoring
- WebSocket support for live updates
- CSV export functionality
