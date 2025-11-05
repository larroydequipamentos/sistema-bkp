/**
 * Rotas de Health Check e Readiness
 * - GET /healthz → { ok: true, time, pid }
 * - GET /readyz → { wa:{connected, ready, pinnedVersion}, queue:{length}, rateLimiter:{samples}, db:{ok}, redis:{ok} }
 */

const express = require('express');
const router = express.Router();
const { dbUtils } = require('../database/database');
const redisClient = require('../lib/redis');

/**
 * Health Check básico - verifica se o processo está vivo
 * GET /api/health/healthz
 */
router.get('/healthz', (req, res) => {
  try {
    const healthData = {
      ok: true,
      time: new Date().toISOString(),
      pid: process.pid,
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      nodeVersion: process.version,
      env: process.env.NODE_ENV || 'development'
    };

    console.log('Health check executado', healthData);

    res.status(200).json(healthData);
  } catch (error) {
    console.error('Erro no health check:', error);

    res.status(500).json({
      ok: false,
      time: new Date().toISOString(),
      pid: process.pid,
      error: 'Health check failed'
    });
  }
});

/**
 * Readiness Check - verifica se todos os serviços estão prontos
 * GET /api/health/readyz
 */
router.get('/readyz', async (req, res) => {
  const startTime = Date.now();
  const checks = {
    wa: { connected: false, ready: false, pinnedVersion: null },
    queue: { length: 0, status: 'unknown' },
    rateLimiter: { samples: 0, status: 'unknown' },
    db: { ok: false, error: null },
    redis: { ok: false, error: null }
  };

  try {
    // 1. Verificar WhatsApp
    try {
      const whatsappService = require('../services/whatsapp');
      checks.wa.connected = whatsappService.isConnected();
      checks.wa.ready = whatsappService.isReady();
      checks.wa.pinnedVersion = process.env.WHATSAPP_PINNED_VERSION || null;
    } catch (error) {
      console.warn('Falha ao verificar WhatsApp:', error.message);
    }

    // 2. Verificar Queue (se existir)
    try {
      const { SendQueue } = require('../services/send-queue');
      if (SendQueue && SendQueue.getInstance) {
        const queue = SendQueue.getInstance();
        checks.queue.length = queue ? queue.getLength() : 0;
        checks.queue.status = 'available';
      } else {
        checks.queue.status = 'not_implemented';
      }
    } catch (error) {
      checks.queue.status = 'error';
      checks.queue.error = error.message;
    }

    // 3. Verificar Rate Limiter
    try {
      if (redisClient.isConnected()) {
        const stats = await redisClient.getStats();
        checks.rateLimiter.samples = stats.keyCounts?.rateLimit || 0;
        checks.rateLimiter.status = 'available';
      } else {
        checks.rateLimiter.status = 'redis_disconnected';
      }
    } catch (error) {
      checks.rateLimiter.status = 'error';
      checks.rateLimiter.error = error.message;
    }

    // 4. Verificar Database
    try {
      await dbUtils.get('SELECT 1 as test');
      checks.db.ok = true;
    } catch (error) {
      checks.db.ok = false;
      checks.db.error = error.message;
    }

    // 5. Verificar Redis
    try {
      if (redisClient.isConnected()) {
        await redisClient.client.ping();
        checks.redis.ok = true;
      } else {
        checks.redis.ok = false;
        checks.redis.error = 'Redis não conectado';
      }
    } catch (error) {
      checks.redis.ok = false;
      checks.redis.error = error.message;
    }

    // Determinar se está pronto
    const isReady = checks.db.ok && checks.redis.ok && checks.wa.connected;
    const responseTime = Date.now() - startTime;

    const readinessData = {
      ready: isReady,
      checks,
      responseTimeMs: responseTime,
      timestamp: new Date().toISOString()
    };

    console.log(`Readiness check executado - Ready: ${isReady}`, readinessData);

    const statusCode = isReady ? 200 : 503;
    res.status(statusCode).json(readinessData);

  } catch (error) {
    console.error('Erro no readiness check:', error);

    res.status(503).json({
      ready: false,
      error: 'Readiness check failed',
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Liveness Check - verifica se o processo está vivo e responsivo
 * GET /api/health/live
 */
router.get('/live', (req, res) => {
  res.status(200).json({
    alive: true,
    timestamp: new Date().toISOString(),
    pid: process.pid
  });
});

module.exports = router;
