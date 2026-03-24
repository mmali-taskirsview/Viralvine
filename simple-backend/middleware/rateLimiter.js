/**
 * Rate Limiting Middleware for ViralVine API
 * 
 * Implements token bucket algorithm with different limits for:
 * - Public endpoints (login)
 * - Authenticated endpoints (API calls)
 * - Admin endpoints (system operations)
 */

const rateLimit = require('express-rate-limit');

/**
 * Public endpoints rate limiter
 * - 15 login attempts per 15 minutes per IP
 */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // 15 attempts
  message: {
    error: 'Too many login attempts. Please try again after 15 minutes.',
    retryAfter: Math.ceil((new Date().getTime() + 15 * 60 * 1000) / 1000),
  },
  statusCode: 429,
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  skip: (req) => {
    // Skip rate limiting for local development
    return process.env.NODE_ENV === 'development' && req.ip === '::1';
  },
  keyGenerator: (req) => {
    // Use combination of IP and email for more granular control
    return `${req.ip}:${req.body?.email || 'unknown'}`;
  },
  handler: (req, res) => {
    res.status(429).json({
      error: 'Too many login attempts. Please try again later.',
      retryAfter: req.rateLimit.resetTime,
    });
  },
});

/**
 * API endpoints rate limiter
 * - 100 requests per 15 minutes per authenticated user
 */
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests
  message: {
    error: 'Too many API requests. Please try again after 15 minutes.',
  },
  statusCode: 429,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip for health checks
    return req.path === '/health';
  },
  keyGenerator: (req) => {
    // Use user ID if authenticated, otherwise use IP
    return req.user?.id || req.ip;
  },
});

/**
 * Strict rate limiter for sensitive operations
 * - 5 requests per hour per user
 */
const strictLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 requests
  message: {
    error: 'Too many sensitive operations. Please try again after 1 hour.',
  },
  statusCode: 429,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
});

/**
 * Endpoint-specific rate limiters
 */
const specificLimiters = {
  // CSV export (resource intensive)
  csvExport: rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10, // 10 exports per hour
    message: { error: 'Too many CSV export requests. Try again later.' },
    statusCode: 429,
    keyGenerator: (req) => req.user?.id || req.ip,
  }),

  // User creation (admin only)
  userCreation: rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 20, // 20 users per hour
    message: { error: 'Too many user creation requests.' },
    statusCode: 429,
    keyGenerator: (req) => req.user?.id || req.ip,
  }),

  // Campaign creation
  campaignCreation: rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 30, // 30 campaigns per hour
    message: { error: 'Too many campaign creation requests.' },
    statusCode: 429,
    keyGenerator: (req) => req.user?.id || req.ip,
  }),

  // Ad events (high volume)
  adEvents: rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 1000, // 1000 events per minute
    message: { error: 'Too many ad events. Please reduce frequency.' },
    statusCode: 429,
    keyGenerator: (req) => req.body?.placement_id || req.ip,
  }),
};

/**
 * Dynamic rate limiter based on user role
 */
const roleBasedLimiter = (req, res, next) => {
  const limits = {
    admin: 500, // 500 requests per 15 minutes
    operator: 200, // 200 requests
    analyst: 150, // 150 requests
    viewer: 100, // 100 requests
  };

  const userRole = req.user?.role || 'viewer';
  const maxRequests = limits[userRole] || limits.viewer;

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxRequests,
    skip: (req) => req.path === '/health',
    keyGenerator: (req) => req.user?.id || req.ip,
  });

  limiter(req, res, next);
};

/**
 * Global request logging middleware (for rate limiting analysis)
 */
const requestLogger = (req, res, next) => {
  if (process.env.LOG_LEVEL === 'debug') {
    console.log({
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.path,
      ip: req.ip,
      userId: req.user?.id,
      userRole: req.user?.role,
    });
  }
  next();
};

/**
 * Distributed rate limiting using Redis (for multi-instance deployments)
 * Requires: npm install store-redis
 * 
 * Example usage:
 * const RedisStore = require('rate-limit-redis');
 * const redis = require('redis');
 * 
 * const redisClient = redis.createClient({
 *   host: process.env.REDIS_HOST || 'localhost',
 *   port: process.env.REDIS_PORT || 6379,
 * });
 * 
 * const limiter = rateLimit({
 *   store: new RedisStore({
 *     client: redisClient,
 *     prefix: 'rate-limit:',
 *   }),
 *   windowMs: 15 * 60 * 1000,
 *   max: 100,
 * });
 */

module.exports = {
  loginLimiter,
  apiLimiter,
  strictLimiter,
  specificLimiters,
  roleBasedLimiter,
  requestLogger,
};
