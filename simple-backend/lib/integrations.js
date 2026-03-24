/**
 * API Integration Framework
 * Third-party service connectors with rate limiting and circuit breakers
 */

const CircuitBreaker = require('opossum');
const axios = require('axios');
const crypto = require('crypto');

/**
 * Circuit Breaker Configuration
 */
const CIRCUIT_BREAKER_CONFIG = {
  timeout: 10000,         // 10 second timeout per request
  errorThresholdPercentage: 50,
  resetTimeout: 30000,    // 30 seconds before retry
  name: 'api-circuit-breaker',
  rollingCountBuckets: 10,
  rollingCountTimeout: 10000,
};

/**
 * Base API Client with Circuit Breaker
 */
class APIClient {
  constructor(name, baseURL, defaultHeaders = {}, config = {}) {
    this.name = name;
    this.baseURL = baseURL;
    this.defaultHeaders = defaultHeaders;
    this.requests = [];
    this.limits = {
      maxRequestsPerMinute: config.rateLimit || 1000,
      maxConcurrent: config.maxConcurrent || 10,
    };
    
    // Initialize circuit breaker
    this.breaker = new CircuitBreaker(
      (method, url, data) => this.makeRequest(method, url, data),
      { ...CIRCUIT_BREAKER_CONFIG, name }
    );

    // Event handlers
    this.breaker.on('open', () => console.log(`${name} circuit opened`));
    this.breaker.on('halfOpen', () => console.log(`${name} circuit half-open`));
  }

  /**
   * Check rate limit
   */
  async checkRateLimit() {
    const now = Date.now();
    const oneMinuteAgo = now - 60000;

    // Remove old requests
    this.requests = this.requests.filter(t => t > oneMinuteAgo);

    if (this.requests.length >= this.limits.maxRequestsPerMinute) {
      throw new Error(`Rate limit exceeded for ${this.name}`);
    }

    this.requests.push(now);
  }

  /**
   * Make HTTP request with circuit breaker
   */
  async request(method, endpoint, data = null, headers = {}) {
    await this.checkRateLimit();

    const url = `${this.baseURL}${endpoint}`;
    const config = {
      method,
      url,
      headers: { ...this.defaultHeaders, ...headers },
      timeout: CIRCUIT_BREAKER_CONFIG.timeout,
    };

    if (data) {
      config.data = data;
    }

    try {
      return await this.breaker.fire(method, url, data);
    } catch (err) {
      if (this.breaker.isOpen()) {
        throw new Error(`${this.name} service unavailable (circuit open)`);
      }
      throw err;
    }
  }

  /**
   * Internal request handler
   */
  async makeRequest(method, url, data) {
    const config = {
      method,
      url,
      headers: this.defaultHeaders,
      timeout: CIRCUIT_BREAKER_CONFIG.timeout,
    };

    if (data) {
      config.data = data;
    }

    const response = await axios(config);
    return response.data;
  }

  /**
   * GET request
   */
  async get(endpoint, headers = {}) {
    return this.request('GET', endpoint, null, headers);
  }

  /**
   * POST request
   */
  async post(endpoint, data, headers = {}) {
    return this.request('POST', endpoint, data, headers);
  }

  /**
   * PUT request
   */
  async put(endpoint, data, headers = {}) {
    return this.request('PUT', endpoint, data, headers);
  }

  /**
   * DELETE request
   */
  async delete(endpoint, headers = {}) {
    return this.request('DELETE', endpoint, null, headers);
  }

  /**
   * Get circuit breaker status
   */
  getStatus() {
    return {
      name: this.name,
      state: this.breaker.opened ? 'open' : this.breaker.halfOpen ? 'half-open' : 'closed',
      successCount: this.breaker.stats.fires.success,
      failureCount: this.breaker.stats.fires.failure,
    };
  }
}

/**
 * SendGrid Email Service
 */
class SendGridService extends APIClient {
  constructor(apiKey) {
    super('SendGrid', 'https://api.sendgrid.com/v3', {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    }, { rateLimit: 500 });
    this.apiKey = apiKey;
  }

  /**
   * Send email
   */
  async sendEmail(to, from, subject, htmlContent, textContent = null) {
    const payload = {
      personalizations: [
        {
          to: Array.isArray(to) ? to.map(email => ({ email })) : [{ email: to }],
        },
      ],
      from: { email: from },
      subject,
      content: [
        {
          type: 'text/html',
          value: htmlContent,
        },
      ],
    };

    if (textContent) {
      payload.content.push({
        type: 'text/plain',
        value: textContent,
      });
    }

    return this.post('/mail/send', payload);
  }

  /**
   * Send templated email
   */
  async sendTemplateEmail(to, from, templateId, templateData) {
    const payload = {
      personalizations: [
        {
          to: Array.isArray(to) ? to.map(email => ({ email })) : [{ email: to }],
          dynamic_template_data: templateData,
        },
      ],
      from: { email: from },
      template_id: templateId,
    };

    return this.post('/mail/send', payload);
  }
}

/**
 * Stripe Payment Service
 */
class StripeService extends APIClient {
  constructor(secretKey) {
    const headers = {
      'Authorization': `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    super('Stripe', 'https://api.stripe.com/v1', headers, { rateLimit: 100 });
    this.secretKey = secretKey;
  }

  /**
   * Create payment intent
   */
  async createPaymentIntent(amount, currency = 'usd', description = '', metadata = {}) {
    return this.post('/payment_intents', {
      amount: Math.round(amount * 100), // Convert to cents
      currency,
      description,
      metadata,
    });
  }

  /**
   * Confirm payment intent
   */
  async confirmPaymentIntent(paymentIntentId, paymentMethod) {
    return this.post(`/payment_intents/${paymentIntentId}/confirm`, {
      payment_method: paymentMethod,
    });
  }

  /**
   * Create subscription
   */
  async createSubscription(customerId, priceId) {
    return this.post('/subscriptions', {
      customer: customerId,
      items: [{ price: priceId }],
    });
  }

  /**
   * Create customer
   */
  async createCustomer(email, name = '', metadata = {}) {
    return this.post('/customers', {
      email,
      name,
      metadata,
    });
  }

  /**
   * Verify webhook signature
   */
  verifyWebhook(signature, body, secret) {
    const timestamp = parseInt(signature.split(',')[0].split('=')[1], 10);
    const signatures = signature.split(',');

    const hash = crypto
      .createHmac('sha256', secret)
      .update(timestamp + '.' + body)
      .digest('hex');

    return signatures.some(sig => sig.includes(hash));
  }
}

/**
 * Facebook Graph API Service
 */
class FacebookService extends APIClient {
  constructor(accessToken) {
    super('Facebook', 'https://graph.facebook.com/v18.0', {
      'Authorization': `Bearer ${accessToken}`,
    }, { rateLimit: 200 });
    this.accessToken = accessToken;
  }

  /**
   * Get ad account insights
   */
  async getAdAccountInsights(adAccountId, fields, dateStart, dateEnd) {
    const params = new URLSearchParams({
      access_token: this.accessToken,
      fields: fields.join(','),
      date_start: dateStart,
      date_end: dateEnd,
      date_preset: 'custom',
    });

    return this.get(
      `/${adAccountId}/insights?${params.toString()}`
    );
  }

  /**
   * Get campaigns
   */
  async getCampaigns(adAccountId, fields = ['id', 'name', 'status', 'created_time']) {
    const params = new URLSearchParams({
      access_token: this.accessToken,
      fields: fields.join(','),
      limit: 100,
    });

    return this.get(
      `/${adAccountId}/campaigns?${params.toString()}`
    );
  }

  /**
   * Get ads
   */
  async getAds(campaignId, fields = ['id', 'name', 'status', 'created_time']) {
    const params = new URLSearchParams({
      access_token: this.accessToken,
      fields: fields.join(','),
      limit: 100,
    });

    return this.get(
      `/${campaignId}/ads?${params.toString()}`
    );
  }

  /**
   * Verify webhook signature
   */
  verifyWebhook(signature, body, appSecret) {
    const hash = crypto
      .createHmac('sha256', appSecret)
      .update(body)
      .digest('hex');

    return hash === signature;
  }
}

/**
 * Twilio SMS Service
 */
class TwilioService extends APIClient {
  constructor(accountSid, authToken) {
    const headers = {
      'Authorization': 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
    };
    super('Twilio', `https://api.twilio.com/2010-04-01/Accounts/${accountSid}`, headers, {
      rateLimit: 1000,
    });
    this.accountSid = accountSid;
  }

  /**
   * Send SMS
   */
  async sendSMS(phoneNumber, message) {
    return this.post('/Messages.json', {
      From: process.env.TWILIO_PHONE_NUMBER,
      To: phoneNumber,
      Body: message,
    });
  }

  /**
   * Send SMS with template
   */
  async sendSMSTemplate(phoneNumber, templateId, variables) {
    const message = this.buildTemplateMessage(templateId, variables);
    return this.sendSMS(phoneNumber, message);
  }

  buildTemplateMessage(templateId, variables) {
    // Template mapping
    const templates = {
      'verification': 'Your verification code is: {{code}}',
      'notification': 'Hi {{name}}, {{message}}',
    };

    let message = templates[templateId] || '';
    for (const [key, value] of Object.entries(variables)) {
      message = message.replace(`{{${key}}}`, value);
    }
    return message;
  }
}

/**
 * AWS SES Email Service
 */
class AWSSESService extends APIClient {
  constructor(awsConfig) {
    super('AWS SES', 'https://email.us-east-1.amazonaws.com', {}, { rateLimit: 500 });
    this.awsConfig = awsConfig;
  }

  /**
   * Send email (requires AWS SDK configuration)
   */
  async sendEmail(to, from, subject, htmlContent) {
    // Implementation would use AWS SDK
    // For now, showing the structure
    throw new Error('AWS SES integration requires AWS SDK');
  }
}

/**
 * Integration Manager
 */
class IntegrationManager {
  constructor(config) {
    this.config = config;
    this.services = {};
    this.initialize();
  }

  initialize() {
    // Initialize SendGrid
    if (this.config.SENDGRID_API_KEY) {
      this.services.sendgrid = new SendGridService(this.config.SENDGRID_API_KEY);
    }

    // Initialize Stripe
    if (this.config.STRIPE_SECRET_KEY) {
      this.services.stripe = new StripeService(this.config.STRIPE_SECRET_KEY);
    }

    // Initialize Facebook
    if (this.config.FACEBOOK_ACCESS_TOKEN) {
      this.services.facebook = new FacebookService(this.config.FACEBOOK_ACCESS_TOKEN);
    }

    // Initialize Twilio
    if (this.config.TWILIO_ACCOUNT_SID) {
      this.services.twilio = new TwilioService(
        this.config.TWILIO_ACCOUNT_SID,
        this.config.TWILIO_AUTH_TOKEN
      );
    }
  }

  /**
   * Send email via SendGrid
   */
  async sendEmail(to, from, subject, htmlContent) {
    if (!this.services.sendgrid) {
      throw new Error('SendGrid not configured');
    }
    return this.services.sendgrid.sendEmail(to, from, subject, htmlContent);
  }

  /**
   * Create payment intent with Stripe
   */
  async createPayment(amount, currency = 'usd') {
    if (!this.services.stripe) {
      throw new Error('Stripe not configured');
    }
    return this.services.stripe.createPaymentIntent(amount, currency);
  }

  /**
   * Get Facebook ad metrics
   */
  async getFacebookMetrics(adAccountId, dateStart, dateEnd) {
    if (!this.services.facebook) {
      throw new Error('Facebook not configured');
    }
    return this.services.facebook.getAdAccountInsights(
      adAccountId,
      ['spend', 'impressions', 'clicks', 'conversions'],
      dateStart,
      dateEnd
    );
  }

  /**
   * Send SMS via Twilio
   */
  async sendSMS(phoneNumber, message) {
    if (!this.services.twilio) {
      throw new Error('Twilio not configured');
    }
    return this.services.twilio.sendSMS(phoneNumber, message);
  }

  /**
   * Get all circuit breaker statuses
   */
  getStatus() {
    const status = {};
    for (const [name, service] of Object.entries(this.services)) {
      status[name] = service.getStatus();
    }
    return status;
  }
}

module.exports = {
  APIClient,
  SendGridService,
  StripeService,
  FacebookService,
  TwilioService,
  AWSSESService,
  IntegrationManager,
  CircuitBreaker,
};
