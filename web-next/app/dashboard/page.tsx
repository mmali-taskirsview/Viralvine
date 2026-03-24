'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import { AlertCircle, TrendingUp, Users, Activity, Zap, Globe } from 'lucide-react';

// =============================================================================
// TYPES
// =============================================================================

interface AnalyticsOverview {
  period: string;
  total_events: number;
  unique_users: number;
  total_views: number;
  total_engagements: number;
  events_per_second: number;
  average_engagement_score: number;
  platform_uptime_percent: number;
}

interface UserSegment {
  creator_count: number;
  consumer_count: number;
  curator_count: number;
}

interface MetricCard {
  title: string;
  value: string | number;
  change: number;
  icon: React.ReactNode;
}

// =============================================================================
// METRIC CARD COMPONENT
// =============================================================================

const MetricCard: React.FC<{ metric: MetricCard }> = ({ metric }) => (
  <div className="bg-white rounded-lg shadow p-6 border-l-4 border-blue-500">
    <div className="flex justify-between items-start">
      <div>
        <p className="text-gray-600 text-sm font-medium">{metric.title}</p>
        <p className="text-3xl font-bold text-gray-900 mt-2">{metric.value}</p>
        <p className={`text-sm mt-2 ${metric.change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
          {metric.change >= 0 ? '↑' : '↓'} {Math.abs(metric.change)}% from last period
        </p>
      </div>
      <div className="text-blue-500 opacity-50">{metric.icon}</div>
    </div>
  </div>
);

// =============================================================================
// OVERVIEW SECTION
// =============================================================================

const OverviewSection: React.FC<{ data: AnalyticsOverview | null; loading: boolean }> = ({
  data,
  loading,
}) => {
  if (loading) return <div className="text-center py-8">Loading...</div>;
  if (!data) return <div className="text-center py-8">No data available</div>;

  const metrics: MetricCard[] = [
    {
      title: 'Total Events',
      value: (data.total_events / 1000).toFixed(1) + 'K',
      change: 12.5,
      icon: <Activity size={32} />,
    },
    {
      title: 'Unique Users',
      value: (data.unique_users / 1000).toFixed(1) + 'K',
      change: 8.3,
      icon: <Users size={32} />,
    },
    {
      title: 'Events/Second',
      value: data.events_per_second.toFixed(1),
      change: 5.2,
      icon: <Zap size={32} />,
    },
    {
      title: 'Engagement Score',
      value: data.average_engagement_score.toFixed(1),
      change: 3.1,
      icon: <TrendingUp size={32} />,
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
      {metrics.map((metric, idx) => (
        <MetricCard key={idx} metric={metric} />
      ))}
    </div>
  );
};

// =============================================================================
// USER SEGMENTS CHART
// =============================================================================

const UserSegmentsChart: React.FC<{ data: UserSegment | null; loading: boolean }> = ({
  data,
  loading,
}) => {
  if (loading || !data) return null;

  const chartData = [
    {
      name: 'Creators',
      value: data.creator_count,
      fill: '#3b82f6',
    },
    {
      name: 'Consumers',
      value: data.consumer_count,
      fill: '#10b981',
    },
    {
      name: 'Curators',
      value: data.curator_count,
      fill: '#f59e0b',
    },
  ];

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <h3 className="text-lg font-semibold mb-4 text-gray-900">User Segmentation</h3>
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            labelLine={false}
            label={({ name, value }) => `${name}: ${value}`}
            outerRadius={80}
            fill="#8884d8"
            dataKey="value"
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};

// =============================================================================
// ENGAGEMENT TREND CHART
// =============================================================================

const EngagementTrendChart: React.FC = () => {
  const data = [
    { day: 'Mon', engagement: 65, views: 400, engagements: 240 },
    { day: 'Tue', engagement: 75, views: 500, engagements: 320 },
    { day: 'Wed', engagement: 72, views: 480, engagements: 300 },
    { day: 'Thu', engagement: 85, views: 600, engagements: 380 },
    { day: 'Fri', engagement: 88, views: 650, engagements: 420 },
    { day: 'Sat', engagement: 92, views: 700, engagements: 450 },
    { day: 'Sun', engagement: 78, views: 550, engagements: 340 },
  ];

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <h3 className="text-lg font-semibold mb-4 text-gray-900">Engagement Trend</h3>
      <ResponsiveContainer width="100%" height={300}>
        <AreaChart data={data}>
          <defs>
            <linearGradient id="colorEngagement" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="day" />
          <YAxis />
          <Tooltip />
          <Area
            type="monotone"
            dataKey="engagement"
            stroke="#3b82f6"
            fillOpacity={1}
            fill="url(#colorEngagement)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

// =============================================================================
// TRENDING CONTENT TABLE
// =============================================================================

const TrendingContentTable: React.FC = () => {
  const [trendingContent, setTrendingContent] = useState([
    {
      id: '1',
      title: 'React 19 Released',
      views: 125000,
      engagement: 8500,
      virality: 92,
      trend: '↑ 45%',
    },
    {
      id: '2',
      title: 'Web Development Tips',
      views: 98000,
      engagement: 6200,
      virality: 78,
      trend: '↑ 32%',
    },
    {
      id: '3',
      title: 'JavaScript Best Practices',
      views: 87000,
      engagement: 5100,
      virality: 65,
      trend: '↓ 8%',
    },
  ]);

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <h3 className="text-lg font-semibold mb-4 text-gray-900">Trending Content</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-gray-500">
          <thead className="text-xs text-gray-700 uppercase bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left">Title</th>
              <th className="px-6 py-3 text-right">Views</th>
              <th className="px-6 py-3 text-right">Engagement</th>
              <th className="px-6 py-3 text-right">Virality</th>
              <th className="px-6 py-3 text-right">Trend</th>
            </tr>
          </thead>
          <tbody>
            {trendingContent.map((item) => (
              <tr key={item.id} className="border-b hover:bg-gray-50">
                <td className="px-6 py-4 font-medium text-gray-900">{item.title}</td>
                <td className="px-6 py-4 text-right">{(item.views / 1000).toFixed(0)}K</td>
                <td className="px-6 py-4 text-right">{(item.engagement / 1000).toFixed(1)}K</td>
                <td className="px-6 py-4 text-right">
                  <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full">
                    {item.virality}%
                  </span>
                </td>
                <td className={`px-6 py-4 text-right font-semibold ${
                  item.trend.includes('↑') ? 'text-green-600' : 'text-red-600'
                }`}>
                  {item.trend}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// =============================================================================
// RECOMMENDATIONS PERFORMANCE
// =============================================================================

const RecommendationsPerformance: React.FC = () => {
  const data = [
    { algorithm: 'Collaborative', ctr: 14.5, conversions: 3.2, count: 850000 },
    { algorithm: 'Content-Based', ctr: 12.8, conversions: 2.9, count: 620000 },
    { algorithm: 'Trending', ctr: 18.2, conversions: 4.1, count: 480000 },
    { algorithm: 'Hybrid', ctr: 16.3, conversions: 3.6, count: 320000 },
  ];

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <h3 className="text-lg font-semibold mb-4 text-gray-900">Recommendation Performance</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="algorithm" />
          <YAxis yAxisId="left" />
          <YAxis yAxisId="right" orientation="right" />
          <Tooltip />
          <Legend />
          <Bar yAxisId="left" dataKey="ctr" fill="#3b82f6" name="CTR %" />
          <Bar yAxisId="right" dataKey="conversions" fill="#10b981" name="Conversions %" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

// =============================================================================
// SYSTEM HEALTH
// =============================================================================

const SystemHealth: React.FC = () => {
  const healthMetrics = [
    { label: 'Database', status: 'Healthy', latency: '8.5ms', uptime: '99.98%' },
    { label: 'Cache', status: 'Healthy', hits: '92.3%', uptime: '99.99%' },
    { label: 'API', status: 'Healthy', errors: '0.08%', uptime: '99.98%' },
    { label: 'Vault', status: 'Healthy', rotations: '30d', uptime: '100%' },
  ];

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <div className="flex items-center mb-4">
        <AlertCircle className="text-green-500 mr-2" />
        <h3 className="text-lg font-semibold text-gray-900">System Health</h3>
      </div>
      <div className="space-y-3">
        {healthMetrics.map((metric, idx) => (
          <div key={idx} className="flex items-center justify-between p-3 bg-gray-50 rounded">
            <div>
              <p className="font-medium text-gray-900">{metric.label}</p>
              <p className="text-sm text-gray-600">{metric.status}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-gray-900">
                {metric.latency || metric.hits || metric.errors || metric.rotations}
              </p>
              <p className="text-xs text-green-600">{metric.uptime}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// =============================================================================
// MAIN DASHBOARD COMPONENT
// =============================================================================

export default function AnalyticsDashboard() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [segments, setSegments] = useState<UserSegment | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('day');

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [overviewRes, segmentsRes] = await Promise.all([
          fetch(`/api/v1/dashboard/overview?period=${period}`),
          fetch('/api/v1/dashboard/segments'),
        ]);

        if (overviewRes.ok) {
          const data = await overviewRes.json();
          setOverview(data.data);
        }

        if (segmentsRes.ok) {
          const data = await segmentsRes.json();
          setSegments(data.data);
        }
      } catch (error) {
        console.error('Failed to fetch dashboard data', error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 30000); // Refresh every 30s

    return () => clearInterval(interval);
  }, [period]);

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <header className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center">
            <h1 className="text-3xl font-bold text-gray-900 flex items-center">
              <Globe className="mr-2" /> ViralVine Analytics
            </h1>
            <div className="space-x-2">
              {['day', 'week', 'month'].map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-4 py-2 rounded capitalize ${
                    period === p
                      ? 'bg-blue-500 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-8 sm:px-6 lg:px-8">
        {/* Overview Cards */}
        <OverviewSection data={overview} loading={loading} />

        {/* Charts Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <UserSegmentsChart data={segments} loading={loading} />
          <EngagementTrendChart />
        </div>

        {/* Trending Content */}
        <div className="mb-8">
          <TrendingContentTable />
        </div>

        {/* Performance & Health */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <RecommendationsPerformance />
          <SystemHealth />
        </div>
      </main>
    </div>
  );
}
