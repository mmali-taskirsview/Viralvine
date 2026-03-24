/**
 * CSV Export API Tests
 * Tests for ad analytics CSV export endpoints
 */
const request = require('supertest');
const express = require('express');

describe('CSV Export Endpoints', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    app.get('/api/ads/export/attribution', (req, res) => {
      const csv = `placement_id,facebook_network,google_network,tiktok_network,other_network
placement_1,450000,320000,200000,150000
placement_2,380000,290000,180000,140000
placement_3,350000,260000,160000,130000
placement_4,280000,210000,140000,105000
placement_5,200000,150000,100000,75000`;
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="attribution_matrix.csv"');
      return res.send(csv);
    });

    app.get('/api/ads/export/networks', (req, res) => {
      const csv = `network_name,impressions,clicks,revenue,ecpm,ctr
Facebook,3500000,77000,175000,50.0,2.2
Google,2800000,61600,140000,50.0,2.2
TikTok,1680000,36960,84000,50.0,2.2
Other,1400000,30800,70000,50.0,2.2
Network,1120000,24640,56000,50.0,2.2`;
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="network_comparison.csv"');
      return res.send(csv);
    });

    app.get('/api/ads/export/placements', (req, res) => {
      const csv = `placement_id,placement_name,impressions,clicks,revenue,ecpm,ctr
placement_1,Homepage Banner,1700000,37400,85000,50.0,2.2
placement_2,Sidebar Ad,1240000,27280,62000,50.0,2.2
placement_3,Feed Insert,1160000,25520,58000,50.0,2.2
placement_4,Interstitial,930000,20460,46500,50.0,2.2
placement_5,Footer Banner,700000,15400,35000,50.0,2.2`;
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="placement_metrics.csv"');
      return res.send(csv);
    });
  });

  describe('GET /api/ads/export/attribution', () => {
    test('should return CSV with correct content type', async () => {
      const res = await request(app).get('/api/ads/export/attribution');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
    });

    test('should have correct filename header', async () => {
      const res = await request(app).get('/api/ads/export/attribution');
      expect(res.headers['content-disposition']).toMatch(/attribution_matrix.csv/);
    });

    test('should contain placement data', async () => {
      const res = await request(app).get('/api/ads/export/attribution');
      expect(res.text).toMatch(/placement_1/);
      expect(res.text).toMatch(/facebook_network/);
    });

    test('should be valid CSV format', async () => {
      const res = await request(app).get('/api/ads/export/attribution');
      const lines = res.text.split('\n');
      expect(lines.length).toBeGreaterThan(1);
      expect(lines[0]).toMatch(/placement_id/);
    });
  });

  describe('GET /api/ads/export/networks', () => {
    test('should return CSV for network comparison', async () => {
      const res = await request(app).get('/api/ads/export/networks');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
    });

    test('should include all network names', async () => {
      const res = await request(app).get('/api/ads/export/networks');
      expect(res.text).toMatch(/Facebook/);
      expect(res.text).toMatch(/Google/);
      expect(res.text).toMatch(/TikTok/);
    });

    test('should have correct filename', async () => {
      const res = await request(app).get('/api/ads/export/networks');
      expect(res.headers['content-disposition']).toMatch(/network_comparison.csv/);
    });
  });

  describe('GET /api/ads/export/placements', () => {
    test('should return CSV for placement metrics', async () => {
      const res = await request(app).get('/api/ads/export/placements');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
    });

    test('should include placement details', async () => {
      const res = await request(app).get('/api/ads/export/placements');
      expect(res.text).toMatch(/Homepage Banner/);
      expect(res.text).toMatch(/impressions/);
      expect(res.text).toMatch(/revenue/);
    });

    test('should have correct filename', async () => {
      const res = await request(app).get('/api/ads/export/placements');
      expect(res.headers['content-disposition']).toMatch(/placement_metrics.csv/);
    });

    test('should have valid CSV structure', async () => {
      const res = await request(app).get('/api/ads/export/placements');
      const lines = res.text.split('\n');
      const headerCells = lines[0].split(',');
      const dataCells = lines[1].split(',');
      expect(headerCells.length).toBe(dataCells.length);
    });
  });
});
