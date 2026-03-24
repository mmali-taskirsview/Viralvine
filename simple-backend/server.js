// Simple Express.js backend for Bangladesh Facebook Post Collection Platform
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const JWT_EXPIRY = process.env.JWT_EXPIRY || '24h';

// Mock user database (in production, use the actual users table)
const mockUsers = {
  'admin@viralvine.com': {
    id: 1,
    email: 'admin@viralvine.com',
    passwordHash: '$2a$10$example', // bcrypt hash of 'admin123'
    role: 'admin',
    name: 'Admin User',
  },
  'operator@viralvine.com': {
    id: 2,
    email: 'operator@viralvine.com',
    passwordHash: '$2a$10$example',
    role: 'operator',
    name: 'Operator User',
  },
};

// JWT Middleware to verify tokens
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'No authorization header' });
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Invalid token format' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Role-based access control middleware
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
};

const adConfig = {
  mediation: 'open_mediation',
  providers: [
    { id: 'admob', name: 'AdMob', priority: 1 },
    { id: 'meta', name: 'Meta Audience Network', priority: 2 },
    { id: 'applovin', name: 'AppLovin', priority: 3 },
    { id: 'unity', name: 'Unity Ads', priority: 4 }
  ],
  placements: [
    { id: 'banner_home', format: 'banner', status: 'enabled' },
    { id: 'native_feed', format: 'native', status: 'enabled' },
    { id: 'banner_submit', format: 'banner', status: 'enabled' },
    { id: 'banner_admin', format: 'banner', status: 'enabled' },
    { id: 'banner_admin_login', format: 'banner', status: 'enabled' },
    { id: 'interstitial_break', format: 'interstitial', status: 'enabled' },
    { id: 'rewarded_bonus', format: 'rewarded', status: 'enabled' },
    { id: 'app_open', format: 'app_open', status: 'enabled' }
  ]
};


// Middleware
app.use(cors());
app.use(express.json());

// Database connection
const pool = new Pool({
  user: process.env.DB_USER || 'postgres',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'viralvine',
  password: process.env.DB_PASSWORD || 'postgres',
  port: process.env.DB_PORT || 5432,
});

// Test database connection
pool.connect((err, client, release) => {
  if (err) {
    console.error('Database connection error:', err);
  } else {
    console.log('Database connected successfully');
    release();
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'bangladesh-facebook-collector',
    timestamp: new Date().toISOString()
  });
});

// ============ AUTHENTICATION ENDPOINTS ============

// POST /api/auth/login - Authenticate user and return JWT
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    // In production, fetch user from database
    // For demo purposes, use mock users
    const user = mockUsers[email];
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // In production, use bcrypt.compare(password, user.passwordHash)
    // For demo, do simple comparison (NOT SECURE - demo only)
    const isValidPassword = password === 'password123';
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    const refreshToken = jwt.sign(
      { id: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/auth/refresh - Refresh JWT token
app.post('/api/auth/refresh', (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token required' });
    }

    const decoded = jwt.verify(refreshToken, JWT_SECRET);
    
    // Generate new access token
    const token = jwt.sign(
      { id: decoded.id, email: decoded.email },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    return res.json({ success: true, token });
  } catch (error) {
    return res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// POST /api/auth/logout - Logout (client-side token removal)
app.post('/api/auth/logout', verifyToken, (req, res) => {
  // In production, could blacklist the token in cache/database
  return res.json({ success: true, message: 'Logged out successfully' });
});

// GET /api/auth/verify - Verify current token
app.get('/api/auth/verify', verifyToken, (req, res) => {
  return res.json({
    success: true,
    user: req.user,
  });
});

// Get all reports (public endpoint)
app.get('/api/reports', async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM reports WHERE status = 'approved' ORDER BY submitted_at DESC LIMIT 50"
    );
    res.json({
      success: true,
      data: result.rows
    });
  } catch (error) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Failed to fetch reports' 
    });
  }
});

// Get bulletins (public endpoint)
app.get('/api/bulletins', async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM bulletins WHERE status = 'published' ORDER BY submitted_at DESC LIMIT 50"
    );
    res.json({
      success: true,
      data: result.rows
    });
  } catch (error) {
    console.error('Error fetching bulletins:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Failed to fetch bulletins' 
    });
  }
});

// Submit a new report
app.post('/api/reports', async (req, res) => {
  const { division, district, upazila, title, details, category } = req.body;
  
  if (!division || !district || !title || !details || !category) {
    return res.status(400).json({ 
      success: false, 
      message: 'Missing required fields' 
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO reports 
       (division, district, upazila, title, details, category, status, submitted_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW())
       RETURNING *`,
      [division, district, upazila || null, title, details, category]
    );
    
    res.json({
      success: true,
      message: 'Report submitted for moderation',
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Error submitting report:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Failed to submit report' 
    });
  }
});

// Get statistics
app.get('/api/stats', async (req, res) => {
  try {
    const reportsCount = await pool.query(
      "SELECT COUNT(*) as count FROM reports WHERE status = 'approved'"
    );
    
    const bulletinsCount = await pool.query(
      "SELECT COUNT(*) as count FROM bulletins WHERE status = 'published'"
    );
    
    const pendingCount = await pool.query(
      "SELECT COUNT(*) as count FROM reports WHERE status = 'pending'"
    );
    
    res.json({
      success: true,
      data: {
        totalReports: parseInt(reportsCount.rows[0].count),
        totalBulletins: parseInt(bulletinsCount.rows[0].count),
        pendingReports: parseInt(pendingCount.rows[0].count)
      }
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Failed to fetch statistics' 
    });
  }
});

// Bangladesh divisions and districts data
app.get('/api/locations', (req, res) => {
  const bangladeshData = {
    divisions: [
      { id: 'dhaka', name: 'ঢাকা', districts: ['ঢাকা', 'গাজীপুর', 'নারায়ণগঞ্জ', 'মানিকগঞ্জ', 'মুন্সীগঞ্জ', 'নারসিংদী', 'নরসিংদী', 'ফরিদপুর', 'গোপালগঞ্জ', 'মাদারীপুর', 'শরীয়তপুর', 'রাজবাড়ী', 'মাদারীপুর', 'গোপালগঞ্জ', 'শরীয়তপুর'] },
      { id: 'chattogram', name: 'চট্টগ্রাম', districts: ['চট্টগ্রাম', 'কক্সবাজার', 'রাঙ্গামাটি', 'বান্দরবান', 'খাগড়াছড়ি', 'রাঙ্গামাটি', 'বান্দরবান', 'চট্টগ্রাম সিটি'] },
      { id: 'rajshahi', name: 'রাজশাহী', districts: ['রাজশাহী', 'নাটোর', 'নওগাঁ', 'নওগাঁ', 'চাঁপাইনবাবগঞ্জ', 'নওগাঁ', 'নওগাঁ', 'নওগাঁ'] },
      { id: 'khulna', name: 'খুলনা', districts: ['খুলনা', 'সাতক্ষীরা', 'বাগেরহাট', 'খুলনা', 'যশোর', 'ঝিনাইদহ', 'মাগুরা', 'নড়াইল', 'চুয়াডাঙ্গা', 'মেহেরপুর', 'কুষ্টিয়া', 'চুয়াডাঙ্গা'] },
      { id: 'barisal', name: 'বরিশাল', districts: ['বরিশাল', 'পটুয়াখালী', 'ভোলা', 'পিরোজপুর', 'বরগুনা', 'ঝালকাঠি', 'পিরোজপুর'] },
      { id: 'sylhet', name: 'সিলেট', districts: ['সিলেট', 'সুনামগঞ্জ', 'মৌলভীবাজার', 'হবিগঞ্জ', 'সুনামগঞ্জ'] },
      { id: 'rangpur', name: 'রংপুর', districts: ['রংপুর', 'দিনাজপুর', 'নীলফামারী', 'গাইবান্ধা', 'লালমনিরহাট', 'কুড়িগ্রাম', 'ঠাকুরগাঁও', 'পঞ্চগড়'] },
      { id: 'mymensingh', name: 'ময়মনসিংহ', districts: ['ময়মনসিংহ', 'নেত্রকোণা', 'জামালপুর', 'শেরপুর'] }
    ]
  };
  
  res.json({ success: true, data: bangladeshData });
});

function calculateEcpm(stats) {
  if (!stats.impressions) return 0;
  return Math.round((stats.revenue / stats.impressions) * 1000 * 100) / 100;
}

function parseNumber(value) {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// CSV Export Helper
function convertToCSV(data, headers) {
  if (!data || data.length === 0) {
    return headers.join(',');
  }

  const rows = [headers];
  for (const row of data) {
    const values = headers.map((header) => {
      const value = row[header];
      if (value === null || value === undefined) return '';
      if (typeof value === 'string' && (value.includes(',') || value.includes('"') || value.includes('\n'))) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    });
    rows.push(values.join(','));
  }

  return rows.join('\n');
}

// Set CSV response headers
function sendCSV(res, filename, csvContent) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(csvContent);
}

app.get('/api/ads/config', (req, res) => {
  res.json({ success: true, data: { ...adConfig, generated_at: new Date().toISOString() } });
});

app.post('/api/ads/events', (req, res) => {
  const { placementId, event, revenue, network } = req.body || {};
  const allowedEvents = ['impression', 'click', 'reward', 'app_open'];
  const allowedNetworks = ['admob', 'meta', 'applovin', 'unity'];

  if (!placementId || !event || !allowedEvents.includes(event)) {
    return res.status(400).json({ success: false, message: 'Invalid ad event payload' });
  }

  const safeRevenue = typeof revenue === 'number' && Number.isFinite(revenue) ? revenue : 0;
  const safeNetwork = allowedNetworks.includes(network) ? network : 'admob';

  pool.query(
    'INSERT INTO ad_events (placement_id, event, revenue, network) VALUES ($1, $2, $3, $4)',
    [placementId, event, safeRevenue, safeNetwork]
  )
    .then(() => {
      res.json({ success: true });
    })
    .catch((error) => {
      console.error('Error saving ad event:', error);
      res.status(500).json({ success: false, message: 'Failed to store ad event' });
    });
});

app.get('/api/ads/stats', async (req, res) => {
  try {
    const totalsResult = await pool.query(
      `SELECT
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events`
    );

    const placementsResult = await pool.query(
      `SELECT
        placement_id,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       GROUP BY placement_id
       ORDER BY placement_id`
    );

    const totalsRow = totalsResult.rows[0] || {};
    const totals = {
      impressions: parseNumber(totalsRow.impressions),
      clicks: parseNumber(totalsRow.clicks),
      rewards: parseNumber(totalsRow.rewards),
      revenue: parseNumber(totalsRow.revenue)
    };

    const placements = placementsResult.rows.map((row) => {
      const stats = {
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      };
      return {
        id: row.placement_id,
        ...stats,
        ecpm: calculateEcpm(stats)
      };
    });

    res.json({
      success: true,
      data: {
        totals: { ...totals, ecpm: calculateEcpm(totals) },
        placements
      }
    });
  } catch (error) {
    console.error('Error fetching ad stats:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch ad stats' });
  }
});

app.get('/api/ads/trends', async (req, res) => {
  const daysRaw = parseInt(String(req.query?.days || '14'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;

  try {
    const trendsResult = await pool.query(
      `SELECT
        date_trunc('day', created_at) AS day,
        placement_id,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY day, placement_id
       ORDER BY day ASC, placement_id ASC`,
      [days]
    );

    // Get network-level trends
    const networkTrendsResult = await pool.query(
      `SELECT
        date_trunc('day', created_at) AS day,
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY day, network
       ORDER BY day ASC, network ASC`,
      [days]
    );

    // Get network summary stats
    const networkStatsResult = await pool.query(
      `SELECT
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue,
        COALESCE(SUM(revenue), 0) / NULLIF(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0) * 1000 AS ecpm
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY network
       ORDER BY ecpm DESC NULLS LAST`,
      [days]
    );

    const placementMap = new Map();
    for (const row of trendsResult.rows) {
      const placementId = row.placement_id;
      if (!placementMap.has(placementId)) {
        placementMap.set(placementId, []);
      }

      const stats = {
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      };

      placementMap.get(placementId).push({
        day: new Date(row.day).toISOString().slice(0, 10),
        ...stats,
        ecpm: calculateEcpm(stats)
      });
    }

    const placements = Array.from(placementMap.entries()).map(([id, series]) => ({
      id,
      series
    }));

    // Parse network trends
    const networkTrendsMap = new Map();
    for (const row of networkTrendsResult.rows) {
      const network = row.network;
      if (!networkTrendsMap.has(network)) {
        networkTrendsMap.set(network, []);
      }

      const stats = {
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      };

      networkTrendsMap.get(network).push({
        day: new Date(row.day).toISOString().slice(0, 10),
        ...stats,
        ecpm: calculateEcpm(stats)
      });
    }

    const networkTrends = Array.from(networkTrendsMap.entries()).map(([name, series]) => ({
      name,
      series
    }));

    // Parse network stats
    const networkStats = networkStatsResult.rows.map((row) => ({
      network: row.network,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue),
      ecpm: parseNumber(row.ecpm)
    }));

    res.json({
      success: true,
      data: {
        days,
        placements,
        networkTrends,
        networkStats
      }
    });
  } catch (error) {
    console.error('Error fetching ad trends:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch ad trends' });
  }
});

// Revenue attribution by placement × network
app.get('/api/ads/attribution', async (req, res) => {
  const daysRaw = parseInt(String(req.query?.days || '14'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;

  try {
    // Get all placement × network combinations with revenue
    const attributionResult = await pool.query(
      `SELECT
        placement_id,
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY placement_id, network
       ORDER BY revenue DESC, placement_id ASC, network ASC`,
      [days]
    );

    // Get total by placement
    const placementTotalResult = await pool.query(
      `SELECT
        placement_id,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY placement_id
       ORDER BY revenue DESC`,
      [days]
    );

    // Get total by network
    const networkTotalResult = await pool.query(
      `SELECT
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY network
       ORDER BY revenue DESC`,
      [days]
    );

    // Get grand totals
    const grandTotalResult = await pool.query(
      `SELECT
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')`,
      [days]
    );

    const attributionMatrix = attributionResult.rows.map((row) => ({
      placement_id: row.placement_id,
      network: row.network,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue),
      ecpm: calculateEcpm({
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      })
    }));

    const placementTotals = placementTotalResult.rows.map((row) => ({
      placement_id: row.placement_id,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue),
      ecpm: calculateEcpm({
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      })
    }));

    const networkTotals = networkTotalResult.rows.map((row) => ({
      network: row.network,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue),
      ecpm: calculateEcpm({
        impressions: parseNumber(row.impressions),
        clicks: parseNumber(row.clicks),
        rewards: parseNumber(row.rewards),
        revenue: parseNumber(row.revenue)
      })
    }));

    const grandTotalRow = grandTotalResult.rows[0] || {};
    const grandTotal = {
      impressions: parseNumber(grandTotalRow.impressions),
      clicks: parseNumber(grandTotalRow.clicks),
      rewards: parseNumber(grandTotalRow.rewards),
      revenue: parseNumber(grandTotalRow.revenue),
      ecpm: calculateEcpm({
        impressions: parseNumber(grandTotalRow.impressions),
        clicks: parseNumber(grandTotalRow.clicks),
        rewards: parseNumber(grandTotalRow.rewards),
        revenue: parseNumber(grandTotalRow.revenue)
      })
    };

    res.json({
      success: true,
      data: {
        days,
        matrix: attributionMatrix,
        placementTotals,
        networkTotals,
        grandTotal
      }
    });
  } catch (error) {
    console.error('Error fetching ad attribution:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch ad attribution' });
  }
});

// Meta Audience Network postback webhook
app.post('/api/ads/meta-postback', async (req, res) => {
  try {
    const { placement_id, event, revenue_micros } = req.body;
    const revenueUSD = revenue_micros ? revenue_micros / 1_000_000 : 0;

    await pool.query(
      'INSERT INTO ad_events (placement_id, event, revenue, network) VALUES ($1, $2, $3, $4)',
      [placement_id, event || 'impression', revenueUSD, 'meta']
    );

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Meta postback error:', error);
    res.status(500).json({ error: 'Failed to process postback' });
  }
});

// AppLovin postback webhook
app.post('/api/ads/applovin-webhook', async (req, res) => {
  try {
    const { ad_unit_id, event_type, revenue_cents } = req.body;
    const revenueUSD = revenue_cents ? revenue_cents / 100 : 0;

    await pool.query(
      'INSERT INTO ad_events (placement_id, event, revenue, network) VALUES ($1, $2, $3, $4)',
      [ad_unit_id, event_type || 'impression', revenueUSD, 'applovin']
    );

    res.json({ status: 'processed' });
  } catch (error) {
    console.error('AppLovin webhook error:', error);
    res.status(500).json({ error: 'Failed to process webhook' });
  }
});

// Unity Ads postback webhook
app.post('/api/ads/unity-postback', async (req, res) => {
  try {
    const { placement_id, event, revenue } = req.body;
    const revenueUSD = typeof revenue === 'number' ? revenue : 0;

    await pool.query(
      'INSERT INTO ad_events (placement_id, event, revenue, network) VALUES ($1, $2, $3, $4)',
      [placement_id, event || 'impression', revenueUSD, 'unity']
    );

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Unity postback error:', error);
    res.status(500).json({ error: 'Failed to process postback' });
  }
});

// CSV Export: Attribution Matrix (Placement × Network)
app.get('/api/ads/export/attribution', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const daysRaw = parseInt(String(req.query?.days || '14'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;

  try {
    const result = await pool.query(
      `SELECT
        placement_id,
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue,
        COUNT(*) as events
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY placement_id, network
       ORDER BY revenue DESC`,
      [days]
    );

    const data = result.rows.map((row) => ({
      placement_id: row.placement_id,
      network: row.network,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue).toFixed(2),
      ecpm: (parseNumber(row.revenue) / Math.max(parseNumber(row.impressions), 1) * 1000).toFixed(3),
      events: parseNumber(row.events)
    }));

    const headers = ['placement_id', 'network', 'impressions', 'clicks', 'rewards', 'revenue', 'ecpm', 'events'];
    const csv = convertToCSV(data, headers);
    const filename = `attribution-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
    
    sendCSV(res, filename, csv);
  } catch (error) {
    console.error('Error exporting attribution:', error);
    res.status(500).json({ success: false, message: 'Failed to export attribution data' });
  }
});

// CSV Export: Network Comparison
app.get('/api/ads/export/networks', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const daysRaw = parseInt(String(req.query?.days || '14'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;

  try {
    const result = await pool.query(
      `SELECT
        network,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue,
        COUNT(*) as events
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY network
       ORDER BY revenue DESC`,
      [days]
    );

    const data = result.rows.map((row) => ({
      network: row.network,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue).toFixed(2),
      ecpm: (parseNumber(row.revenue) / Math.max(parseNumber(row.impressions), 1) * 1000).toFixed(3),
      events: parseNumber(row.events),
      ctr: ((parseNumber(row.clicks) / Math.max(parseNumber(row.impressions), 1)) * 100).toFixed(2),
      revenue_per_event: (parseNumber(row.revenue) / Math.max(parseNumber(row.events), 1)).toFixed(4)
    }));

    const headers = ['network', 'impressions', 'clicks', 'ctr', 'rewards', 'revenue', 'ecpm', 'revenue_per_event', 'events'];
    const csv = convertToCSV(data, headers);
    const filename = `networks-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
    
    sendCSV(res, filename, csv);
  } catch (error) {
    console.error('Error exporting networks:', error);
    res.status(500).json({ success: false, message: 'Failed to export network data' });
  }
});

// CSV Export: Placement Comparison
app.get('/api/ads/export/placements', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const daysRaw = parseInt(String(req.query?.days || '14'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;

  try {
    const result = await pool.query(
      `SELECT
        placement_id,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) AS rewards,
        COALESCE(SUM(revenue), 0) AS revenue,
        COUNT(*) as events
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY placement_id
       ORDER BY revenue DESC`,
      [days]
    );

    const data = result.rows.map((row) => ({
      placement_id: row.placement_id,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      rewards: parseNumber(row.rewards),
      revenue: parseNumber(row.revenue).toFixed(2),
      ecpm: (parseNumber(row.revenue) / Math.max(parseNumber(row.impressions), 1) * 1000).toFixed(3),
      events: parseNumber(row.events),
      ctr: ((parseNumber(row.clicks) / Math.max(parseNumber(row.impressions), 1)) * 100).toFixed(2),
      reward_rate: ((parseNumber(row.rewards) / Math.max(parseNumber(row.impressions), 1)) * 100).toFixed(2)
    }));

    const headers = ['placement_id', 'impressions', 'clicks', 'ctr', 'rewards', 'reward_rate', 'revenue', 'ecpm', 'events'];
    const csv = convertToCSV(data, headers);
    const filename = `placements-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
    
    sendCSV(res, filename, csv);
  } catch (error) {
    console.error('Error exporting placements:', error);
    res.status(500).json({ success: false, message: 'Failed to export placement data' });
  }
});

// ============================================
// USER MANAGEMENT ENDPOINTS
// ============================================

// Create user (admin endpoint)
app.post('/api/users', verifyToken, requireRole(['admin']), async (req, res) => {
  const { name, email, role, status } = req.body;
  
  if (!name || !email || !role) {
    return res.status(400).json({ success: false, message: 'Missing required fields: name, email, role' });
  }

  try {
    const validRoles = ['admin', 'operator', 'analyst', 'viewer'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ success: false, message: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
    }

    const result = await pool.query(
      `INSERT INTO users (name, email, role, status, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING id, name, email, role, status, created_at`,
      [name, email, role, status || 'active']
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error creating user:', error);
    const message = error.code === '23505' ? 'User with this email already exists' : 'Failed to create user';
    res.status(500).json({ success: false, message });
  }
});

// Get all users
app.get('/api/users', verifyToken, requireRole(['admin', 'operator']), async (req, res) => {
  const { role, status, limit = 50, offset = 0 } = req.query;

  try {
    let query = 'SELECT id, name, email, role, status, created_at, last_login FROM users WHERE 1=1';
    const params = [];

    if (role) {
      query += ` AND role = $${params.length + 1}`;
      params.push(role);
    }
    if (status) {
      query += ` AND status = $${params.length + 1}`;
      params.push(status);
    }

    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await pool.query(query, params);
    const countResult = await pool.query(`SELECT COUNT(*) as total FROM users WHERE 1=1${role ? ` AND role = '${role}'` : ''}${status ? ` AND status = '${status}'` : ''}`);

    res.json({ 
      success: true, 
      data: result.rows,
      pagination: {
        total: parseInt(countResult.rows[0].total),
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch users' });
  }
});

// Get user by ID
app.get('/api/users/:id', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      'SELECT id, name, email, role, status, created_at, last_login FROM users WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error fetching user:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch user' });
  }
});

// Update user
app.patch('/api/users/:id', verifyToken, requireRole(['admin']), async (req, res) => {
  const { id } = req.params;
  const { name, role, status } = req.body;

  try {
    const updates = [];
    const params = [];
    let paramCount = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramCount++}`);
      params.push(name);
    }
    if (role !== undefined) {
      updates.push(`role = $${paramCount++}`);
      params.push(role);
    }
    if (status !== undefined) {
      updates.push(`status = $${paramCount++}`);
      params.push(status);
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: 'No fields to update' });
    }

    params.push(id);
    const result = await pool.query(
      `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${paramCount} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({ success: false, message: 'Failed to update user' });
  }
});

// Delete user
app.delete('/api/users/:id', verifyToken, requireRole(['admin']), async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ success: false, message: 'Failed to delete user' });
  }
});

// ============================================
// CAMPAIGN MANAGEMENT ENDPOINTS
// ============================================

// Create campaign
app.post('/api/campaigns', verifyToken, requireRole(['admin', 'operator']), async (req, res) => {
  const { name, description, start_date, end_date, budget, status, placements } = req.body;

  if (!name || !start_date || !end_date || !budget) {
    return res.status(400).json({ success: false, message: 'Missing required fields' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO campaigns (name, description, start_date, end_date, budget, status, placements, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING id, name, description, start_date, end_date, budget, status, placements, created_at`,
      [name, description || null, start_date, end_date, budget, status || 'planned', JSON.stringify(placements || [])]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error creating campaign:', error);
    res.status(500).json({ success: false, message: 'Failed to create campaign' });
  }
});

// Get campaigns with filtering
app.get('/api/campaigns', verifyToken, async (req, res) => {
  const { status, limit = 50, offset = 0 } = req.query;

  try {
    let query = 'SELECT id, name, description, start_date, end_date, budget, status, placements, created_at FROM campaigns WHERE 1=1';
    const params = [];

    if (status) {
      query += ` AND status = $${params.length + 1}`;
      params.push(status);
    }

    query += ` ORDER BY start_date DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await pool.query(query, params);
    const countResult = await pool.query(`SELECT COUNT(*) as total FROM campaigns${status ? ` WHERE status = '${status}'` : ''}`);

    res.json({
      success: true,
      data: result.rows,
      pagination: {
        total: parseInt(countResult.rows[0].total),
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  } catch (error) {
    console.error('Error fetching campaigns:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch campaigns' });
  }
});

// Get campaign by ID with performance metrics
app.get('/api/campaigns/:id', verifyToken, async (req, res) => {
  const { id } = req.params;

  try {
    const campaignResult = await pool.query(
      'SELECT * FROM campaigns WHERE id = $1',
      [id]
    );

    if (campaignResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }

    const campaign = campaignResult.rows[0];

    // Get performance metrics
    const metricsResult = await pool.query(
      `SELECT
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) as impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) as clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) as rewards,
        COALESCE(SUM(revenue), 0) as revenue
       FROM ad_events
       WHERE created_at >= $1 AND created_at <= $2`,
      [campaign.start_date, campaign.end_date]
    );

    const metrics = metricsResult.rows[0] || {};

    res.json({
      success: true,
      data: {
        ...campaign,
        performance: {
          impressions: parseNumber(metrics.impressions),
          clicks: parseNumber(metrics.clicks),
          rewards: parseNumber(metrics.rewards),
          revenue: parseFloat(metrics.revenue),
          ctr: (parseNumber(metrics.clicks) / Math.max(parseNumber(metrics.impressions), 1) * 100).toFixed(2),
          ecpm: (parseNumber(metrics.revenue) / Math.max(parseNumber(metrics.impressions), 1) * 1000).toFixed(3)
        }
      }
    });
  } catch (error) {
    console.error('Error fetching campaign:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch campaign' });
  }
});

// Update campaign
app.patch('/api/campaigns/:id', verifyToken, requireRole(['admin', 'operator']), async (req, res) => {
  const { id } = req.params;
  const { name, description, end_date, budget, status, placements } = req.body;

  try {
    const updates = [];
    const params = [];
    let paramCount = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramCount++}`);
      params.push(name);
    }
    if (description !== undefined) {
      updates.push(`description = $${paramCount++}`);
      params.push(description);
    }
    if (end_date !== undefined) {
      updates.push(`end_date = $${paramCount++}`);
      params.push(end_date);
    }
    if (budget !== undefined) {
      updates.push(`budget = $${paramCount++}`);
      params.push(budget);
    }
    if (status !== undefined) {
      updates.push(`status = $${paramCount++}`);
      params.push(status);
    }
    if (placements !== undefined) {
      updates.push(`placements = $${paramCount++}`);
      params.push(JSON.stringify(placements));
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: 'No fields to update' });
    }

    params.push(id);
    const result = await pool.query(
      `UPDATE campaigns SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${paramCount} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Campaign not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error updating campaign:', error);
    res.status(500).json({ success: false, message: 'Failed to update campaign' });
  }
});

// ============================================
// ADMIN DASHBOARD ANALYTICS ENDPOINTS
// ============================================

// Get system overview dashboard
app.get('/api/admin/dashboard/overview', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const daysRaw = parseInt(req.query?.days || '30');
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 365) : 30;

  try {
    const result = await pool.query(
      `SELECT
        COUNT(DISTINCT placement_id) as total_placements,
        COUNT(DISTINCT CASE WHEN event IN ('impression', 'app_open') THEN placement_id END) as active_placements,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) as total_impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) as total_clicks,
        SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END) as total_rewards,
        COALESCE(SUM(revenue), 0) as total_revenue,
        COUNT(DISTINCT network) as active_networks,
        COUNT(DISTINCT DATE(created_at)) as active_days
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')`,
      [days]
    );

    const data = result.rows[0] || {};

    res.json({
      success: true,
      timeframe_days: days,
      metrics: {
        total_placements: parseNumber(data.total_placements),
        active_placements: parseNumber(data.active_placements),
        total_impressions: parseNumber(data.total_impressions),
        total_clicks: parseNumber(data.total_clicks),
        total_rewards: parseNumber(data.total_rewards),
        total_revenue: parseFloat(data.total_revenue).toFixed(2),
        active_networks: parseNumber(data.active_networks),
        active_days: parseNumber(data.active_days),
        ctr: ((parseNumber(data.total_clicks) / Math.max(parseNumber(data.total_impressions), 1)) * 100).toFixed(2),
        ecpm: (parseNumber(data.total_revenue) / Math.max(parseNumber(data.total_impressions), 1) * 1000).toFixed(3),
        revenue_per_day: (parseNumber(data.total_revenue) / Math.max(parseNumber(data.active_days), 1)).toFixed(2)
      }
    });
  } catch (error) {
    console.error('Error fetching dashboard overview:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch dashboard overview' });
  }
});

// Get revenue trends (daily breakdown)
app.get('/api/admin/dashboard/revenue-trends', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const daysRaw = parseInt(req.query?.days || '30');
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 365) : 30;

  try {
    const result = await pool.query(
      `SELECT
        DATE(created_at) as date,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) as impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) as clicks,
        COALESCE(SUM(revenue), 0) as revenue
       FROM ad_events
       WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY DATE(created_at)
       ORDER BY date DESC`,
      [days]
    );

    const data = result.rows.map(row => ({
      date: row.date,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      revenue: parseFloat(row.revenue).toFixed(2),
      ecpm: (parseNumber(row.revenue) / Math.max(parseNumber(row.impressions), 1) * 1000).toFixed(3)
    }));

    res.json({ success: true, timeframe_days: days, data });
  } catch (error) {
    console.error('Error fetching revenue trends:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch revenue trends' });
  }
});

// Get top performing placements
app.get('/api/admin/dashboard/top-placements', verifyToken, requireRole(['admin', 'operator', 'analyst']), async (req, res) => {
  const limitRaw = parseInt(req.query?.limit || '10');
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 10;

  try {
    const result = await pool.query(
      `SELECT
        placement_id,
        SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) as impressions,
        SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END) as clicks,
        COALESCE(SUM(revenue), 0) as revenue,
        COUNT(*) as events
       FROM ad_events
       GROUP BY placement_id
       ORDER BY revenue DESC
       LIMIT $1`,
      [limit]
    );

    const data = result.rows.map(row => ({
      placement_id: row.placement_id,
      impressions: parseNumber(row.impressions),
      clicks: parseNumber(row.clicks),
      revenue: parseFloat(row.revenue).toFixed(2),
      ecpm: (parseNumber(row.revenue) / Math.max(parseNumber(row.impressions), 1) * 1000).toFixed(3),
      events: parseNumber(row.events)
    }));

    res.json({ success: true, limit, data });
  } catch (error) {
    console.error('Error fetching top placements:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch top placements' });
  }
});

// Start server
app.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
  console.log('Available endpoints:');
  console.log(`  GET  http://localhost:${port}/health`);
  console.log(`  GET  http://localhost:${port}/api/reports`);
  console.log(`  GET  http://localhost:${port}/api/bulletins`);
  console.log(`  POST http://localhost:${port}/api/reports`);
  console.log(`  GET  http://localhost:${port}/api/stats`);
  console.log(`  GET  http://localhost:${port}/api/locations`);
  console.log(`  GET  http://localhost:${port}/api/ads/config`);
  console.log(`  POST http://localhost:${port}/api/ads/events`);
  console.log(`  GET  http://localhost:${port}/api/ads/stats`);
  console.log(`  GET  http://localhost:${port}/api/ads/trends`);
  console.log(`  GET  http://localhost:${port}/api/ads/attribution`);
});