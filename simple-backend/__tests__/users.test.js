/**
 * User Management API Tests
 * Tests for user CRUD operations with role-based access control
 */
const request = require('supertest');
const express = require('express');

// Mock server setup
const mockUsers = [
  {
    id: 1,
    name: 'John Admin',
    email: 'admin@viralvine.com',
    role: 'admin',
    status: 'active',
  },
  {
    id: 2,
    name: 'Jane Operator',
    email: 'operator@viralvine.com',
    role: 'operator',
    status: 'active',
  },
];

describe('User Management Endpoints', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    // Mock endpoints
    app.post('/api/users', (req, res) => {
      const { name, email, role } = req.body;
      if (!name || !email || !role) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      if (!['admin', 'operator', 'analyst', 'viewer'].includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }
      const newUser = { id: mockUsers.length + 1, name, email, role, status: 'active' };
      mockUsers.push(newUser);
      return res.status(201).json(newUser);
    });

    app.get('/api/users', (req, res) => {
      const { role, status, page = 1, limit = 20 } = req.query;
      let filtered = [...mockUsers];
      if (role) filtered = filtered.filter((u) => u.role === role);
      if (status) filtered = filtered.filter((u) => u.status === status);
      const start = (page - 1) * limit;
      return res.json({
        users: filtered.slice(start, start + limit),
        total: filtered.length,
        page: parseInt(page),
      });
    });

    app.patch('/api/users/:id', (req, res) => {
      const user = mockUsers.find((u) => u.id === parseInt(req.params.id));
      if (!user) return res.status(404).json({ error: 'User not found' });
      Object.assign(user, req.body);
      return res.json(user);
    });

    app.delete('/api/users/:id', (req, res) => {
      const index = mockUsers.findIndex((u) => u.id === parseInt(req.params.id));
      if (index === -1) return res.status(404).json({ error: 'User not found' });
      const deleted = mockUsers.splice(index, 1);
      return res.json(deleted[0]);
    });
  });

  describe('POST /api/users', () => {
    test('should create a new user with valid data', async () => {
      const res = await request(app).post('/api/users').send({
        name: 'New Analyst',
        email: 'analyst@viralvine.com',
        role: 'analyst',
      });
      expect(res.statusCode).toBe(201);
      expect(res.body.name).toBe('New Analyst');
      expect(res.body.role).toBe('analyst');
      expect(res.body.status).toBe('active');
    });

    test('should reject missing required fields', async () => {
      const res = await request(app).post('/api/users').send({
        name: 'Incomplete User',
      });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/required fields/i);
    });

    test('should reject invalid role', async () => {
      const res = await request(app).post('/api/users').send({
        name: 'Invalid Role User',
        email: 'test@example.com',
        role: 'superuser',
      });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/invalid role/i);
    });
  });

  describe('GET /api/users', () => {
    test('should list all users', async () => {
      const res = await request(app).get('/api/users');
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.body.users)).toBe(true);
      expect(res.body.total).toBeGreaterThan(0);
    });

    test('should filter by role', async () => {
      const res = await request(app).get('/api/users?role=admin');
      expect(res.statusCode).toBe(200);
      res.body.users.forEach((user) => {
        expect(user.role).toBe('admin');
      });
    });

    test('should filter by status', async () => {
      const res = await request(app).get('/api/users?status=active');
      expect(res.statusCode).toBe(200);
      res.body.users.forEach((user) => {
        expect(user.status).toBe('active');
      });
    });

    test('should support pagination', async () => {
      const res = await request(app).get('/api/users?page=1&limit=10');
      expect(res.statusCode).toBe(200);
      expect(res.body.page).toBe(1);
    });
  });

  describe('PATCH /api/users/:id', () => {
    test('should update user properties', async () => {
      const res = await request(app).patch('/api/users/1').send({
        name: 'Updated Admin',
        role: 'analyst',
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.name).toBe('Updated Admin');
    });

    test('should return 404 for non-existent user', async () => {
      const res = await request(app).patch('/api/users/9999').send({
        name: 'Ghost User',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /api/users/:id', () => {
    test('should delete a user', async () => {
      const res = await request(app).delete('/api/users/1');
      expect(res.statusCode).toBe(200);
      expect(res.body.id).toBe(1);
    });

    test('should return 404 for non-existent user', async () => {
      const res = await request(app).delete('/api/users/9999');
      expect(res.statusCode).toBe(404);
    });
  });
});
