/**
 * Middleware de CORS restrito e seguro
 * @fileoverview Configuração de CORS baseada em variáveis de ambiente com validação de tenant
 */

const cors = require('cors');
const logger = require('../utils/logger');

/**
 * Configuração de CORS baseada na variável CORS_ORIGINS
 * @returns {Object} Configuração do CORS
 */
function getCorsConfig() {
  const allowedOrigins = process.env.CORS_ORIGINS 
    ? process.env.CORS_ORIGINS.split(',').map(origin => origin.trim())
    : ['http://localhost:3000', 'http://localhost:4000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:4000', 'http://127.0.0.1:5173'];

  return {
    origin: (origin, callback) => {
      // Permitir requisições sem Origin (navegação direta, curl, healthchecks)
      if (!origin) {
        return callback(null, true);
      }
      
      // Validar formato da origin
      try {
        const url = new URL(origin);
        if (!['http:', 'https:'].includes(url.protocol)) {
          console.warn('Protocolo não permitido', { origin, protocol: url.protocol });
          return callback(new Error(`Protocolo ${url.protocol} não permitido`));
        }
      } catch (error) {
        console.warn('Origin inválida', { origin, error: error.message });
        return callback(new Error('Origin inválida'));
      }
      
      if (allowedOrigins.includes(origin)) {
        console.log('Origin permitida', { origin });
        callback(null, true);
      } else {
        console.warn('Origin não permitida', { origin, allowedOrigins });
        callback(new Error(`Origin ${origin} não permitida pelo CORS`));
      }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [
      'Content-Type', 
      'Authorization', 
      'X-Request-ID',
      'X-Tenant-ID',
      'X-User-ID',
      'X-Requested-With'
    ],
    exposedHeaders: ['X-Request-ID', 'X-Total-Count'],
    credentials: true,
    optionsSuccessStatus: 200,
    maxAge: 86400 // 24 horas
  };
}

/**
 * Middleware de CORS para Socket.IO
 * @returns {Object} Configuração do CORS para Socket.IO
 */
function getSocketCorsConfig() {
  const allowedOrigins = process.env.CORS_ORIGINS 
    ? process.env.CORS_ORIGINS.split(',').map(origin => origin.trim())
    : ['http://localhost:3000', 'http://localhost:4000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:4000', 'http://127.0.0.1:5173'];

  return {
    origin: (origin, callback) => {
      if (!origin) {
        if (process.env.NODE_ENV === 'development') {
          return callback(null, true);
        }
        return callback(new Error('Origin é obrigatória para Socket.IO'));
      }
      
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        console.warn('Origin Socket.IO não permitida', { origin });
        callback(new Error(`Origin ${origin} não permitida para Socket.IO`));
      }
    },
    methods: ['GET', 'POST'],
    credentials: true
  };
}

/**
 * Middleware para validar tenant via header
 * @param {Object} req - Request object
 * @param {Object} res - Response object
 * @param {Function} next - Next function
 */
function validateTenantHeader(req, res, next) {
  const tenantId = req.headers['x-tenant-id'];
  
  if (tenantId) {
    // Validar formato UUID
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(tenantId)) {
      console.warn('Tenant ID inválido no header', { tenantId, ip: req.ip });
      return res.status(400).json({
        success: false,
        message: 'Tenant ID inválido'
      });
    }
    
    req.tenantId = tenantId;
  }
  
  next();
}

module.exports = {
  cors: cors(getCorsConfig()),
  socketCors: getSocketCorsConfig(),
  validateTenantHeader,
  getCorsConfig,
  getSocketCorsConfig
};
