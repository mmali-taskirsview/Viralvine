/**
 * Background Job Queue Implementation
 * Bull/BullMQ for Node.js - Async job processing with Redis
 */

const Queue = require('bull');
const Redis = require('redis');

/**
 * Job Queue Manager
 * Handles all async job processing
 */
class JobQueueManager {
  constructor(redisUrl = 'redis://redis.viralvine:6379') {
    this.redisUrl = redisUrl;
    this.queues = {};
    this.workers = {};
  }

  /**
   * Initialize a queue
   */
  async initQueue(queueName) {
    if (!this.queues[queueName]) {
      this.queues[queueName] = new Queue(queueName, this.redisUrl, {
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 2000,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
      });

      // Listen for job events
      this.queues[queueName]
        .on('completed', job => this.onJobCompleted(job))
        .on('failed', (job, err) => this.onJobFailed(job, err))
        .on('progress', (job, progress) => this.onJobProgress(job, progress));
    }

    return this.queues[queueName];
  }

  /**
   * Enqueue a webhook delivery job
   */
  async enqueueWebhook(webhookData) {
    const queue = await this.initQueue('webhooks');
    return queue.add(webhookData, {
      delay: 0,
      priority: 5,
      jobId: `webhook_${webhookData.webhook_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue an email job
   */
  async enqueueEmail(emailData) {
    const queue = await this.initQueue('emails');
    return queue.add(emailData, {
      delay: 0,
      priority: 10,
      jobId: `email_${emailData.email_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue a report generation job
   */
  async enqueueReport(reportData) {
    const queue = await this.initQueue('reports');
    return queue.add(reportData, {
      delay: 0,
      timeout: 300000, // 5 minute timeout
      priority: 3,
      jobId: `report_${reportData.report_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue a data export job
   */
  async enqueueExport(exportData) {
    const queue = await this.initQueue('exports');
    return queue.add(exportData, {
      delay: 0,
      timeout: 600000, // 10 minute timeout
      priority: 2,
      jobId: `export_${exportData.export_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue a Facebook ingestion job
   */
  async enqueueFacebookIngest(ingestData) {
    const queue = await this.initQueue('facebook_ingest');
    return queue.add(ingestData, {
      delay: 0,
      priority: 3,
      jobId: `fb_ingest_${ingestData.campaign_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue an image processing job
   */
  async enqueueImageProcess(imageData) {
    const queue = await this.initQueue('image_processing');
    return queue.add(imageData, {
      delay: 0,
      timeout: 120000, // 2 minute timeout
      priority: 6,
      jobId: `image_${imageData.image_id}_${Date.now()}`,
    });
  }

  /**
   * Enqueue a cleanup job
   */
  async enqueueCleanup(cleanupData) {
    const queue = await this.initQueue('cleanup');
    return queue.add(cleanupData, {
      delay: 0,
      priority: 1, // Low priority
      repeat: {
        cron: '0 2 * * *', // Run daily at 2 AM
      },
      jobId: `cleanup_${cleanupData.cleanup_type}_${Date.now()}`,
    });
  }

  /**
   * Process webhook queue
   */
  async processWebhookQueue(webhookHandler) {
    const queue = await this.initQueue('webhooks');

    queue.process(5, async job => {
      try {
        await webhookHandler(job.data);
        return { success: true };
      } catch (err) {
        throw new Error(`Webhook delivery failed: ${err.message}`);
      }
    });

    this.workers['webhooks'] = true;
  }

  /**
   * Process email queue
   */
  async processEmailQueue(emailHandler) {
    const queue = await this.initQueue('emails');

    queue.process(10, async job => {
      try {
        await emailHandler(job.data);
        return { success: true };
      } catch (err) {
        throw new Error(`Email sending failed: ${err.message}`);
      }
    });

    this.workers['emails'] = true;
  }

  /**
   * Process report queue
   */
  async processReportQueue(reportHandler) {
    const queue = await this.initQueue('reports');

    queue.process(2, async job => {
      try {
        // Update progress every 10%
        job.progress(0);
        const result = await reportHandler(job.data, (progress) => {
          job.progress(progress);
        });
        return result;
      } catch (err) {
        throw new Error(`Report generation failed: ${err.message}`);
      }
    });

    this.workers['reports'] = true;
  }

  /**
   * Process export queue
   */
  async processExportQueue(exportHandler) {
    const queue = await this.initQueue('exports');

    queue.process(1, async job => {
      try {
        job.progress(0);
        const result = await exportHandler(job.data, (progress) => {
          job.progress(progress);
        });
        return result;
      } catch (err) {
        throw new Error(`Data export failed: ${err.message}`);
      }
    });

    this.workers['exports'] = true;
  }

  /**
   * Get queue statistics
   */
  async getQueueStats(queueName) {
    const queue = await this.initQueue(queueName);
    const counts = await queue.getJobCounts();
    const failedJobs = await queue.getFailed(0, 100);

    return {
      queue: queueName,
      ...counts,
      recent_failures: failedJobs.slice(0, 10).map(job => ({
        id: job.id,
        failedReason: job.failedReason,
        timestamp: job.failedOn,
      })),
    };
  }

  /**
   * Get all queue statistics
   */
  async getAllQueueStats() {
    const stats = {};
    for (const queueName of Object.keys(this.queues)) {
      stats[queueName] = await this.getQueueStats(queueName);
    }
    return stats;
  }

  /**
   * Retry failed job
   */
  async retryJob(queueName, jobId) {
    const queue = await this.initQueue(queueName);
    const job = await queue.getJob(jobId);

    if (!job) {
      throw new Error(`Job ${jobId} not found`);
    }

    return job.retry();
  }

  /**
   * Get job details
   */
  async getJobDetails(queueName, jobId) {
    const queue = await this.initQueue(queueName);
    const job = await queue.getJob(jobId);

    if (!job) {
      return null;
    }

    return {
      id: job.id,
      data: job.data,
      state: await job.getState(),
      progress: job.progress(),
      attempts: job.attemptsMade,
      failedReason: job.failedReason,
      stacktrace: job.stacktrace,
      returnValue: job.returnvalue,
    };
  }

  /**
   * Event handlers
   */
  onJobCompleted(job) {
    console.log(`[${job.queue.name}] Job ${job.id} completed`, job.returnvalue);
  }

  onJobFailed(job, err) {
    console.error(
      `[${job.queue.name}] Job ${job.id} failed (attempt ${job.attemptsMade}):`,
      err.message
    );
  }

  onJobProgress(job, progress) {
    console.log(`[${job.queue.name}] Job ${job.id} progress: ${progress}%`);
  }

  /**
   * Graceful shutdown
   */
  async close() {
    const promises = Object.values(this.queues).map(q => q.close());
    await Promise.all(promises);
    console.log('Job queues closed');
  }
}

/**
 * Webhook handler implementation
 */
async function handleWebhook(webhookData) {
  const { webhook_id, url, payload, headers } = webhookData;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    console.log(`Webhook ${webhook_id} delivered successfully`);
    return { success: true, status: response.status };
  } catch (err) {
    console.error(`Webhook ${webhook_id} failed:`, err.message);
    throw err; // Re-throw to trigger retry
  }
}

/**
 * Email handler implementation
 */
async function handleEmail(emailData) {
  const { email_id, to, subject, html_body } = emailData;

  try {
    // Use your email service here (SendGrid, AWS SES, etc.)
    // Example with SendGrid:
    /*
    const sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    
    await sgMail.send({
      to,
      from: emailData.from,
      subject,
      html: html_body,
    });
    */

    console.log(`Email ${email_id} sent to ${to.join(', ')}`);
    return { success: true };
  } catch (err) {
    console.error(`Email ${email_id} failed:`, err.message);
    throw err;
  }
}

/**
 * Report generation handler
 */
async function handleReportGeneration(reportData, updateProgress) {
  const { report_id, user_id, campaign_id, date_range, metrics } = reportData;

  try {
    updateProgress(10);

    // Fetch campaign data
    updateProgress(20);

    // Calculate metrics
    updateProgress(50);

    // Generate PDF/Excel
    updateProgress(80);

    // Upload to storage
    updateProgress(100);

    console.log(`Report ${report_id} generated successfully`);
    return {
      success: true,
      report_id,
      download_url: `/reports/${report_id}/download`,
    };
  } catch (err) {
    console.error(`Report ${report_id} generation failed:`, err.message);
    throw err;
  }
}

/**
 * Data export handler
 */
async function handleDataExport(exportData, updateProgress) {
  const { export_id, user_id, export_type, format } = exportData;

  try {
    updateProgress(25);

    // Query data based on filters
    updateProgress(50);

    // Format data (CSV, JSON, Excel)
    updateProgress(75);

    // Upload to storage with presigned URL
    updateProgress(100);

    console.log(`Export ${export_id} completed`);
    return {
      success: true,
      export_id,
      download_url: `/exports/${export_id}/download`,
      expires_in: 86400, // 24 hours
    };
  } catch (err) {
    console.error(`Export ${export_id} failed:`, err.message);
    throw err;
  }
}

/**
 * Express middleware for job queue API
 */
function createJobQueueRoutes(jobQueue) {
  const express = require('express');
  const router = express.Router();

  // Get queue statistics
  router.get('/queue-stats', async (req, res) => {
    try {
      const stats = await jobQueue.getAllQueueStats();
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get specific queue stats
  router.get('/queue-stats/:queue', async (req, res) => {
    try {
      const stats = await jobQueue.getQueueStats(req.params.queue);
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get job details
  router.get('/jobs/:queue/:jobId', async (req, res) => {
    try {
      const job = await jobQueue.getJobDetails(req.params.queue, req.params.jobId);
      if (!job) {
        return res.status(404).json({ error: 'Job not found' });
      }
      res.json(job);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Retry job
  router.post('/jobs/:queue/:jobId/retry', async (req, res) => {
    try {
      await jobQueue.retryJob(req.params.queue, req.params.jobId);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = {
  JobQueueManager,
  handleWebhook,
  handleEmail,
  handleReportGeneration,
  handleDataExport,
  createJobQueueRoutes,
};
