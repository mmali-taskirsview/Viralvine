/**
 * Ad Events API Tests
 * Tests for ad event recording and management
 */
const request = require('supertest');
const express = require('express');

describe('Ad Events API Tests', () => {
  let app;
  let recordedEvents = [];

  beforeAll(() => {
    app = express();
    app.use(express.json());

    app.post('/api/ads/events', (req, res) => {
      const { placement_id, event, revenue, network } = req.body;

      if (!placement_id || !event) {
        return res.status(400).json({ error: 'Missing placement_id or event' });
      }

      if (!['impression', 'click', 'reward'].includes(event)) {
        return res.status(400).json({ error: 'Invalid event type' });
      }

      const validNetworks = ['facebook', 'google', 'tiktok', 'other'];
      if (network && !validNetworks.includes(network)) {
        return res.status(400).json({ error: 'Invalid network' });
      }

      const recordedEvent = {
        id: recordedEvents.length + 1,
        placement_id,
        event,
        revenue: revenue || 0,
        network: network || 'other',
        timestamp: new Date(),
      };

      recordedEvents.push(recordedEvent);
      return res.status(201).json(recordedEvent);
    });

    app.get('/api/ads/stats/placements', (req, res) => {
      const { days = 30 } = req.query;
      return res.json({
        placements: [
          { placement_id: 'placement_1', revenue: 85000, impressions: 1700000, ctr: 0.022 },
          { placement_id: 'placement_2', revenue: 62000, impressions: 1240000, ctr: 0.022 },
          { placement_id: 'placement_3', revenue: 58000, impressions: 1160000, ctr: 0.022 },
        ],
        days_analyzed: parseInt(days),
      });
    });
  });

  describe('POST /api/ads/events', () => {
    test('should record impression event successfully', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_1',
        event: 'impression',
        network: 'facebook',
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.event).toBe('impression');
      expect(res.body.placement_id).toBe('placement_1');
    });

    test('should record click event with revenue', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_2',
        event: 'click',
        revenue: 0.25,
        network: 'google',
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.event).toBe('click');
      expect(res.body.revenue).toBe(0.25);
    });

    test('should record reward event', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_3',
        event: 'reward',
        revenue: 1.0,
        network: 'tiktok',
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.event).toBe('reward');
    });

    test('should reject invalid event types', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_1',
        event: 'invalid_event',
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/invalid event type/i);
    });

    test('should reject invalid networks', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_1',
        event: 'impression',
        network: 'invalid_network',
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/invalid network/i);
    });

    test('should reject missing placement_id', async () => {
      const res = await request(app).post('/api/ads/events').send({
        event: 'impression',
      });

      expect(res.statusCode).toBe(400);
    });

    test('should set default network to "other"', async () => {
      const res = await request(app).post('/api/ads/events').send({
        placement_id: 'placement_1',
        event: 'impression',
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.network).toBe('other');
    });
  });

  describe('GET /api/ads/stats/placements', () => {
    test('should return placement statistics', async () => {
      const res = await request(app).get('/api/ads/stats/placements');
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body.placements)).toBe(true);
    });

    test('should include performance metrics', async () => {
      const res = await request(app).get('/api/ads/stats/placements');
      expect(res.statusCode).toBe(200);
      res.body.placements.forEach((placement) => {
        expect(placement.placement_id).toBeDefined();
        expect(placement.revenue).toBeDefined();
        expect(placement.impressions).toBeDefined();
        expect(placement.ctr).toBeDefined();
      });
    });

    test('should respect days parameter', async () => {
      const res = await request(app).get('/api/ads/stats/placements?days=14');
      expect(res.statusCode).toBe(200);
      expect(res.body.days_analyzed).toBe(14);
    });
  });
});
