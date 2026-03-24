/**
 * CORS Security Middleware for ViralVine API
 * 
 * Implements secure CORS configuration with:
 * - Whitelist-based origin validation
 * - Method restrictions
 * - Header sanitization
 * - Credential handling
 * - Preflight caching
 */

const cors = require('cors');

/**
 * Allowed origins configuration
 * In production, configure via environment variables
 */
const ALLOWED_ORIGINS = {
  development: [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
  ],
  production: [
    // Add production domains here
    // 'https://admin.viralvine.com',
    // 'https://api.viralvine.com',
  ],
  staging: [
    // Add staging domains here
  ],
};

/**
 * Get allowed origins based on environment
 */
function getAllowedOrigins() {
  const env = process.env.NODE_ENV || 'development';
  const envOrigins = ALLOWED_ORIGINS[env] || [];

  // Add custom origins from environment variable (comma-separated)
  const customOrigins = process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(',').map((origin) => origin.trim())
    : [];

  return [...envOrigins, ...customOrigins];
}

/**
 * CORS origin validator
 */
function corsOriginValidator(origin, callback) {
  const allowedOrigins = getAllowedOrigins();

  // Allow requests with no origin (like mobile apps or server-to-server requests)
  if (!origin) {
    return callback(null, true);
  }

  // Check if origin is in whitelist
  if (allowedOrigins.includes(origin)) {
    callback(null, true);
  } else {
    // Log potential CORS attack attempt
    console.warn(`CORS rejected origin: ${origin}`);

    if (process.env.LOG_LEVEL === 'debug') {
      console.debug('Allowed origins:', allowedOrigins);
    }

    callback(new Error('Not allowed by CORS'));
  }
}

/**
 * Standard CORS configuration
 */
const corsOptions = {
  origin: corsOriginValidator,
  credentials: true, // Allow cookies and authentication headers
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'X-API-Key',
    'X-Request-ID',
    'Accept',
    'Accept-Language',
  ],
  exposedHeaders: [
    'X-Total-Count',
    'X-Page-Number',
    'X-Page-Size',
    'X-Request-ID',
    'RateLimit-Limit',
    'RateLimit-Remaining',
    'RateLimit-Reset',
  ],
  maxAge: 7200, // Preflight cache for 2 hours
  optionsSuccessStatus: 200, // Some legacy browsers choke on 204
};

/**
 * Strict CORS for sensitive endpoints (admin operations)
 */
const strictCorsOptions = {
  origin: corsOriginValidator,
  credentials: true,
  methods: ['POST', 'PUT', 'PATCH', 'DELETE'], // No GET for sensitive data
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Request-ID',
  ],
  exposedHeaders: [
    'X-Request-ID',
    'RateLimit-Limit',
    'RateLimit-Remaining',
    'RateLimit-Reset',
  ],
  maxAge: 3600,
  optionsSuccessStatus: 200,
};

/**
 * Public endpoints CORS (no credentials, limited methods)
 */
const publicCorsOptions = {
  origin: true, // Allow all origins for public endpoints
  credentials: false, // Don't allow cookies/auth
  methods: ['GET', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Accept',
  ],
  maxAge: 86400, // Cache for 24 hours
  optionsSuccessStatus: 200,
};

/**
 * API-specific CORS middleware
 */
const corsMiddleware = {
  /**
   * Standard CORS for most API endpoints
   */
  standard: cors(corsOptions),

  /**
   * Strict CORS for admin/sensitive endpoints
   */
  strict: cors(strictCorsOptions),

  /**
   * Public CORS for public endpoints
   */
  public: cors(publicCorsOptions),

  /**
   * Custom CORS middleware with additional security checks
   */
  custom: (options = {}) => {
    const config = { ...corsOptions, ...options };

    return (req, res, next) => {
      const origin = req.headers.origin;

      // Validate origin
      corsOriginValidator(origin, (err, allowed) => {
        if (err) {
          return res.status(403).json({
            error: 'CORS policy violation',
            origin,
          });
        }

        // Set CORS headers
        if (origin) {
          res.header('Access-Control-Allow-Origin', origin);
        }

        res.header('Access-Control-Allow-Credentials', config.credentials);
        res.header('Access-Control-Allow-Methods', config.methods.join(', '));
        res.header('Access-Control-Allow-Headers', config.allowedHeaders.join(', '));
        res.header('Access-Control-Expose-Headers', config.exposedHeaders.join(', '));
        res.header('Access-Control-Max-Age', config.maxAge);

        // Additional security headers
        res.header('X-Content-Type-Options', 'nosniff');
        res.header('X-Frame-Options', 'DENY');
        res.header('X-XSS-Protection', '1; mode=block');

        // Handle preflight
        if (req.method === 'OPTIONS') {
          return res.sendStatus(200);
        }

        next();
      });
    };
  },
};

/**
 * CORS validation middleware for incoming requests
 * Validates that request headers match allowed configuration
 */
function validateCorsRequest(req, res, next) {
  const origin = req.headers.origin;
  const method = req.method;
  const allowedOrigins = getAllowedOrigins();

  // Check origin
  if (origin && !allowedOrigins.includes(origin) && origin !== '*') {
    console.warn(`CORS validation failed for origin: ${origin}`);
    return res.status(403).json({
      error: 'CORS policy violation',
      message: 'Origin not allowed',
    });
  }

  // Check method
  if (!corsOptions.methods.includes(method)) {
    return res.status(405).json({
      error: 'Method not allowed',
      message: `${method} method not allowed for CORS requests`,
    });
  }

  next();
}

/**
 * Generate CORS configuration report
 */
function getCorsReport() {
  return {
    environment: process.env.NODE_ENV || 'development',
    allowedOrigins: getAllowedOrigins(),
    allowedMethods: corsOptions.methods,
    allowedHeaders: corsOptions.allowedHeaders,
    exposedHeaders: corsOptions.exposedHeaders,
    credentials: corsOptions.credentials,
    maxAge: corsOptions.maxAge,
  };
}

/**
 * Add origin to whitelist dynamically (for testing/development only)
 */
function addAllowedOrigin(origin) {
  if (process.env.NODE_ENV !== 'development') {
    console.error('Dynamic origin addition only allowed in development');
    return false;
  }

  if (!origin.match(/^https?:\/\//)) {
    console.error('Invalid origin format');
    return false;
  }

  ALLOWED_ORIGINS.development.push(origin);
  console.log(`Added origin to whitelist: ${origin}`);
  return true;
}

/**
 * Remove origin from whitelist
 */
function removeAllowedOrigin(origin) {
  Object.keys(ALLOWED_ORIGINS).forEach((env) => {
    const index = ALLOWED_ORIGINS[env].indexOf(origin);
    if (index > -1) {
      ALLOWED_ORIGINS[env].splice(index, 1);
      console.log(`Removed origin from whitelist: ${origin}`);
    }
  });
}

module.exports = {
  corsMiddleware,
  corsOptions,
  strictCorsOptions,
  publicCorsOptions,
  validateCorsRequest,
  getCorsReport,
  addAllowedOrigin,
  removeAllowedOrigin,
};
