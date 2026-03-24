'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdSlot from '../components/AdSlot';
import {
  canModerate,
  clearAdminSession,
  loadAdminSession,
  parseRoleFromAccessToken,
  saveAdminSession,
} from '../../lib/adminAuth';

const API = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8080';
const ADS_API = process.env.NEXT_PUBLIC_ADS_API_BASE_URL || 'http://localhost:3001';

type Bulletin = {
  id: number;
  source_type: string;
  source_ref: string;
  external_post_id: string;
  division: string;
  district: string;
  upazila?: string | null;
  title: string;
  details: string;
  source_url?: string | null;
  category: 'problem' | 'positive';
  status: 'pending' | 'published' | 'rejected';
  risk_score: number;
  submitted_at: string;
  published_at?: string | null;
};

type BulletinStats = {
  pending_total: number;
  pending_high_risk: number;
  published_last_24h: number;
  rejected_last_24h: number;
};

type AdTrendPoint = {
  day: string;
  impressions: number;
  clicks: number;
  rewards: number;
  revenue: number;
  ecpm: number;
};

type AdTrendPlacement = {
  id: string;
  series: AdTrendPoint[];
};

type AdNetworkTrend = {
  name: string;
  series: AdTrendPoint[];
};

type AdNetworkStats = {
  network: string;
  impressions: number;
  clicks: number;
  rewards: number;
  revenue: number;
  ecpm: number;
};

type AdAttributionRow = {
  placement_id: string;
  network: string;
  impressions: number;
  clicks: number;
  rewards: number;
  revenue: number;
  ecpm: number;
};

function buildSparkline(points: number[], width = 160, height = 40) {
  if (!points.length) return '';
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = points.length > 1 ? width / (points.length - 1) : width;
  return points
    .map((value, index) => {
      const x = Math.round(index * step);
      const y = Math.round(height - ((value - min) / range) * height);
      return `${x},${y}`;
    })
    .join(' ');
}

const initialStats: BulletinStats = {
  pending_total: 0,
  pending_high_risk: 0,
  published_last_24h: 0,
  rejected_last_24h: 0,
};

type QueueFilter = {
  division: string;
  district: string;
  category: '' | 'problem' | 'positive';
};

export default function AdminPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [role, setRole] = useState('');
  const [stats, setStats] = useState<BulletinStats>(initialStats);
  const [queue, setQueue] = useState<Bulletin[]>([]);
  const [filter, setFilter] = useState<QueueFilter>({
    division: '',
    district: '',
    category: '',
  });
  const [reasonById, setReasonById] = useState<Record<number, string>>({});
  const [adTrends, setAdTrends] = useState<AdTrendPlacement[]>([]);
  const [adNetworkTrends, setAdNetworkTrends] = useState<AdNetworkTrend[]>([]);
  const [adNetworkStats, setAdNetworkStats] = useState<AdNetworkStats[]>([]);
  const [adAttributionMatrix, setAdAttributionMatrix] = useState<AdAttributionRow[]>([]);
  const [adAttributionDays, setAdAttributionDays] = useState(14);
  const [adDays, setAdDays] = useState(14);
  const [adPlacementFilter, setAdPlacementFilter] = useState('');
  const [adNetworkFilter, setAdNetworkFilter] = useState('');
  const [adAutoRefresh, setAdAutoRefresh] = useState(false);
  const [adRefreshSeconds, setAdRefreshSeconds] = useState(60);
  const [adLastUpdated, setAdLastUpdated] = useState<string | null>(null);
  const [adError, setAdError] = useState('');
  const [adBackoffStep, setAdBackoffStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);

  const canLoad = useMemo(() => token.trim().length > 20, [token]);

  useEffect(() => {
    const session = loadAdminSession();
    if (session) {
      setToken(session.accessToken);
      setRefreshToken(session.refreshToken);
      setRole(session.role);
    }
  }, []);

  useEffect(() => {
    setStats(initialStats);
    setQueue([]);
    setMessage('');
  }, [token, filter.division, filter.district, filter.category]);

  async function refreshAccessTokenIfNeeded(): Promise<string | null> {
    if (!refreshToken) {
      return null;
    }

    try {
      const res = await fetch(`${API}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      const json = await res.json();

      if (!res.ok || !json.success || !json?.data?.access_token || !json?.data?.refresh_token) {
        return null;
      }

      const nextAccess = String(json.data.access_token);
      const nextRefresh = String(json.data.refresh_token);
      const nextRole = parseRoleFromAccessToken(nextAccess);

      if (!canModerate(nextRole)) {
        return null;
      }

      setToken(nextAccess);
      setRefreshToken(nextRefresh);
      setRole(nextRole);
      saveAdminSession({
        accessToken: nextAccess,
        refreshToken: nextRefresh,
        role: nextRole,
      });
      return nextAccess;
    } catch {
      return null;
    }
  }

  async function authedFetch(url: string, init?: RequestInit): Promise<Response> {
    const first = await fetch(url, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

    if (first.status !== 401) {
      return first;
    }

    const refreshed = await refreshAccessTokenIfNeeded();
    if (!refreshed) {
      return first;
    }

    return fetch(url, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${refreshed}`,
      },
    });
  }

  function logout() {
    clearAdminSession();
    setToken('');
    setRefreshToken('');
    setRole('');
    setQueue([]);
    setStats(initialStats);
    router.push('/admin/login');
  }

  async function loadAdTrends() {
    try {
      const trendsRes = await fetch(`${ADS_API}/api/ads/trends?days=${adDays}`);
      const trendsJson = await trendsRes.json();
      if (trendsRes.ok && trendsJson?.success) {
        setAdTrends(trendsJson.data?.placements || []);
        setAdNetworkTrends(trendsJson.data?.networkTrends || []);
        setAdNetworkStats(trendsJson.data?.networkStats || []);
        setAdLastUpdated(new Date().toLocaleTimeString());
        setAdError('');
        setAdBackoffStep(0);
        return;
      }
      setAdError(trendsJson?.message || 'Ads trends unavailable');
      setAdBackoffStep((prev) => Math.min(prev + 1, 5));
    } catch {
      setAdError('Ads trends unavailable');
      setAdBackoffStep((prev) => Math.min(prev + 1, 5));
    }
  }

  async function loadAdAttribution() {
    try {
      const attributionRes = await fetch(`${ADS_API}/api/ads/attribution?days=${adAttributionDays}`);
      const attributionJson = await attributionRes.json();
      if (attributionRes.ok && attributionJson?.success) {
        setAdAttributionMatrix(attributionJson.data?.matrix || []);
        setAdError('');
        return;
      }
      setAdError(attributionJson?.message || 'Attribution data unavailable');
    } catch {
      setAdError('Attribution data unavailable');
    }
  }

  async function loadDashboard() {
    if (!canLoad) {
      setIsError(true);
      setMessage('Admin or moderator access token দিন।');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const statsRes = await authedFetch(`${API}/admin/bulletins/stats`);
      const statsJson = await statsRes.json();

      if (!statsRes.ok || !statsJson.success) {
        setIsError(true);
        setMessage(statsJson?.message || 'স্ট্যাটস লোড করা যায়নি');
        return;
      }

      const params = new URLSearchParams();
      params.set('limit', '100');
      if (filter.division.trim()) params.set('division', filter.division.trim());
      if (filter.district.trim()) params.set('district', filter.district.trim());
      if (filter.category) params.set('category', filter.category);

      const queueRes = await authedFetch(`${API}/admin/bulletins/pending?${params.toString()}`);
      const queueJson = await queueRes.json();

      if (!queueRes.ok || !queueJson.success) {
        setIsError(true);
        setMessage(queueJson?.message || 'মডারেশন কিউ লোড করা যায়নি');
        return;
      }

      setStats(statsJson.data || initialStats);
      setQueue(queueJson.data || []);
      await loadAdTrends();
      await loadAdAttribution();
      setIsError(false);
      setMessage('ড্যাশবোর্ড আপডেট হয়েছে।');
    } catch {
      setIsError(true);
      setMessage('নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }

  async function moderate(id: number, action: 'publish' | 'reject') {
    if (!canLoad) {
      setIsError(true);
      setMessage('প্রথমে access token দিন।');
      return;
    }

    setBusyId(id);
    setMessage('');

    try {
      const reason = reasonById[id]?.trim() || undefined;
      const res = await authedFetch(`${API}/admin/bulletins/${id}/moderate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action, reason }),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        setIsError(true);
        setMessage(json?.message || 'মডারেশন আপডেট ব্যর্থ হয়েছে');
        return;
      }

      setIsError(false);
      setMessage(`বুলেটিন ${action === 'publish' ? 'publish' : 'reject'} করা হয়েছে।`);
      setQueue((prev) => prev.filter((item) => item.id !== id));
      setStats((prev) => {
        const foundItem = queue.find((q) => q.id === id);
        const isHighRisk = (foundItem?.risk_score ?? 0) >= 60;
        return {
          ...prev,
          pending_total: Math.max(0, prev.pending_total - 1),
          pending_high_risk:
            action === 'publish'
              ? Math.max(0, prev.pending_high_risk - (isHighRisk ? 1 : 0))
              : Math.max(0, prev.pending_high_risk - (isHighRisk ? 1 : 0)),
          published_last_24h: action === 'publish' ? prev.published_last_24h + 1 : prev.published_last_24h,
          rejected_last_24h: action === 'reject' ? prev.rejected_last_24h + 1 : prev.rejected_last_24h,
        };
      });
    } catch {
      setIsError(true);
      setMessage('নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setBusyId(null);
    }
  }

  function onFilterSubmit(e: FormEvent) {
    e.preventDefault();
    loadDashboard();
  }

  useEffect(() => {
    if (!adAutoRefresh) return undefined;
    loadAdTrends();
    const delaySeconds = adRefreshSeconds * Math.pow(2, adBackoffStep);
    const timer = setInterval(() => {
      loadAdTrends();
    }, delaySeconds * 1000);
    return () => clearInterval(timer);
  }, [adAutoRefresh, adRefreshSeconds, adDays, adBackoffStep]);

  return (
    <main>
      <div className="wrap">
        <section className="hero">
          <h1 className="h1">মডারেশন ড্যাশবোর্ড</h1>
          <p>Facebook ingestion queue মনিটর এবং publish/reject করুন</p>
        </section>

        <AdSlot placementId="banner_admin" format="banner" />

        <section className="card form" style={{ marginTop: 16 }}>
          <div className="row">
            <strong>Session</strong>
            <span className="small">Role: {role || 'not signed in'}</span>
          </div>
          <div className="admin-actions" style={{ gridTemplateColumns: '1fr 180px 140px' }}>
            <input value={token} readOnly placeholder="Sign in from /admin/login" />
            <button type="button" onClick={loadDashboard} disabled={loading || !canLoad}>
              {loading ? 'Loading...' : 'Refresh Dashboard'}
            </button>
            <button type="button" className="danger" onClick={logout}>Sign out</button>
          </div>

          <form className="admin-filter" onSubmit={onFilterSubmit}>
            <input
              placeholder="division (optional)"
              value={filter.division}
              onChange={(e) => setFilter((prev) => ({ ...prev, division: e.target.value }))}
            />
            <input
              placeholder="district (optional)"
              value={filter.district}
              onChange={(e) => setFilter((prev) => ({ ...prev, district: e.target.value }))}
            />
            <select
              value={filter.category}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  category: e.target.value as '' | 'problem' | 'positive',
                }))
              }
            >
              <option value="">all categories</option>
              <option value="problem">problem</option>
              <option value="positive">positive</option>
            </select>
            <button type="submit" disabled={loading || !canLoad}>{loading ? 'Loading...' : 'Apply Filter'}</button>
          </form>
          {!canLoad && (
            <p className="small">
              প্রথমে <a href="/admin/login">login</a> করুন।
            </p>
          )}
          {message && <p className={isError ? 'error' : 'success'}>{message}</p>}
        </section>

        <section className="admin-stats-grid">
          <article className="card stat-card">
            <h3>Pending Total</h3>
            <strong>{stats.pending_total}</strong>
          </article>
          <article className="card stat-card">
            <h3>High Risk Pending</h3>
            <strong>{stats.pending_high_risk}</strong>
          </article>
          <article className="card stat-card">
            <h3>Published 24h</h3>
            <strong>{stats.published_last_24h}</strong>
          </article>
          <article className="card stat-card">
            <h3>Rejected 24h</h3>
            <strong>{stats.rejected_last_24h}</strong>
          </article>
        </section>

        <section className="grid" style={{ marginTop: 14 }}>
          {queue.length === 0 ? (
            <div className="card">Pending queue খালি আছে অথবা token/filter দিয়ে fetch করুন।</div>
          ) : (
            queue.map((item) => (
              <article className="card" key={item.id}>
                <div className="row">
                  <strong>#{item.id} {item.title}</strong>
                  <span className={`badge ${item.category}`}>{item.category}</span>
                </div>
                <p className="small">
                  {item.division} · {item.district}
                  {item.upazila ? ` · ${item.upazila}` : ''} · risk {item.risk_score}
                </p>
                <p>{item.details.slice(0, 280)}{item.details.length > 280 ? '...' : ''}</p>
                <div className="small">source: {item.source_type} / {item.source_ref}</div>
                {item.source_url && (
                  <p className="small">
                    <a href={item.source_url} target="_blank" rel="noreferrer">Original Link</a>
                  </p>
                )}

                <div className="admin-actions">
                  <input
                    placeholder="Reason (optional)"
                    value={reasonById[item.id] || ''}
                    onChange={(e) =>
                      setReasonById((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                  />
                  <button
                    disabled={busyId === item.id}
                    onClick={() => moderate(item.id, 'publish')}
                  >
                    {busyId === item.id ? 'Working...' : 'Publish'}
                  </button>
                  <button
                    disabled={busyId === item.id}
                    className="danger"
                    onClick={() => moderate(item.id, 'reject')}
                  >
                    {busyId === item.id ? 'Working...' : 'Reject'}
                  </button>
                </div>
              </article>
            ))
          )}
        </section>

        <section className="card form" style={{ marginTop: 14 }}>
          <div className="row">
            <strong>Ads Performance</strong>
            <span className="small">
              Last {adDays} days{adLastUpdated ? ` · Updated ${adLastUpdated}` : ''}
              {adAutoRefresh ? ` · Refresh ${adRefreshSeconds * Math.pow(2, adBackoffStep)}s` : ''}
            </span>
          </div>
          <div className="admin-actions" style={{ gridTemplateColumns: '1fr 1fr 180px 140px' }}>
            <select
              value={adPlacementFilter}
              onChange={(e) => setAdPlacementFilter(e.target.value)}
            >
              <option value="">all placements</option>
              {adTrends.map((placement) => (
                <option key={placement.id} value={placement.id}>
                  {placement.id}
                </option>
              ))}
            </select>
            <select
              value={adNetworkFilter}
              onChange={(e) => setAdNetworkFilter(e.target.value)}
            >
              <option value="">all networks</option>
              {adNetworkStats.map((stat) => (
                <option key={stat.network} value={stat.network}>
                  {stat.network}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={90}
              value={adDays}
              onChange={(e) => setAdDays(Number(e.target.value) || 14)}
              placeholder="Days"
            />
            <button type="button" onClick={loadDashboard} disabled={loading || !canLoad}>
              {loading ? 'Loading...' : 'Refresh Ads'}
            </button>
          </div>
          <div className="admin-actions" style={{ gridTemplateColumns: '1fr 160px 140px' }}>
            <label className="small">
              <input
                type="checkbox"
                checked={adAutoRefresh}
                onChange={(e) => setAdAutoRefresh(e.target.checked)}
              />{' '}
              Auto-refresh
            </label>
            <input
              type="number"
              min={15}
              max={300}
              value={adRefreshSeconds}
              onChange={(e) => setAdRefreshSeconds(Number(e.target.value) || 60)}
              placeholder="Seconds"
              disabled={!adAutoRefresh}
            />
            <button
              type="button"
              onClick={loadAdTrends}
              disabled={loading}
            >
              Refresh Trends
            </button>
          </div>
          {adError && <p className="small error">{adError}</p>}
        </section>

        <section className="grid" style={{ marginTop: 14 }}>
          {adTrends.length === 0 ? (
            <div className="card">Ads performance data পাওয়া যায়নি।</div>
          ) : (
            adTrends
              .filter((placement) => !adPlacementFilter || placement.id === adPlacementFilter)
              .map((placement) => {
              const latest = placement.series[placement.series.length - 1];
              const ecpmSeries = placement.series.map((point) => point.ecpm);
              const sparkline = buildSparkline(ecpmSeries);
              return (
                <article className="card" key={placement.id}>
                  <div className="row">
                    <strong>Ads · {placement.id}</strong>
                    {latest && <span className="small">eCPM {latest.ecpm}</span>}
                  </div>
                  {sparkline && (
                    <svg
                      className="sparkline"
                      viewBox="0 0 160 40"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <polyline points={sparkline} fill="none" stroke="#0b6f54" strokeWidth="2" />
                    </svg>
                  )}
                  {latest && (
                    <p className="small">
                      {latest.day} · {latest.impressions} impressions · {latest.clicks} clicks · {latest.rewards} rewards
                    </p>
                  )}
                  <div className="small">
                    {placement.series.slice(-5).map((point) => (
                      <div key={`${placement.id}-${point.day}`}>
                        {point.day} · {point.impressions} imp · eCPM {point.ecpm}
                      </div>
                    ))}
                  </div>
                </article>
              );
            })
          )}

          {adNetworkStats.length > 0 && (
            <article className="card">
              <div className="row">
                <strong>Ad Networks Comparison</strong>
                <span className="small">{adNetworkStats.length} networks active</span>
              </div>
              <table style={{ width: '100%', fontSize: '0.9em', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #ccc' }}>
                    <th style={{ textAlign: 'left', padding: '4px' }}>Network</th>
                    <th style={{ textAlign: 'right', padding: '4px' }}>Impressions</th>
                    <th style={{ textAlign: 'right', padding: '4px' }}>Clicks</th>
                    <th style={{ textAlign: 'right', padding: '4px' }}>Revenue</th>
                    <th style={{ textAlign: 'right', padding: '4px' }}>eCPM</th>
                  </tr>
                </thead>
                <tbody>
                  {adNetworkStats.map((stat) => (
                    <tr key={stat.network} style={{ borderBottom: '1px solid #eee' }}>
                      <td style={{ padding: '4px' }}>
                        <strong>{stat.network}</strong>
                      </td>
                      <td style={{ textAlign: 'right', padding: '4px' }}>{stat.impressions.toLocaleString()}</td>
                      <td style={{ textAlign: 'right', padding: '4px' }}>{stat.clicks.toLocaleString()}</td>
                      <td style={{ textAlign: 'right', padding: '4px' }}>${stat.revenue.toFixed(2)}</td>
                      <td
                        style={{
                          textAlign: 'right',
                          padding: '4px',
                          fontWeight: 'bold',
                          color: stat.ecpm > 2 ? '#0b6f54' : stat.ecpm > 1 ? '#ff6b35' : '#999',
                        }}
                      >
                        ${stat.ecpm.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small" style={{ marginTop: '8px', color: '#666' }}>
                Higher eCPM = Better revenue per thousand impressions. Adjust mediation priority based on performance.
              </p>
            </article>
          )}

          {adNetworkTrends.length > 0 && (
            <>
              <div className="row" style={{ marginTop: '14px' }}>
                <strong>Network Trends</strong>
                <select
                  value={adNetworkFilter}
                  onChange={(e) => setAdNetworkFilter(e.target.value)}
                  style={{ padding: '4px 8px' }}
                >
                  <option value="">All networks</option>
                  {adNetworkTrends.map((nt) => (
                    <option key={nt.name} value={nt.name}>
                      {nt.name}
                    </option>
                  ))}
                </select>
              </div>
              {adNetworkTrends
                .filter((nt) => !adNetworkFilter || nt.name === adNetworkFilter)
                .map((networkTrend) => {
                const latest = networkTrend.series[networkTrend.series.length - 1];
                const ecpmSeries = networkTrend.series.map((point) => point.ecpm);
                const sparkline = buildSparkline(ecpmSeries);
                return (
                  <article className="card" key={networkTrend.name}>
                    <div className="row">
                      <strong>Network · {networkTrend.name}</strong>
                      {latest && <span className="small">eCPM {latest.ecpm.toFixed(3)}</span>}
                    </div>
                    {sparkline && (
                      <svg
                        className="sparkline"
                        viewBox="0 0 160 40"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <polyline points={sparkline} fill="none" stroke="#ff6b35" strokeWidth="2" />
                      </svg>
                    )}
                    {latest && (
                      <p className="small">
                        {latest.day} · {latest.impressions} impressions · Revenue ${latest.revenue.toFixed(2)}
                      </p>
                    )}
                    <div className="small">
                      {networkTrend.series.slice(-5).map((point) => (
                        <div key={`${networkTrend.name}-${point.day}`}>
                          {point.day} · {point.impressions} imp · eCPM ${point.ecpm.toFixed(3)} · Revenue ${point.revenue.toFixed(2)}
                        </div>
                      ))}
                    </div>
                  </article>
                );
              })}
            </>
          )}

          {adAttributionMatrix.length > 0 && (
            <article className="card" style={{ marginTop: '14px' }}>
              <div className="row">
                <strong>Revenue Attribution (Placement × Network)</strong>
                <span className="small">{adAttributionMatrix.length} combinations · Filter: {adAttributionDays}d</span>
              </div>
              <div className="admin-actions" style={{ gridTemplateColumns: '140px 1fr' }}>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={adAttributionDays}
                  onChange={(e) => setAdAttributionDays(Number(e.target.value) || 14)}
                  placeholder="Days"
                />
                <button type="button" onClick={loadAdAttribution} disabled={loading}>
                  {loading ? 'Loading...' : 'Refresh Attribution'}
                </button>
              </div>
              <div style={{ overflowX: 'auto', marginTop: '12px' }}>
                <table style={{ width: '100%', fontSize: '0.85em', borderCollapse: 'collapse', minWidth: '600px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #ccc', backgroundColor: '#f5f5f5' }}>
                      <th style={{ textAlign: 'left', padding: '6px', fontWeight: 'bold' }}>Placement</th>
                      <th style={{ textAlign: 'left', padding: '6px', fontWeight: 'bold' }}>Network</th>
                      <th style={{ textAlign: 'right', padding: '6px', fontWeight: 'bold' }}>Impressions</th>
                      <th style={{ textAlign: 'right', padding: '6px', fontWeight: 'bold' }}>Clicks</th>
                      <th style={{ textAlign: 'right', padding: '6px', fontWeight: 'bold' }}>Revenue</th>
                      <th style={{ textAlign: 'right', padding: '6px', fontWeight: 'bold' }}>eCPM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adAttributionMatrix.map((row) => (
                      <tr key={`${row.placement_id}-${row.network}`} style={{ borderBottom: '1px solid #eee' }}>
                        <td style={{ padding: '6px', fontWeight: '500' }}>{row.placement_id}</td>
                        <td style={{ padding: '6px' }}>{row.network}</td>
                        <td style={{ textAlign: 'right', padding: '6px' }}>{row.impressions.toLocaleString()}</td>
                        <td style={{ textAlign: 'right', padding: '6px' }}>{row.clicks.toLocaleString()}</td>
                        <td style={{ textAlign: 'right', padding: '6px', fontWeight: '500' }}>${row.revenue.toFixed(2)}</td>
                        <td
                          style={{
                            textAlign: 'right',
                            padding: '6px',
                            fontWeight: 'bold',
                            backgroundColor: row.ecpm > 2 ? '#f0fdf4' : row.ecpm > 1 ? '#fef3c7' : '#f9fafb',
                            color: row.ecpm > 2 ? '#16a34a' : row.ecpm > 1 ? '#d97706' : '#6b7280',
                          }}
                        >
                          ${row.ecpm.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small" style={{ marginTop: '12px', color: '#666' }}>
                💡 High revenue placements + networks = optimize mediation priorities here. Low eCPM rows = consider reducing bid floor.
              </p>
            </article>
          )}
        </section>
      </div>
    </main>
  );
}