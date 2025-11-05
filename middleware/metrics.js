/**
 * Middleware de Métricas HTTP
 * 
 * Middleware para capturar métricas de requisições HTTP automaticamente.
 * Registra contadores e histogramas de duração para todas as requisições.
 * 
 * @author Diego
 * @version 1.0.0
 */

const { recordHttpRequest } = require('../services/metricsService');

/**
 * Middleware para capturar métricas de requisições HTTP
 * @param {Object} req - Objeto de requisição
 * @param {Object} res - Objeto de resposta
 * @param {Function} next - Próxima função middleware
 */
function metricsMiddleware(req, res, next) {
  const startTime = Date.now();
  
  // Capturar informações da requisição
  const method = req.method;
  const route = req.route?.path || req.path;
  
  // Interceptar o evento 'finish' da resposta
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const statusCode = res.statusCode;
    
    // Registrar métricas da requisição
    recordHttpRequest({
      method,
      route,
      statusCode,
      duration
    });
  });
  
  next();
}

module.exports = {
  metricsMiddleware
};
