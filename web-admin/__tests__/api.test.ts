/**
 * API Client Tests
 * Tests for HTTP client functions and API integrations
 */
import axios, { AxiosError } from 'axios';
import MockAdapter from 'axios-mock-adapter';

const mockAxios = new MockAdapter(axios);

// Mock API functions
const api = {
  getCampaigns: async (page = 1, limit = 20) => {
    const res = await axios.get(`/api/campaigns?page=${page}&limit=${limit}`);
    return res.data;
  },

  createCampaign: async (data) => {
    const res = await axios.post('/api/campaigns', data);
    return res.data;
  },

  updateCampaign: async (id, data) => {
    const res = await axios.patch(`/api/campaigns/${id}`, data);
    return res.data;
  },

  getUsers: async (page = 1, limit = 20) => {
    const res = await axios.get(`/api/users?page=${page}&limit=${limit}`);
    return res.data;
  },

  getDashboardOverview: async () => {
    const res = await axios.get('/api/admin/dashboard/overview');
    return res.data;
  },

  getRevenueTrends: async (days = 30) => {
    const res = await axios.get(`/api/admin/dashboard/revenue-trends?days=${days}`);
    return res.data;
  },
};

describe('Campaign API Functions', () => {
  beforeEach(() => {
    mockAxios.reset();
  });

  test('getCampaigns should fetch campaigns with pagination', async () => {
    const mockData = {
      campaigns: [
        { id: 1, name: 'Campaign 1', status: 'active' },
        { id: 2, name: 'Campaign 2', status: 'planned' },
      ],
      total: 2,
      page: 1,
    };

    mockAxios.onGet('/api/campaigns?page=1&limit=20').reply(200, mockData);

    const result = await api.getCampaigns(1, 20);
    expect(result.campaigns).toHaveLength(2);
    expect(result.total).toBe(2);
  });

  test('createCampaign should send POST request with campaign data', async () => {
    const campaignData = {
      name: 'New Campaign',
      budget: 50000,
      start_date: '2026-06-01',
      end_date: '2026-08-31',
    };

    const mockResponse = { id: 3, ...campaignData, status: 'planned' };
    mockAxios.onPost('/api/campaigns').reply(201, mockResponse);

    const result = await api.createCampaign(campaignData);
    expect(result.id).toBe(3);
    expect(result.name).toBe('New Campaign');
  });

  test('updateCampaign should send PATCH request', async () => {
    const updateData = { status: 'completed' };
    const mockResponse = { id: 1, name: 'Campaign 1', status: 'completed' };

    mockAxios.onPatch('/api/campaigns/1').reply(200, mockResponse);

    const result = await api.updateCampaign(1, updateData);
    expect(result.status).toBe('completed');
  });

  test('getCampaigns should handle errors', async () => {
    mockAxios.onGet('/api/campaigns?page=1&limit=20').reply(500, { error: 'Server error' });

    await expect(api.getCampaigns()).rejects.toThrow();
  });
});

describe('User API Functions', () => {
  beforeEach(() => {
    mockAxios.reset();
  });

  test('getUsers should fetch users', async () => {
    const mockData = {
      users: [
        { id: 1, name: 'Admin', role: 'admin' },
        { id: 2, name: 'Operator', role: 'operator' },
      ],
      total: 2,
      page: 1,
    };

    mockAxios.onGet('/api/users?page=1&limit=20').reply(200, mockData);

    const result = await api.getUsers();
    expect(result.users).toHaveLength(2);
    expect(result.users[0].role).toBe('admin');
  });
});

describe('Dashboard API Functions', () => {
  beforeEach(() => {
    mockAxios.reset();
  });

  test('getDashboardOverview should return KPIs', async () => {
    const mockData = {
      placements: 24,
      impressions: 8500000,
      clicks: 187000,
      revenue: 425000,
      ecpm: 50.0,
    };

    mockAxios.onGet('/api/admin/dashboard/overview').reply(200, mockData);

    const result = await api.getDashboardOverview();
    expect(result.placements).toBe(24);
    expect(result.revenue).toBe(425000);
  });

  test('getRevenueTrends should fetch trends for specified days', async () => {
    const mockData = {
      trends: [
        { date: '2026-03-01', revenue: 10000, impressions: 200000 },
        { date: '2026-03-02', revenue: 12500, impressions: 250000 },
      ],
    };

    mockAxios.onGet('/api/admin/dashboard/revenue-trends?days=14').reply(200, mockData);

    const result = await api.getRevenueTrends(14);
    expect(result.trends).toHaveLength(2);
    expect(result.trends[0].date).toBe('2026-03-01');
  });
});
