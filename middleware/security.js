/**
 * Middleware de segurança com Helmet
 * @fileoverview Configuração de headers de segurança usando Helmet
 */

const helmet = require('helmet');

/**
 * Configuração de Content Security Policy (CSP)
 * @returns {Object} Configuração do CSP
 */
function getCSPConfig() {
  const allowedOrigins = process.env.CORS_ORIGINS 
    ? process.env.CORS_ORIGINS.split(',').map(origin => origin.trim())
    : ['http://localhost:3000', 'http://localhost:5173'];

  return {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: [
        "'self'", 
        "'unsafe-inline'", 
        "https://fonts.googleapis.com",
        "https://cdn.jsdelivr.net",
        "https://cdnjs.cloudflare.com"
      ],
      scriptSrc: [
        "'self'",
        "'unsafe-inline'", // Necessário para scripts inline
        "https://cdn.jsdelivr.net",
        "https://unpkg.com",
        "https://cdnjs.cloudflare.com"
      ],
      fontSrc: [
        "'self'", 
        "https://fonts.gstatic.com",
        "https://cdn.jsdelivr.net",
        "https://cdnjs.cloudflare.com"
      ],
      imgSrc: [
        "'self'",
        "data:",
        "blob:",
        "https:",
        "http:"
      ],
      connectSrc: [
        "'self'",
        "ws:",
        "wss:",
        "https://cdn.jsdelivr.net",
        "https://cdnjs.cloudflare.com",
        "https://unpkg.com",
        ...allowedOrigins.map(origin => origin.replace('http://', 'ws://').replace('https://', 'wss://'))
      ],
      mediaSrc: ["'self'", "blob:", "data:"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      frameAncestors: ["'none'"      ],
      scriptSrcAttr: [
        "'unsafe-inline'" // Permitir event handlers inline
      ],
      formAction: ["'self'"]
    }
  };
}

/**
 * Configuração de HSTS (HTTP Strict Transport Security)
 * @returns {Object} Configuração do HSTS
 */
function getHSTSConfig() {
  return {
    maxAge: 15552000, // 180 dias em segundos
    includeSubDomains: true,
    preload: process.env.NODE_ENV === 'production'
  };
}

/**
 * Middleware de segurança principal usando Helmet
 * @returns {Function} Middleware do Helmet
 */
function getSecurityMiddleware() {
  return helmet({
    // Content Security Policy
    contentSecurityPolicy: getCSPConfig(),
    
    // HTTP Strict Transport Security
    hsts: getHSTSConfig(),
    
    // X-Content-Type-Options: nosniff
    noSniff: true,
    
    // X-Frame-Options: DENY
    frameguard: { action: 'deny' },
    
    // X-XSS-Protection
    xssFilter: true,
    
    // Referrer Policy
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    
    // Hide X-Powered-By
    hidePoweredBy: true,
    
    // Cross-Origin Embedder Policy
    crossOriginEmbedderPolicy: false, // Desabilitado para compatibilidade com WhatsApp Web
    
    // Cross-Origin Opener Policy
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    
    // Cross-Origin Resource Policy
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    
    // Permissions Policy (anteriormente Feature Policy)
    permissionsPolicy: {
      camera: [],
      microphone: [],
      geolocation: [],
      payment: [],
      usb: [],
      accelerometer: [],
      gyroscope: [],
      magnetometer: [],
      fullscreen: ["'self'"]
    }
  });
}

/**
 * Middleware para log de headers de segurança
 * @param {Object} req - Request object
 * @param {Object} res - Response object
 * @param {Function} next - Next function
 */
function securityHeadersLogger(req, res, next) {
  const originalSend = res.send;
  
  res.send = function(data) {
    // Log dos headers de segurança aplicados
    const securityHeaders = {
      'content-security-policy': res.getHeader('content-security-policy'),
      'strict-transport-security': res.getHeader('strict-transport-security'),
      'x-content-type-options': res.getHeader('x-content-type-options'),
      'x-frame-options': res.getHeader('x-frame-options'),
      'x-xss-protection': res.getHeader('x-xss-protection'),
      'referrer-policy': res.getHeader('referrer-policy'),
      'cross-origin-opener-policy': res.getHeader('cross-origin-opener-policy'),
      'cross-origin-resource-policy': res.getHeader('cross-origin-resource-policy'),
      'permissions-policy': res.getHeader('permissions-policy')
    };
    
    console.log('Security headers aplicados', {
      url: req.url,
      method: req.method,
      headers: securityHeaders
    });
    
    return originalSend.call(this, data);
  };
  
  next();
}

/**
 * Middleware para validar headers de segurança em produção
 * @param {Object} req - Request object
 * @param {Object} res - Response object
 * @param {Function} next - Next function
 */
function validateSecurityHeaders(req, res, next) {
  if (process.env.NODE_ENV === 'production') {
    // Validar se requisições HTTPS estão sendo feitas
    if (req.header('x-forwarded-proto') && req.header('x-forwarded-proto') !== 'https') {
      console.warn('Requisição HTTP em produção detectada', {
        url: req.url,
        forwardedProto: req.header('x-forwarded-proto'),
        ip: req.ip
      });
    }
    
    // Validar User-Agent suspeito
    const userAgent = req.get('User-Agent');
    if (userAgent && (userAgent.includes('bot') || userAgent.includes('crawler'))) {
      console.log('Bot/crawler detectado', {
        userAgent,
        url: req.url,
        ip: req.ip
      });
    }
  }
  
  next();
}

module.exports = {
  getSecurityMiddleware,
  securityHeadersLogger,
  validateSecurityHeaders,
  getCSPConfig,
  getHSTSConfig
};

