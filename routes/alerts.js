/**
 * Rotas de Alertas
 * @fileoverview Endpoints para receber e gerenciar alertas do Alertmanager
 */

const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const logger = require('../utils/logger');

/**
 * POST /api/alerts/webhook
 * Webhook para receber alertas do Alertmanager
 */
router.post('/webhook', (req, res) => {
  try {
    const alertData = req.body;
    
    logger.info('Webhook de alerta recebido do Alertmanager', {
      receiver: alertData.receiver,
      status: alertData.status,
      groupLabels: alertData.groupLabels,
      alertCount: alertData.alerts?.length || 0
    });
    
    // Processar cada alerta
    if (alertData.alerts && alertData.alerts.length > 0) {
      alertData.alerts.forEach((alert, index) => {
        const alertInfo = {
          alertname: alert.labels.alertname,
          status: alert.status,
          severity: alert.labels.severity,
          service: alert.labels.service,
          instance: alert.labels.instance,
          summary: alert.annotations.summary,
          description: alert.annotations.description,
          startsAt: alert.startsAt,
          endsAt: alert.endsAt,
          fingerprint: alert.fingerprint
        };
        
        if (alert.status === 'firing') {
          logger.warn('Alerta ativado', alertInfo);
          // Aqui você pode adicionar lógica para:
          // - Salvar no banco de dados
          // - Enviar notificação adicional
          // - Executar ação automática
        } else if (alert.status === 'resolved') {
          logger.info('Alerta resolvido', alertInfo);
          // Aqui você pode adicionar lógica para:
          // - Marcar como resolvido no banco
          // - Enviar notificação de resolução
          // - Executar ação de limpeza
        }
      });
    }
    
    res.status(200).json({
      success: true,
      message: 'Alerta processado com sucesso',
      processed: alertData.alerts?.length || 0
    });
    
  } catch (error) {
    logger.error('Erro ao processar webhook de alerta:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * POST /api/alerts/test
 * Endpoint para testar webhook de alertas
 */
router.post('/test', authenticateToken, requireAdmin, (req, res) => {
  try {
    const testAlert = {
      receiver: 'test-receiver',
      status: 'firing',
      groupLabels: {
        alertname: 'TestAlert',
        service: 'test'
      },
      alerts: [{
        status: 'firing',
        labels: {
          alertname: 'TestAlert',
          severity: 'warning',
          service: 'test',
          instance: 'test-instance'
        },
        annotations: {
          summary: 'Teste de alerta',
          description: 'Este é um alerta de teste gerado manualmente'
        },
        startsAt: new Date().toISOString(),
        fingerprint: 'test-fingerprint'
      }]
    };
    
    logger.info('Teste de alerta executado', {
      user: req.user.username,
      alertname: testAlert.alerts[0].labels.alertname
    });
    
    res.json({
      success: true,
      message: 'Alerta de teste enviado com sucesso',
      alert: testAlert
    });
    
  } catch (error) {
    logger.error('Erro no teste de alerta:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/alerts/status
 * Status dos alertas ativos
 */
router.get('/status', authenticateToken, requireAdmin, async (req, res) => {
  try {
    // Aqui você pode implementar lógica para:
    // - Buscar alertas ativos no banco de dados
    // - Consultar API do Alertmanager
    // - Retornar estatísticas de alertas
    
    const alertStatus = {
      active: 0,
      resolved: 0,
      critical: 0,
      warning: 0,
      info: 0,
      byService: {},
      lastUpdated: new Date().toISOString()
    };
    
    res.json({
      success: true,
      data: alertStatus,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Erro ao obter status dos alertas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/alerts/history
 * Histórico de alertas
 */
router.get('/history', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { limit = 50, service, severity, status } = req.query;
    
    // Aqui você pode implementar lógica para:
    // - Buscar histórico no banco de dados
    // - Aplicar filtros
    // - Paginação
    
    const history = {
      alerts: [],
      total: 0,
      filters: {
        limit: parseInt(limit),
        service,
        severity,
        status
      }
    };
    
    res.json({
      success: true,
      data: history,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Erro ao obter histórico de alertas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * POST /api/alerts/silence
 * Silenciar alertas (supressão temporária)
 */
router.post('/silence', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { alertname, service, instance, duration, reason } = req.body;
    
    if (!alertname || !duration) {
      return res.status(400).json({
        success: false,
        message: 'alertname e duration são obrigatórios'
      });
    }
    
    // Aqui você pode implementar lógica para:
    // - Criar silenciamento no Alertmanager
    // - Salvar no banco de dados
    // - Enviar comando para Alertmanager API
    
    const silence = {
      id: `silence-${Date.now()}`,
      alertname,
      service,
      instance,
      duration,
      reason,
      createdBy: req.user.username,
      createdAt: new Date().toISOString()
    };
    
    logger.info('Silenciamento de alerta criado', {
      user: req.user.username,
      alertname,
      service,
      duration
    });
    
    res.json({
      success: true,
      message: 'Silenciamento criado com sucesso',
      data: silence
    });
    
  } catch (error) {
    logger.error('Erro ao criar silenciamento:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * DELETE /api/alerts/silence/:id
 * Remover silenciamento
 */
router.delete('/silence/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    
    // Aqui você pode implementar lógica para:
    // - Remover silenciamento do Alertmanager
    // - Atualizar banco de dados
    
    logger.info('Silenciamento removido', {
      user: req.user.username,
      silenceId: id
    });
    
    res.json({
      success: true,
      message: 'Silenciamento removido com sucesso',
      id
    });
    
  } catch (error) {
    logger.error('Erro ao remover silenciamento:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/alerts/silences
 * Listar silenciamentos ativos
 */
router.get('/silences', authenticateToken, requireAdmin, (req, res) => {
  try {
    // Aqui você pode implementar lógica para:
    // - Buscar silenciamentos no Alertmanager
    // - Retornar lista formatada
    
    const silences = {
      active: [],
      expired: []
    };
    
    res.json({
      success: true,
      data: silences,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Erro ao listar silenciamentos:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/alerts/config
 * Configuração de alertas
 */
router.get('/config', authenticateToken, requireAdmin, (req, res) => {
  try {
    const config = {
      alertmanager: {
        url: process.env.ALERTMANAGER_URL || 'http://localhost:9093',
        enabled: process.env.ALERTMANAGER_ENABLED !== 'false'
      },
      prometheus: {
        url: process.env.PROMETHEUS_URL || 'http://localhost:9090',
        rulesUrl: `${process.env.PROMETHEUS_URL || 'http://localhost:9090'}/api/v1/rules`
      },
      notifications: {
        email: process.env.ALERT_EMAIL_ENABLED !== 'false',
        slack: process.env.ALERT_SLACK_ENABLED !== 'false',
        webhook: process.env.ALERT_WEBHOOK_ENABLED !== 'false'
      }
    };
    
    res.json({
      success: true,
      data: config,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Erro ao obter configuração de alertas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

module.exports = router;

