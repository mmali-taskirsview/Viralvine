// ViralVine Phase 15: Analytics Dashboard UI Components
// React/TypeScript components for real-time analytics visualization
// Build with: npm run build

'use client';

import React, { useState, useEffect } from 'react';
import {
  LineChart, Line, AreaChart, Area, BarChart, Bar, PieChart, Pie,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';

// =============================================================================
// TYPES
// =============================================================================

interface DashboardStats {
  total_users: number;
  active_users_24h: number;
  total_events_24h: number;
  avg_engagement_score: number;
  top_content: ContentSummary[];
  trending_topics: TrendingSummary[];
  user_segments: Record<string, number>;
  timestamp: string;
}

interface ContentSummary {
  content_id: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  virality_score: number;
  trend_status: string;
}

interface TrendingSummary {
  topic: string;
  mention_count: number;
  growth_rate: number;
  momentum_score: number;
}

interface UserMetricsResponse {
  user_id: string;
  engagement_score: number;
  virality_score: number;
  trust_score: number;
  posts: number;
  comments: number;
  followers: number;
  following: number;
  active_days_30: number;
}

interface EngagementTimeSeries {
  timestamp: string;
  event_count: number;
  unique_users: number;
  avg_latency_ms: number;
  error_rate: number;
}

// =============================================================================
// METRIC CARD COMPONENT
// =============================================================================

export const MetricCard: React.FC<{
  title: string;
  value: string | number;
  description?: string;
  trend?: number;
  icon?: React.ReactNode;
}> = ({ title, value, description, trend, icon }) => {
  const trendColor = trend && trend > 0 ? 'text-green-600' : 'text-red-600';

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        {icon && <div className="text-gray-500">{icon}</div>}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        {description && (
          <p className="text-xs text-gray-500">{description}</p>
        )}
        {trend !== undefined && (
          <p className={`text-xs font-semibold ${trendColor} mt-2`}>
            {trend > 0 ? '+' : ''}{trend}% from yesterday
          </p>
        )}
      </CardContent>
    </Card>
  );
};

// =============================================================================
// PLATFORM OVERVIEW COMPONENT
// =============================================================================

export const PlatformOverview: React.FC<{ stats: DashboardStats }> = ({ stats }) => {
  const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6'];

  return (
    <div className="space-y-6">
      {/* Key Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Users"
          value={stats.total_users.toLocaleString()}
          description="Registered users on platform"
          trend={2.5}
        />
        <MetricCard
          title="Active 24h"
          value={stats.active_users_24h.toLocaleString()}
          description="Last 24 hours"
          trend={-1.2}
        />
        <MetricCard
          title="Events Today"
          value={stats.total_events_24h.toLocaleString()}
          description="Total interactions"
          trend={5.8}
        />
        <MetricCard
          title="Avg Engagement"
          value={stats.avg_engagement_score.toFixed(1)}
          description="Platform average score"
          trend={0.3}
        />
      </div>

      {/* Top Content & Trending */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Content */}
        <Card>
          <CardHeader>
            <CardTitle>Top Content</CardTitle>
            <CardDescription>Most viewed items today</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {stats.top_content.slice(0, 5).map((content, idx) => (
                <div key={content.content_id} className="flex items-center justify-between pb-2 border-b">
                  <div>
                    <p className="font-semibold">#{idx + 1}</p>
                    <p className="text-sm text-gray-600">{content.views.toLocaleString()} views</p>
                  </div>
                  <Badge variant={content.virality_score > 0.1 ? 'default' : 'secondary'}>
                    {content.trend_status}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* User Segments Pie */}
        <Card>
          <CardHeader>
            <CardTitle>User Segments</CardTitle>
            <CardDescription>Breakdown by user type</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={Object.entries(stats.user_segments).map(([name, value]) => ({
                      name,
                      value,
                    }))}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {Object.entries(stats.user_segments).map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Trending Topics */}
      <Card>
        <CardHeader>
          <CardTitle>Trending Topics</CardTitle>
          <CardDescription>Top growing topics</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {stats.trending_topics.slice(0, 3).map((topic) => (
              <Card key={topic.topic} className="bg-gray-50">
                <CardContent className="pt-6">
                  <p className="font-semibold text-lg">{topic.topic}</p>
                  <div className="mt-3 space-y-1 text-sm">
                    <p>📊 {topic.mention_count.toLocaleString()} mentions</p>
                    <p>📈 {topic.growth_rate.toFixed(1)}/hour</p>
                    <p>🔥 {topic.momentum_score.toFixed(0)}/100 momentum</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

// =============================================================================
// TIME SERIES CHART COMPONENT
// =============================================================================

export const EngagementTimeSeries: React.FC<{ data: EngagementTimeSeries[] }> = ({ data }) => {
  // Process data for chart
  const chartData = data.map((item) => ({
    timestamp: new Date(item.timestamp).toLocaleTimeString(),
    events: item.event_count,
    users: item.unique_users,
    latency: Math.round(item.avg_latency_ms),
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform Activity</CardTitle>
        <CardDescription>Events and engagement over time</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="events" className="w-full">
          <TabsList>
            <TabsTrigger value="events">Events</TabsTrigger>
            <TabsTrigger value="users">Active Users</TabsTrigger>
            <TabsTrigger value="latency">Latency</TabsTrigger>
          </TabsList>

          <TabsContent value="events">
            <div className="h-80 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorEvents" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" />
                  <YAxis />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="events"
                    stroke="#3b82f6"
                    fillOpacity={1}
                    fill="url(#colorEvents)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </TabsContent>

          <TabsContent value="users">
            <div className="h-80 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="users"
                    stroke="#10b981"
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </TabsContent>

          <TabsContent value="latency">
            <div className="h-80 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="latency" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};

// =============================================================================
// USER METRICS CARD COMPONENT
// =============================================================================

export const UserMetricsCard: React.FC<{ metrics: UserMetricsResponse }> = ({ metrics }) => {
  const ScoreGauge: React.FC<{ score: number; label: string }> = ({ score, label }) => {
    const color = score >= 75 ? 'text-green-600' : score >= 50 ? 'text-yellow-600' : 'text-red-600';

    return (
      <div className="text-center">
        <div className={`text-3xl font-bold ${color}`}>{score.toFixed(0)}</div>
        <p className="text-sm text-gray-600">{label}</p>
        <div className="w-full bg-gray-200 rounded-full h-2 mt-2">
          <div
            className={`h-2 rounded-full ${score >= 75 ? 'bg-green-600' : score >= 50 ? 'bg-yellow-600' : 'bg-red-600'}`}
            style={{ width: `${score}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>User Profile: {metrics.user_id.substring(0, 8)}</CardTitle>
        <CardDescription>Engagement metrics and activity</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <ScoreGauge score={metrics.engagement_score} label="Engagement" />
          <ScoreGauge score={metrics.virality_score} label="Virality" />
          <ScoreGauge score={metrics.trust_score} label="Trust" />
          <ScoreGauge score={metrics.followers > 1000 ? 100 : (metrics.followers / 1000) * 100} label="Influence" />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-blue-50 p-4 rounded">
            <p className="text-sm text-gray-600">Posts</p>
            <p className="text-2xl font-bold">{metrics.posts}</p>
          </div>
          <div className="bg-green-50 p-4 rounded">
            <p className="text-sm text-gray-600">Comments</p>
            <p className="text-2xl font-bold">{metrics.comments}</p>
          </div>
          <div className="bg-purple-50 p-4 rounded">
            <p className="text-sm text-gray-600">Followers</p>
            <p className="text-2xl font-bold">{(metrics.followers / 1000).toFixed(1)}K</p>
          </div>
          <div className="bg-orange-50 p-4 rounded">
            <p className="text-sm text-gray-600">Active Days</p>
            <p className="text-2xl font-bold">{metrics.active_days_30}/30</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

// =============================================================================
// MAIN DASHBOARD COMPONENT
// =============================================================================

export default function AnalyticsDashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [timeSeries, setTimeSeries] = useState<EngagementTimeSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);

        // Fetch dashboard stats
        const statsResponse = await fetch('/api/v1/dashboard/stats', {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
          },
        });

        if (!statsResponse.ok) throw new Error('Failed to fetch stats');
        const statsData = await statsResponse.json();
        setStats(statsData.data);

        // Fetch time series data
        const tsResponse = await fetch('/api/v1/dashboard/engagement-timeseries', {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
          },
        });

        if (!tsResponse.ok) throw new Error('Failed to fetch time series');
        const tsData = await tsResponse.json();
        setTimeSeries(tsData.data);

        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setLoading(false);
      }
    };

    // Initial fetch
    fetchData();

    // Poll every 30 seconds
    const interval = setInterval(fetchData, 30000);

    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
        Error: {error}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold">Analytics Dashboard</h1>
          <p className="text-gray-600 mt-2">Real-time platform insights and engagement metrics</p>
        </div>

        {/* Main Content */}
        <Tabs defaultValue="overview" className="w-full">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="engagement">Engagement</TabsTrigger>
            <TabsTrigger value="content">Content</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            {stats && <PlatformOverview stats={stats} />}
          </TabsContent>

          <TabsContent value="engagement">
            {timeSeries.length > 0 && <EngagementTimeSeries data={timeSeries} />}
          </TabsContent>

          <TabsContent value="content">
            {stats && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {stats.top_content.slice(0, 6).map((content) => (
                  <Card key={content.content_id}>
                    <CardHeader>
                      <CardTitle className="text-lg">Content {content.content_id.substring(0, 8)}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        <div className="flex justify-between">
                          <span>Views:</span>
                          <strong>{content.views.toLocaleString()}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>Likes:</span>
                          <strong>{content.likes.toLocaleString()}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>Shares:</span>
                          <strong>{content.shares.toLocaleString()}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>Virality:</span>
                          <Badge>{(content.virality_score * 100).toFixed(1)}%</Badge>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
