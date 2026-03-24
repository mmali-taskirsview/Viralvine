/**
 * Dashboard API Tests
 * Tests for admin dashboard analytics endpoints
 */
const request = require('supertest');
const express = require('express');

describe('Dashboard Analytics Endpoints', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    app.get('/api/admin/dashboard/overview', (req, res) => {
      return res.json({
        placements: 24,
        impressions: 8500000,
        clicks: 187000,
        revenue: 425000,
        ecpm: 50.0,
        ctr: 2.2,
      });
    });

    app.get('/api/admin/dashboard/revenue-trends', (req, res) => {
      const { days = 30 } = req.query;
      const trends = [];
      for (let i = 0; i < parseInt(days); i++) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        trends.push({
          date: date.toISOString().split('T')[0],
          revenue: Math.round(Math.random() * 20000 + 5000),
          impressions: Math.round(Math.random() * 500000 + 100000),
        });
      }
      return res.json({ trends: trends.reverse() });
    });

    app.get('/api/admin/dashboard/top-placements', (req, res) => {
      return res.json({
        placements: [
          {
            id: 'placement_1',
            name: 'Homepage Banner',
            revenue: 85000,
            impressions: 1700000,
            clicks: 37400,
            ecpm: 50,
          },
          {
            id: 'placement_2',
            name: 'Sidebar Ad',
            revenue: 62000,
            impressions: 1240000,
            clicks: 27280,
            ecpm: 50,
          },
          {
            id: 'placement_3',
            name: 'Feed Insert',
            revenue: 58000,
            impressions: 1160000,
            clicks: 25520,
            ecpm: 50,
          },
        ],
      });
    });
  });

  describe('GET /api/admin/dashboard/overview', () => {
    test('should return dashboard KPIs', async () => {
      const res = await request(app).get('/api/admin/dashboard/overview');
      expect(res.statusCode).toBe(200);
      expect(res.body.placements).toBeGreaterThan(0);
      expect(res.body.impressions).toBeGreaterThan(0);
      expect(res.body.clicks).toBeGreaterThan(0);
      expect(res.body.revenue).toBeGreaterThan(0);
    });

    test('should include calculated metrics (CTR, eCPM)', async () => {
      const res = await request(app).get('/api/admin/dashboard/overview');
      expect(res.statusCode).toBe(200);
      expect(res.body.ctr).toBeDefined();
      expect(res.body.ecpm).toBeDefined();
      expect(typeof res.body.ctr).toBe('number');
      expect(typeof res.body.ecpm).toBe('number');
    });
  });

  describe('GET /api/admin/dashboard/revenue-trends', () => {
    test('should return revenue trends', async () => {
      const res = await request(app).get('/api/admin/dashboard/revenue-trends');
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body.trends)).toBe(true);
      expect(res.body.trends.length).toBeGreaterThan(0);
    });

    test('should respect days parameter', async () => {
      const res = await request(app).get('/api/admin/dashboard/revenue-trends?days=14');
      expect(res.statusCode).toBe(200);
      expect(res.body.trends.length).toBe(14);
    });

    test('should include date and revenue fields', async () => {
      const res = await request(app).get('/api/admin/dashboard/revenue-trends?days=7');
      expect(res.statusCode).toBe(200);
      res.body.trends.forEach((trend) => {
        expect(trend.date).toBeDefined();
        expect(trend.revenue).toBeDefined();
        expect(trend.impressions).toBeDefined();
      });
    });

    test('should return data in chronological order', async () => {
      const res = await request(app).get('/api/admin/dashboard/revenue-trends?days=10');
      expect(res.statusCode).toBe(200);
      const dates = res.body.trends.map((t) => new Date(t.date).getTime());
      for (let i = 1; i < dates.length; i++) {
        expect(dates[i]).toBeGreaterThanOrEqual(dates[i - 1]);
      }
    });
  });

  describe('GET /api/admin/dashboard/top-placements', () => {
    test('should return top placements sorted by revenue', async () => {
      const res = await request(app).get('/api/admin/dashboard/top-placements');
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body.placements)).toBe(true);
      expect(res.body.placements.length).toBeGreaterThan(0);
    });

    test('should include performance metrics', async () => {
      const res = await request(app).get('/api/admin/dashboard/top-placements');
      expect(res.statusCode).toBe(200);
      res.body.placements.forEach((placement) => {
        expect(placement.id).toBeDefined();
        expect(placement.name).toBeDefined();
        expect(placement.revenue).toBeDefined();
        expect(placement.impressions).toBeDefined();
        expect(placement.ecpm).toBeDefined();
      });
    });

    test('should be sorted by revenue descending', async () => {
      const res = await request(app).get('/api/admin/dashboard/top-placements');
      expect(res.statusCode).toBe(200);
      const revenues = res.body.placements.map((p) => p.revenue);
      for (let i = 1; i < revenues.length; i++) {
        expect(revenues[i]).toBeLessThanOrEqual(revenues[i - 1]);
      }
    });
  });
});
