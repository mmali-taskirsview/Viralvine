import { useEffect, useState } from 'react';
import {
  LineChart,
  Line,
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
import { MetricCard, LoadingSpinner, ErrorAlert } from '@/components/common';
import { getDashboardOverview, getRevenueTrends, getTopPlacements } from '@/lib/api';
import { useDashboardStore } from '@/lib/store';

export default function Dashboard() {
  const { timeframe, setTimeframe } = useDashboardStore();
  const [overview, setOverview] = useState<any>(null);
  const [trends, setTrends] = useState<any>(null);
  const [placements, setPlacements] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        setError(null);

        const [overviewData, trendsData, placementsData] = await Promise.all([
          getDashboardOverview(timeframe),
          getRevenueTrends(timeframe),
          getTopPlacements(10),
        ]);

        setOverview(overviewData.data);
        setTrends(trendsData.data);
        setPlacements(placementsData.data);
      } catch (err) {
        setError('Failed to load dashboard data');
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
          <h1 className="text-3xl font-bold text-slate-900">Dashboard</h1>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(parseInt(e.target.value))}
            className="px-4 py-2 border border-gray-300 rounded-lg bg-white"
          >
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>

        {error && <ErrorAlert message={error} />}

        {/* Key Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <MetricCard
            title="Total Impressions"
            value={overview?.total_impressions || 0}
            format="number"
          />
          <MetricCard
            title="Total Clicks"
            value={overview?.total_clicks || 0}
            format="number"
          />
          <MetricCard
            title="Total Revenue"
            value={overview?.total_revenue || 0}
            format="currency"
          />
          <MetricCard
            title="Average eCPM"
            value={overview?.ecpm || 0}
            format="currency"
          />
        </div>

        {/* Revenue Trends Chart */}
        <div className="bg-white rounded-lg shadow p-6 mb-8">
          <h2 className="text-xl font-bold text-slate-900 mb-4">Revenue Trends</h2>
          {trends && trends.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  stroke="#3b82f6"
                  name="Revenue ($)"
                />
                <Line
                  type="monotone"
                  dataKey="impressions"
                  stroke="#10b981"
                  name="Impressions"
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-gray-500">No data available</p>
          )}
        </div>

        {/* Top Placements */}
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold text-slate-900 mb-4">Top Placements</h2>
          {placements && placements.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="px-4 py-2 text-left text-sm font-semibold">
                      Placement
                    </th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">
                      Impressions
                    </th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">
                      Clicks
                    </th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">
                      Revenue
                    </th>
                    <th className="px-4 py-2 text-right text-sm font-semibold">
                      eCPM
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {placements.map((placement: any) => (
                    <tr
                      key={placement.placement_id}
                      className="border-t hover:bg-gray-50"
                    >
                      <td className="px-4 py-2 text-sm">{placement.placement_id}</td>
                      <td className="px-4 py-2 text-right text-sm">
                        {placement.impressions.toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        {placement.clicks.toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        ${placement.revenue.toFixed(2)}
                      </td>
                      <td className="px-4 py-2 text-right text-sm">
                        ${placement.ecpm.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-gray-500">No placement data available</p>
          )}
        </div>
      </div>
    </Layout>
  );
}
