/**
 * Sistema de logging estruturado com Pino
 * @fileoverview Logger global com requestId por requisição
 */

const pino = require('pino');
const { v4: uuidv4 } = require('uuid');

// Configuração do logger base
const loggerConfig = {
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => {
      return { level: label };
    },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  serializers: {
    req: (req) => ({
      method: req.method,
      url: req.url,
      headers: {
        'user-agent': req.headers['user-agent'],
        'content-type': req.headers['content-type'],
        'authorization': req.headers['authorization'] ? '[REDACTED]' : undefined,
      },
      remoteAddress: req.remoteAddress,
    }),
    res: (res) => ({
      statusCode: res.statusCode,
    }),
    err: pino.stdSerializers.err,
  },
};

// Logger base
const baseLogger = pino(loggerConfig);

// Middleware para adicionar requestId
const requestIdMiddleware = (req, res, next) => {
  req.requestId = req.headers['x-request-id'] || uuidv4();
  res.setHeader('x-request-id', req.requestId);
  next();
};

// Logger com contexto de requisição
const createRequestLogger = (req) => {
  return baseLogger.child({
    requestId: req.requestId,
    userId: req.user?.id,
    tenant_id: req.user?.tenant_id || req.headers['x-tenant-id'],
    instance_id: req.headers['x-instance-id'],
    username: req.user?.username,
  });
};

// Logger global com métodos de conveniência
const logger = {
  // Logger base
  ...baseLogger,
  
  // Logger com contexto de requisição
  request: createRequestLogger,
  
  // Métodos de conveniência para diferentes contextos
  whatsapp: baseLogger.child({ context: 'whatsapp' }),
  database: baseLogger.child({ context: 'database' }),
  auth: baseLogger.child({ context: 'auth' }),
  api: baseLogger.child({ context: 'api' }),
  socket: baseLogger.child({ context: 'socket' }),
  
  // Log de início/fim de requisição
  logRequest: (req, res, startTime) => {
    const duration = Date.now() - startTime;
    const requestLogger = createRequestLogger(req);
    
    requestLogger.info({
      event: 'request_completed',
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
    }, `${req.method} ${req.url} - ${res.statusCode} - ${duration}ms`);
  },
  
  // Log de erro com stack trace
  logError: (error, context = {}) => {
    baseLogger.error({
      event: 'error',
      error: error.message,
      stack: error.stack,
      ...context,
    }, `Error: ${error.message}`);
  },

  // Log de erro específico para WhatsApp com contextos obrigatórios
  logWhatsAppError: (error, context = {}) => {
    const requiredContext = {
      tenant_id: context.tenant_id || 'unknown',
      instance_id: context.instance_id || 'unknown',
      jid: context.jid || 'unknown',
      messageId: context.messageId || 'unknown',
      attempt: context.attempt || 1,
      ...context
    };

    baseLogger.error({
      event: 'whatsapp_error',
      error: error.message,
      stack: error.stack,
      ...requiredContext
    }, `WhatsApp Error: ${error.message}`);
  },

  // Log de erro de circuit breaker
  logCircuitBreakerError: (error, context = {}) => {
    baseLogger.warn({
      event: 'circuit_breaker_error',
      error: error.message,
      circuitBreaker: error.circuitBreaker,
      ...context
    }, `Circuit Breaker Error: ${error.message}`);
  },

  // Log de erro de retry
  logRetryError: (error, context = {}) => {
    baseLogger.warn({
      event: 'retry_error',
      error: error.message,
      attempt: context.attempt || 1,
      maxAttempts: context.maxAttempts || 3,
      backoffMs: context.backoffMs || 0,
      ...context
    }, `Retry Error (attempt ${context.attempt || 1}): ${error.message}`);
  },
  
  // Log de início do servidor
  logServerStart: (port, env) => {
    baseLogger.info({
      event: 'server_start',
      port,
      env,
      pid: process.pid,
    }, `🚀 Servidor iniciado na porta ${port} (${env})`);
  },
  
  // Log de inicialização do WhatsApp
  logWhatsAppInit: (status) => {
    baseLogger.info({
      event: 'whatsapp_init',
      status,
    }, `📱 WhatsApp ${status}`);
  },
};

module.exports = {
  logger,
  requestIdMiddleware,
  createRequestLogger,
};
