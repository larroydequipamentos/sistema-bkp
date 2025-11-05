/**
 * Rotas de Métricas Prometheus
 * 
 * Endpoint para exposição de métricas no formato Prometheus.
 * Acessível em /metrics para coleta pelo Prometheus Server.
 * 
 * @author Diego
 * @version 1.0.0
 */

const express = require('express');
const { register } = require('../services/metricsService');
const { logger } = require('../utils/logger');

const router = express.Router();

/**
 * GET /metrics
 * Endpoint principal para exposição de métricas Prometheus
 */
router.get('/', async (req, res) => {
  try {
    // Configurar headers para métricas Prometheus
    res.set('Content-Type', register.contentType);
    
    // Obter métricas do registro
    const metrics = await register.metrics();
    
    // Enviar métricas
    res.end(metrics);
    
    logger.debug('Métricas Prometheus expostas com sucesso');
    
  } catch (error) {
    logger.error('Erro ao expor métricas Prometheus:', error);
    res.status(500).json({
      error: 'Erro interno do servidor',
      message: 'Falha ao obter métricas'
    });
  }
});

/**
 * GET /metrics/json
 * Endpoint alternativo para métricas em formato JSON (para debug)
 */
router.get('/json', async (req, res) => {
  try {
    const metrics = await register.getMetricsAsJSON();
    
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      metrics: metrics
    });
    
  } catch (error) {
    logger.error('Erro ao obter métricas em JSON:', error);
    res.status(500).json({
      error: 'Erro interno do servidor',
      message: 'Falha ao obter métricas em JSON'
    });
  }
});

/**
 * GET /metrics/health
 * Endpoint de saúde para verificar se o serviço de métricas está funcionando
 */
router.get('/health', (req, res) => {
  try {
    res.json({
      success: true,
      service: 'metrics',
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    });
  } catch (error) {
    logger.error('Erro no health check de métricas:', error);
    res.status(500).json({
      success: false,
      service: 'metrics',
      status: 'unhealthy',
      error: error.message
    });
  }
});

module.exports = router;
