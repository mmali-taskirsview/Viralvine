'use client';

import React, { useState } from 'react';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { AlertTriangle, CheckCircle, Clock, TrendingUp } from 'lucide-react';

// =============================================================================
// ADMIN ANALYTICS DASHBOARD
// =============================================================================

export default function AdminAnalytics() {
  const [selectedMetric, setSelectedMetric] = useState('engagement');

  const engagementData = [
    { time: '00:00', users: 12000, actions: 8500, posts: 2300, comments: 4200 },
    { time: '04:00', users: 8500, actions: 6200, posts: 1500, comments: 3200 },
    { time: '08:00', users: 25000, actions: 18500, posts: 5200, comments: 8900 },
    { time: '12:00', users: 45000, actions: 32000, posts: 9200, comments: 15800 },
    { time: '16:00', users: 38000, actions: 28500, posts: 7800, comments: 13200 },
    { time: '20:00', users: 52000, actions: 38000, posts: 11000, comments: 18500 },
    { time: '23:59', users: 32000, actions: 24000, posts: 6500, comments: 11000 },
  ];

  const qualityMetrics = [
    { label: 'Content Quality Score', value: 8.7, target: 8.5, status: 'above' },
    { label: 'False Report Rate', value: 2.1, target: 3.0, status: 'above' },
    { label: 'User Satisfaction', value: 87.3, target: 85.0, status: 'above' },
    { label: 'Response Time (ms)', value: 35, target: 50, status: 'above' },
  ];

  const moderationStats = [
    { category: 'Spam', count: 234, action: 'Auto-removed', time: '2.3h avg' },
    { category: 'Hate Speech', count: 45, action: 'Reviewed & Removed', time: '8.5h avg' },
    { category: 'Copyright', count: 123, action: 'DMCA Filed', time: '24h avg' },
    { category: 'False Positive', count: 12, action: 'Restored', time: '4.2h avg' },
  ];

  return (
    <div className="min-h-screen bg-gray-900 text-white p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-2">Admin Analytics</h1>
        <p className="text-gray-400">Real-time platform performance and moderation metrics</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <p className="text-gray-400 text-sm mb-2">Daily Active Users</p>
          <p className="text-3xl font-bold">1.2M</p>
          <p className="text-green-400 text-sm mt-2">↑ 12% from yesterday</p>
        </div>
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <p className="text-gray-400 text-sm mb-2">Event Throughput</p>
          <p className="text-3xl font-bold">52K/s</p>
          <p className="text-green-400 text-sm mt-2">Peak: 67K/s</p>
        </div>
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <p className="text-gray-400 text-sm mb-2">API Latency (p99)</p>
          <p className="text-3xl font-bold">35ms</p>
          <p className="text-green-400 text-sm mt-2">Target: &lt;50ms ✓</p>
        </div>
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <p className="text-gray-400 text-sm mb-2">Platform Uptime</p>
          <p className="text-3xl font-bold">99.98%</p>
          <p className="text-green-400 text-sm mt-2">SLA: 99.95% ✓</p>
        </div>
      </div>

      {/* Main Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* Engagement Over Time */}
        <div className="lg:col-span-2 bg-gray-800 rounded-lg p-6 border border-gray-700">
          <h2 className="text-xl font-semibold mb-4">Engagement Trends (24h)</h2>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={engagementData}>
              <CartesianGrid stroke="#444" />
              <XAxis dataKey="time" stroke="#999" />
              <YAxis stroke="#999" />
              <Tooltip
                contentStyle={{ backgroundColor: '#111', border: '1px solid #444' }}
                labelStyle={{ color: '#fff' }}
              />
              <Legend />
              <Line type="monotone" dataKey="users" stroke="#3b82f6" name="Active Users" />
              <Line type="monotone" dataKey="actions" stroke="#10b981" name="User Actions" />
              <Line type="monotone" dataKey="posts" stroke="#f59e0b" name="Posts Created" />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Quality Scorecard */}
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <h2 className="text-xl font-semibold mb-4">Quality Metrics</h2>
          <div className="space-y-4">
            {qualityMetrics.map((metric, idx) => (
              <div key={idx}>
                <div className="flex justify-between mb-1">
                  <span className="text-sm text-gray-300">{metric.label}</span>
                  <span className="text-sm font-semibold text-green-400">{metric.value}</span>
                </div>
                <div className="w-full bg-gray-700 rounded-full h-2">
                  <div
                    className="bg-gradient-to-r from-green-500 to-blue-500 h-2 rounded-full"
                    style={{
                      width: `${(metric.value / (metric.target * 1.2)) * 100}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between mt-1">
                  <span className="text-xs text-gray-500">Target: {metric.target}</span>
                  <span className={`text-xs ${metric.status === 'above' ? 'text-green-400' : 'text-yellow-400'}`}>
                    {metric.status === 'above' ? '✓ Above' : '⚠ Below'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Moderation Dashboard */}
      <div className="bg-gray-800 rounded-lg p-6 border border-gray-700 mb-8">
        <h2 className="text-xl font-semibold mb-4 flex items-center">
          <AlertTriangle className="mr-2 text-yellow-400" />
          Moderation Activity (Last 24h)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="text-left py-3 px-4 text-gray-400">Category</th>
                <th className="text-right py-3 px-4 text-gray-400">Reports</th>
                <th className="text-left py-3 px-4 text-gray-400">Action Taken</th>
                <th className="text-right py-3 px-4 text-gray-400">Avg Time</th>
              </tr>
            </thead>
            <tbody>
              {moderationStats.map((stat, idx) => (
                <tr key={idx} className="border-b border-gray-700 hover:bg-gray-700/50">
                  <td className="py-3 px-4 font-medium">{stat.category}</td>
                  <td className="text-right py-3 px-4">
                    <span className="bg-red-900/30 text-red-300 px-3 py-1 rounded-full text-xs font-semibold">
                      {stat.count}
                    </span>
                  </td>
                  <td className="py-3 px-4">{stat.action}</td>
                  <td className="text-right py-3 px-4 text-gray-400">{stat.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* System Resources */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <h2 className="text-xl font-semibold mb-4 flex items-center">
            <CheckCircle className="mr-2 text-green-400" />
            Service Status
          </h2>
          <div className="space-y-2">
            {[
              { name: 'Analytics Service', status: 'healthy', pods: '3/3' },
              { name: 'Recommendations Engine', status: 'healthy', pods: '5/5' },
              { name: 'Moderation Service', status: 'healthy', pods: '2/2' },
              { name: 'Database', status: 'healthy', pods: '1/1' },
              { name: 'Cache Layer', status: 'healthy', pods: '3/3' },
              { name: 'Vault Secrets', status: 'healthy', pods: '3/3' },
            ].map((service, idx) => (
              <div key={idx} className="flex justify-between items-center">
                <span className="text-gray-300">{service.name}</span>
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-gray-500">{service.pods}</span>
                  <div className="w-2 h-2 bg-green-400 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
          <h2 className="text-xl font-semibold mb-4 flex items-center">
            <Clock className="mr-2 text-blue-400" />
            Recent Operations
          </h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between items-start py-2 border-b border-gray-700">
              <div>
                <p className="text-white">Database backup completed</p>
                <p className="text-xs text-gray-500">2 hours ago</p>
              </div>
              <span className="text-green-400">✓</span>
            </div>
            <div className="flex justify-between items-start py-2 border-b border-gray-700">
              <div>
                <p className="text-white">Vault secrets rotated</p>
                <p className="text-xs text-gray-500">5 hours ago</p>
              </div>
              <span className="text-green-400">✓</span>
            </div>
            <div className="flex justify-between items-start py-2 border-b border-gray-700">
              <div>
                <p className="text-white">Analytics aggregates refreshed</p>
                <p className="text-xs text-gray-500">10 minutes ago</p>
              </div>
              <span className="text-green-400">✓</span>
            </div>
            <div className="flex justify-between items-start py-2">
              <div>
                <p className="text-white">ML models retrained</p>
                <p className="text-xs text-gray-500">1 day ago</p>
              </div>
              <span className="text-green-400">✓</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
