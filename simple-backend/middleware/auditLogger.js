/**
 * Audit Logging Middleware for ViralVine API
 * 
 * Tracks all API calls for security, compliance, and debugging:
 * - Authentication attempts (success/failure)
 * - Data modifications (CREATE, UPDATE, DELETE)
 * - Admin actions
 * - Failed authorization attempts
 * - Sensitive data access
 */

const fs = require('fs');
const path = require('path');

// Ensure logs directory exists
const logsDir = path.join(__dirname, '../../logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

const logFile = path.join(logsDir, 'audit.log');

/**
 * Log levels for audit events
 */
const LogLevel = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  ERROR: 'ERROR',
  CRITICAL: 'CRITICAL',
  SUCCESS: 'SUCCESS',
};

/**
 * Event categories
 */
const EventCategory = {
  AUTHENTICATION: 'AUTHENTICATION',
  AUTHORIZATION: 'AUTHORIZATION',
  USER_MANAGEMENT: 'USER_MANAGEMENT',
  CAMPAIGN_MANAGEMENT: 'CAMPAIGN_MANAGEMENT',
  DATA_ACCESS: 'DATA_ACCESS',
  DATA_MODIFICATION: 'DATA_MODIFICATION',
  SYSTEM_OPERATION: 'SYSTEM_OPERATION',
  SECURITY_EVENT: 'SECURITY_EVENT',
};

/**
 * Core audit log function
 */
function writeAuditLog(event) {
  const logEntry = {
    timestamp: new Date().toISOString(),
    level: event.level || LogLevel.INFO,
    category: event.category || EventCategory.SYSTEM_OPERATION,
    userId: event.userId || 'anonymous',
    userRole: event.userRole || 'unknown',
    userEmail: event.userEmail || 'unknown',
    ipAddress: event.ipAddress || 'unknown',
    method: event.method || 'UNKNOWN',
    endpoint: event.endpoint || 'unknown',
    resourceType: event.resourceType || 'unknown',
    resourceId: event.resourceId || 'unknown',
    action: event.action || 'unknown',
    status: event.status || 'unknown',
    statusCode: event.statusCode || 0,
    message: event.message || '',
    changes: event.changes || null,
    additionalData: event.additionalData || {},
  };

  // Console output for critical events
  if (event.level === LogLevel.CRITICAL || event.level === LogLevel.ERROR) {
    console.error(`[${logEntry.level}] ${logEntry.category}: ${logEntry.message}`, {
      userId: logEntry.userId,
      endpoint: logEntry.endpoint,
      ipAddress: logEntry.ipAddress,
    });
  }

  // Write to file
  fs.appendFileSync(
    logFile,
    JSON.stringify(logEntry) + '\n',
    { encoding: 'utf-8', flag: 'a' }
  );
}

/**
 * Middleware for logging HTTP requests and responses
 */
function auditLoggingMiddleware(req, res, next) {
  const startTime = Date.now();
  const requestId = req.headers['x-request-id'] || `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Capture response
  const originalJson = res.json;
  const originalSend = res.send;

  res.json = function (data) {
    const duration = Date.now() - startTime;
    logRequest(req, res, data, duration, requestId);
    return originalJson.call(this, data);
  };

  res.send = function (data) {
    if (!res.headersSent) {
      const duration = Date.now() - startTime;
      logRequest(req, res, data, duration, requestId);
    }
    return originalSend.call(this, data);
  };

  next();
}

/**
 * Log individual request
 */
function logRequest(req, res, responseData, duration, requestId) {
  const category = categorizeRequest(req);
  const shouldLog = isAuditableRequest(req);

  if (!shouldLog) {
    return; // Skip logging for non-auditable requests
  }

  const event = {
    timestamp: new Date().toISOString(),
    requestId,
    level: getLogLevel(res.statusCode),
    category,
    userId: req.user?.id || null,
    userRole: req.user?.role || null,
    userEmail: req.user?.email || null,
    ipAddress: req.ip || req.connection.remoteAddress,
    method: req.method,
    endpoint: req.path,
    queryParams: sanitizeParams(req.query),
    resourceType: extractResourceType(req.path),
    resourceId: extractResourceId(req.path),
    action: `${req.method} ${req.path}`,
    status: res.statusCode,
    statusCode: res.statusCode,
    message: `${req.method} ${req.path} - ${res.statusCode}`,
    duration: `${duration}ms`,
    requestBody: sanitizeBody(req.body),
    responseData: sanitizeResponse(responseData, res.statusCode),
  };

  writeAuditLog(event);
}

/**
 * Categorize request by endpoint
 */
function categorizeRequest(req) {
  const path = req.path;

  if (path.includes('/auth/')) return EventCategory.AUTHENTICATION;
  if (path.includes('/users')) return EventCategory.USER_MANAGEMENT;
  if (path.includes('/campaigns')) return EventCategory.CAMPAIGN_MANAGEMENT;
  if (path.includes('/ads/') || path.includes('/stats/')) return EventCategory.DATA_ACCESS;
  if (path.includes('/dashboard/')) return EventCategory.DATA_ACCESS;
  if (path.includes('/export/')) return EventCategory.DATA_MODIFICATION;

  return EventCategory.SYSTEM_OPERATION;
}

/**
 * Determine if request should be audited
 */
function isAuditableRequest(req) {
  // Skip health checks, static files
  if (req.path === '/health' || req.path.startsWith('/static/')) {
    return false;
  }

  // Log all API endpoints
  return req.path.startsWith('/api/') || req.path.startsWith('/ads/');
}

/**
 * Determine log level based on HTTP status code
 */
function getLogLevel(statusCode) {
  if (statusCode >= 500) return LogLevel.ERROR;
  if (statusCode === 401 || statusCode === 403) return LogLevel.WARNING;
  if (statusCode === 404) return LogLevel.INFO;
  if (statusCode >= 400) return LogLevel.WARNING;
  if (statusCode >= 200 && statusCode < 300) return LogLevel.SUCCESS;

  return LogLevel.INFO;
}

/**
 * Extract resource type from path
 */
function extractResourceType(path) {
  const match = path.match(/\/api\/(\w+)/);
  return match ? match[1] : 'unknown';
}

/**
 * Extract resource ID from path
 */
function extractResourceId(path) {
  const match = path.match(/\/(\d+)(?:\/|$)/);
  return match ? match[1] : null;
}

/**
 * Sanitize request parameters (remove sensitive data)
 */
function sanitizeParams(params) {
  if (!params) return {};

  const sanitized = { ...params };
  const sensitiveKeys = ['password', 'token', 'secret', 'key', 'apiKey', 'accessToken'];

  sensitiveKeys.forEach((key) => {
    Object.keys(sanitized).forEach((param) => {
      if (param.toLowerCase().includes(key.toLowerCase())) {
        sanitized[param] = '***REDACTED***';
      }
    });
  });

  return sanitized;
}

/**
 * Sanitize request body (remove sensitive data)
 */
function sanitizeBody(body) {
  if (!body) return {};

  const sanitized = JSON.parse(JSON.stringify(body));
  const sensitiveKeys = ['password', 'token', 'secret', 'key', 'apiKey', 'accessToken', 'refreshToken'];

  function redactSensitive(obj) {
    if (typeof obj !== 'object' || !obj) return;

    Object.keys(obj).forEach((key) => {
      if (sensitiveKeys.some((sensitive) => key.toLowerCase().includes(sensitive.toLowerCase()))) {
        obj[key] = '***REDACTED***';
      } else if (typeof obj[key] === 'object') {
        redactSensitive(obj[key]);
      }
    });
  }

  redactSensitive(sanitized);
  return sanitized;
}

/**
 * Sanitize response data (remove sensitive information)
 */
function sanitizeResponse(data, statusCode) {
  // Don't log response body for errors to avoid logging sensitive data in error messages
  if (statusCode >= 400) {
    return { statusCode };
  }

  if (!data) return null;

  const sanitized = JSON.parse(JSON.stringify(data));

  function redactSensitive(obj) {
    if (typeof obj !== 'object' || !obj) return;

    Object.keys(obj).forEach((key) => {
      if (['password', 'passwordHash', 'token', 'refreshToken'].includes(key)) {
        obj[key] = '***REDACTED***';
      } else if (typeof obj[key] === 'object') {
        redactSensitive(obj[key]);
      }
    });
  }

  redactSensitive(sanitized);
  return sanitized;
}

/**
 * Log specific security events
 */
function logSecurityEvent(event) {
  const auditEvent = {
    level: event.level || LogLevel.WARNING,
    category: EventCategory.SECURITY_EVENT,
    userId: event.userId,
    userRole: event.userRole,
    userEmail: event.userEmail,
    ipAddress: event.ipAddress,
    endpoint: event.endpoint,
    action: event.action,
    message: event.message,
    additionalData: event.additionalData,
  };

  writeAuditLog(auditEvent);
}

/**
 * Log failed authentication attempts
 */
function logFailedAuth(email, ipAddress, reason) {
  logSecurityEvent({
    level: LogLevel.WARNING,
    userId: null,
    userEmail: email,
    ipAddress,
    endpoint: '/api/auth/login',
    action: 'LOGIN_FAILED',
    message: `Failed login attempt: ${reason}`,
  });
}

/**
 * Log failed authorization (insufficient permissions)
 */
function logFailedAuthz(userId, email, endpoint, reason) {
  logSecurityEvent({
    level: LogLevel.WARNING,
    userId,
    userEmail: email,
    endpoint,
    action: 'AUTHORIZATION_DENIED',
    message: `Unauthorized access attempt: ${reason}`,
  });
}

/**
 * Log data modification
 */
function logDataModification(req, action, resourceType, changes) {
  const event = {
    level: LogLevel.INFO,
    category: EventCategory.DATA_MODIFICATION,
    userId: req.user?.id,
    userRole: req.user?.role,
    userEmail: req.user?.email,
    ipAddress: req.ip,
    endpoint: req.path,
    resourceType,
    action,
    message: `${action} on ${resourceType}`,
    changes,
  };

  writeAuditLog(event);
}

/**
 * Query audit logs
 */
function queryAuditLog(filters = {}) {
  try {
    const lines = fs.readFileSync(logFile, 'utf-8').split('\n').filter(Boolean);
    const entries = lines.map((line) => JSON.parse(line));

    let filtered = entries;

    // Apply filters
    if (filters.userId) {
      filtered = filtered.filter((e) => e.userId === filters.userId);
    }
    if (filters.startTime) {
      filtered = filtered.filter((e) => new Date(e.timestamp) >= new Date(filters.startTime));
    }
    if (filters.endTime) {
      filtered = filtered.filter((e) => new Date(e.timestamp) <= new Date(filters.endTime));
    }
    if (filters.category) {
      filtered = filtered.filter((e) => e.category === filters.category);
    }
    if (filters.level) {
      filtered = filtered.filter((e) => e.level === filters.level);
    }

    return filtered;
  } catch (err) {
    console.error('Error reading audit log:', err);
    return [];
  }
}

/**
 * Generate audit report
 */
function generateAuditReport(startDate, endDate) {
  const entries = queryAuditLog({
    startTime: startDate,
    endTime: endDate,
  });

  return {
    period: { startDate, endDate },
    totalEvents: entries.length,
    byCategory: groupByCategory(entries),
    byLevel: groupByLevel(entries),
    topUsers: getTopUsers(entries),
    failedAttempts: entries.filter((e) => e.statusCode >= 400),
    securityEvents: entries.filter((e) => e.category === EventCategory.SECURITY_EVENT),
  };
}

function groupByCategory(entries) {
  return entries.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + 1;
    return acc;
  }, {});
}

function groupByLevel(entries) {
  return entries.reduce((acc, e) => {
    acc[e.level] = (acc[e.level] || 0) + 1;
    return acc;
  }, {});
}

function getTopUsers(entries) {
  return Object.entries(
    entries.reduce((acc, e) => {
      const key = e.userEmail || e.userId || 'anonymous';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([email, count]) => ({ email, count }));
}

module.exports = {
  auditLoggingMiddleware,
  logSecurityEvent,
  logFailedAuth,
  logFailedAuthz,
  logDataModification,
  queryAuditLog,
  generateAuditReport,
  LogLevel,
  EventCategory,
};
