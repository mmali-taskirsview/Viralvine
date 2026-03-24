import { useEffect, useState } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { Layout } from '@/components/layout';
import { LoadingSpinner, ErrorAlert } from '@/components/common';
import { useDashboardStore } from '@/lib/store';
import { apiClient } from '@/lib/api';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

export default function Analytics() {
  const { timeframe, setTimeframe } = useDashboardStore();
  const [placementStats, setPlacementStats] = useState<any[]>([]);
  const [networkStats, setNetworkStats] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        setError(null);

        const [placementsRes, networksRes] = await Promise.all([
          apiClient.get(`/api/admin/dashboard/top-placements?limit=10&days=${timeframe}`),
          apiClient.get(`/api/ads/stats/networks?days=${timeframe}`),
        ]);

        setPlacementStats(placementsRes.data.data || []);
        setNetworkStats(networksRes.data.data || []);
      } catch (err) {
        setError('Failed to load analytics data');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [timeframe]);

  if (loading) return <Layout><LoadingSpinner /></Layout>;

  return (
    <Layout>
      <div>
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-slate-900">Analytics</h1>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(parseInt(e.target.value))}
            className="px-4 py-2 border border-gray-300 rounded-lg bg-white"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>

        {error && <ErrorAlert message={error} />}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
          {/* Placement Performance */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-xl font-bold text-slate-900 mb-4">
              Top Placements by Revenue
            </h2>
            {placementStats.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={placementStats.slice(0, 5)}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="placement_id" angle={-45} textAnchor="end" height={100} />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#3b82f6" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-gray-500">No data available</p>
            )}
          </div>

          {/* Network Distribution */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-xl font-bold text-slate-900 mb-4">
              Network Distribution
            </h2>
            {networkStats.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={networkStats}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={({ name, percent }) =>
                      `${name} ${(percent * 100).toFixed(0)}%`
                    }
                    outerRadius={100}
                    fill="#8884d8"
                    dataKey="impressions"
                  >
                    {networkStats.map((_, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={COLORS[index % COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-gray-500">No data available</p>
            )}
          </div>
        </div>

        {/* Network Stats Table */}
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold text-slate-900 mb-4">Network Performance</h2>
          {networkStats.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="px-4 py-2 text-left text-sm font-semibold">Network</th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">
                      Impressions
                    </th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">Clicks</th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">CTR</th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">Revenue</th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">eCPM</th>
                  </tr>
                </thead>
                <tbody>
                  {networkStats.map((network) => (
                    <tr key={network.network} className="border-t hover:bg-gray-50">
                      <td className="px-4 py-2 text-sm font-medium">{network.network}</td>
                      <td className="px-4 py-2 text-right text-sm">
                        {network.impressions.toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        {network.clicks.toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        {network.ctr.toFixed(2)}%
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        ${network.revenue.toFixed(2)}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        ${network.ecpm.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-gray-500">No data available</p>
          )}
        </div>
      </div>
    </Layout>
  );
}
