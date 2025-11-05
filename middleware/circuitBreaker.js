/**
 * Middleware de Circuit Breaker para rotas
 * Aplica circuit breaker por rota e por JID
 */

const { circuitBreakerManager } = require('../lib/circuitBreaker');
const { logger } = require('../utils/logger');

/**
 * Middleware de circuit breaker para rotas
 * @param {Object} options - Opções do circuit breaker
 * @param {string} options.keyGenerator - Função para gerar chave única (padrão: por rota)
 * @param {Object} options.breakerOptions - Opções do circuit breaker
 */
function circuitBreakerMiddleware(options = {}) {
  const {
    keyGenerator = (req) => `route:${req.method}:${req.route?.path || req.path}`,
    breakerOptions = {}
  } = options;

  return async (req, res, next) => {
    const key = keyGenerator(req);
    const context = {
      tenant_id: req.user?.tenant_id || req.headers['x-tenant-id'],
      instance_id: req.headers['x-instance-id'],
      jid: req.body?.jid || req.params?.jid || req.query?.jid,
      messageId: req.body?.messageId || req.params?.messageId,
      requestId: req.requestId,
      userId: req.user?.id,
      route: req.route?.path || req.path,
      method: req.method
    };

    try {
      // Executar próxima função com circuit breaker
      await circuitBreakerManager.execute(key, async () => {
        return new Promise((resolve, reject) => {
          // Interceptar resposta
          const originalSend = res.send;
          const originalJson = res.json;
          const originalStatus = res.status;

          let responseSent = false;

          const sendResponse = (data) => {
            if (responseSent) return;
            responseSent = true;
            resolve(data);
          };

          const sendError = (error) => {
            if (responseSent) return;
            responseSent = true;
            reject(error);
          };

          // Interceptar métodos de resposta
          res.send = function(data) {
            sendResponse(data);
            return originalSend.call(this, data);
          };

          res.json = function(data) {
            sendResponse(data);
            return originalJson.call(this, data);
          };

          res.status = function(code) {
            if (code >= 400) {
              sendError(new Error(`HTTP ${code}`));
            }
            return originalStatus.call(this, code);
          };

          // Timeout para evitar requisições que nunca terminam
          const timeout = setTimeout(() => {
            if (!responseSent) {
              sendError(new Error('Request timeout'));
            }
          }, 30000); // 30 segundos

          // Limpar timeout quando resposta for enviada
          res.on('finish', () => {
            clearTimeout(timeout);
            if (!responseSent) {
              sendResponse('Response sent');
            }
          });

          // Chamar próximo middleware
          next();
        });
      }, context);

    } catch (error) {
      if (error.code === 'CIRCUIT_BREAKER_OPEN') {
        logger.logCircuitBreakerError(error, context);
        
        res.status(503).json({
          error: 'Service temporarily unavailable',
          code: 'CIRCUIT_BREAKER_OPEN',
          circuitBreaker: error.circuitBreaker,
          retryAfter: error.circuitBreaker?.nextAttempt ? 
            Math.ceil((error.circuitBreaker.nextAttempt - Date.now()) / 1000) : 30
        });
      } else {
        logger.logError(error, context);
        next(error);
      }
    }
  };
}

/**
 * Middleware de circuit breaker específico para WhatsApp
 * Aplica circuit breaker por JID
 */
function whatsappCircuitBreakerMiddleware(options = {}) {
  return circuitBreakerMiddleware({
    keyGenerator: (req) => {
      const jid = req.body?.jid || req.params?.jid || req.query?.jid || 'unknown';
      const route = req.route?.path || req.path;
      return `whatsapp:${route}:${jid}`;
    },
    ...options
  });
}

/**
 * Middleware de circuit breaker por usuário
 * Aplica circuit breaker por tenant_id
 */
function userCircuitBreakerMiddleware(options = {}) {
  return circuitBreakerMiddleware({
    keyGenerator: (req) => {
      const tenantId = req.user?.tenant_id || req.headers['x-tenant-id'] || 'anonymous';
      const route = req.route?.path || req.path;
      return `user:${route}:${tenantId}`;
    },
    ...options
  });
}

module.exports = {
  circuitBreakerMiddleware,
  whatsappCircuitBreakerMiddleware,
  userCircuitBreakerMiddleware
};
