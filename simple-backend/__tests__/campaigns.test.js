/**
 * Campaign Management API Tests
 * Tests for campaign CRUD operations and performance metrics
 */
const request = require('supertest');
const express = require('express');

const mockCampaigns = [
  {
    id: 1,
    name: 'Summer Campaign 2026',
    description: 'High-impact summer ads',
    start_date: '2026-06-01',
    end_date: '2026-08-31',
    budget: 50000,
    status: 'active',
    placements: ['placement_1', 'placement_2'],
    impressions: 1500000,
    clicks: 45000,
    revenue: 12500,
  },
];

describe('Campaign Management Endpoints', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    app.post('/api/campaigns', (req, res) => {
      const { name, description, start_date, end_date, budget, placements } = req.body;
      if (!name || !start_date || !end_date || budget === undefined) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      if (new Date(end_date) <= new Date(start_date)) {
        return res.status(400).json({ error: 'End date must be after start date' });
      }
      const newCampaign = {
        id: mockCampaigns.length + 1,
        name,
        description: description || '',
        start_date,
        end_date,
        budget,
        placements: placements || [],
        status: 'planned',
        impressions: 0,
        clicks: 0,
        revenue: 0,
      };
      mockCampaigns.push(newCampaign);
      return res.status(201).json(newCampaign);
    });

    app.get('/api/campaigns/:id', (req, res) => {
      const campaign = mockCampaigns.find((c) => c.id === parseInt(req.params.id));
      if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
      return res.json(campaign);
    });

    app.get('/api/campaigns', (req, res) => {
      const { status, page = 1, limit = 20 } = req.query;
      let filtered = [...mockCampaigns];
      if (status) filtered = filtered.filter((c) => c.status === status);
      const start = (page - 1) * limit;
      return res.json({
        campaigns: filtered.slice(start, start + limit),
        total: filtered.length,
        page: parseInt(page),
      });
    });

    app.patch('/api/campaigns/:id', (req, res) => {
      const campaign = mockCampaigns.find((c) => c.id === parseInt(req.params.id));
      if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
      Object.assign(campaign, req.body);
      return res.json(campaign);
    });
  });

  describe('POST /api/campaigns', () => {
    test('should create a new campaign with valid data', async () => {
      const res = await request(app).post('/api/campaigns').send({
        name: 'Winter Campaign 2026',
        description: 'Holiday campaign',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        budget: 75000,
        placements: ['placement_3', 'placement_4'],
      });
      expect(res.statusCode).toBe(201);
      expect(res.body.name).toBe('Winter Campaign 2026');
      expect(res.body.status).toBe('planned');
      expect(res.body.budget).toBe(75000);
    });

    test('should reject missing required fields', async () => {
      const res = await request(app).post('/api/campaigns').send({
        name: 'Incomplete Campaign',
        start_date: '2026-10-01',
      });
      expect(res.statusCode).toBe(400);
    });

    test('should reject invalid date range', async () => {
      const res = await request(app).post('/api/campaigns').send({
        name: 'Invalid Dates Campaign',
        start_date: '2026-12-31',
        end_date: '2026-12-01',
        budget: 10000,
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/campaigns/:id', () => {
    test('should retrieve campaign with full details', async () => {
      const res = await request(app).get('/api/campaigns/1');
      expect(res.statusCode).toBe(200);
      expect(res.body.name).toMatch(/Summer Campaign/);
      expect(res.body.impressions).toBeDefined();
      expect(res.body.clicks).toBeDefined();
      expect(res.body.revenue).toBeDefined();
    });

    test('should return 404 for non-existent campaign', async () => {
      const res = await request(app).get('/api/campaigns/9999');
      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /api/campaigns', () => {
    test('should list campaigns with pagination', async () => {
      const res = await request(app).get('/api/campaigns?page=1&limit=10');
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body.campaigns)).toBe(true);
      expect(res.body.page).toBe(1);
    });

    test('should filter by status', async () => {
      const res = await request(app).get('/api/campaigns?status=active');
      expect(res.statusCode).toBe(200);
      res.body.campaigns.forEach((campaign) => {
        expect(campaign.status).toBe('active');
      });
    });
  });

  describe('PATCH /api/campaigns/:id', () => {
    test('should update campaign properties', async () => {
      const res = await request(app).patch('/api/campaigns/1').send({
        name: 'Updated Summer Campaign',
        status: 'completed',
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.name).toBe('Updated Summer Campaign');
      expect(res.body.status).toBe('completed');
    });
  });
});
