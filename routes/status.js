const express = require('express');
const router = express.Router();
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const { db, dbUtils } = require('../database/database');
const redisClient = require('../lib/redis');
const fs = require('fs');
const path = require('path');

// GET /api/status/database - Status do banco de dados
router.get('/database', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 Rota /api/status/database chamada');
  try {
    console.log('📊 Verificando status do banco de dados...');
    
    // Verificar se o banco está acessível
    const testQuery = await dbUtils.get('SELECT 1 as test');
    
    if (!testQuery) {
      throw new Error('Banco não respondeu');
    }
    
    // Obter informações do arquivo do banco
    const dbPath = path.join(__dirname, '..', 'database.db');
    let dbStats = null;
    
    try {
      dbStats = fs.statSync(dbPath);
    } catch (error) {
      console.warn('⚠️ Não foi possível obter estatísticas do arquivo do banco');
    }
    
    // Contar tabelas
    const tables = await dbUtils.all("SELECT name FROM sqlite_master WHERE type='table'");
    
    const status = {
      connected: true,
      filename: 'database.db',
      size: dbStats ? `${(dbStats.size / 1024 / 1024).toFixed(2)} MB` : 'N/A',
      tables: tables.length,
      lastCheck: new Date().toISOString()
    };
    
    console.log('✅ Status do banco verificado:', status);
    
    res.json({
      success: true,
      data: status
    });
    
  } catch (error) {
    console.error('❌ Erro ao verificar status do banco:', error);
    res.json({
      success: false,
      data: {
        connected: false,
        error: error.message,
        lastCheck: new Date().toISOString()
      }
    });
  }
});

// GET /api/status/system - Estatísticas do sistema
router.get('/system', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 Rota /api/status/system chamada');
  try {
    console.log('📊 Carregando estatísticas do sistema...');
    
    // Contar conversas
    const conversationsCount = await dbUtils.get('SELECT COUNT(*) as count FROM conversations');
    
    // Contar mensagens
    const messagesCount = await dbUtils.get('SELECT COUNT(*) as count FROM messages');
    
    // Contar fluxos
    const flowsCount = await dbUtils.get('SELECT COUNT(*) as count FROM flows');
    
    // Contar sequências de automação ativas
    const activeSequences = await dbUtils.get('SELECT COUNT(*) as count FROM automation_sequences WHERE ativo = 1');
    
    // Informações do servidor
    const serverInfo = {
      uptime: formatUptime(process.uptime()),
      nodeVersion: process.version,
      platform: process.platform,
      memory: {
        used: `${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB`,
        total: `${(process.memoryUsage().heapTotal / 1024 / 1024).toFixed(2)} MB`
      }
    };
    
    const stats = {
      conversations: conversationsCount.count,
      messages: messagesCount.count,
      flows: flowsCount.count,
      automation_active: activeSequences.count > 0,
      automation_sequences: activeSequences.count,
      server: serverInfo,
      lastUpdate: new Date().toISOString()
    };
    
    console.log('✅ Estatísticas carregadas:', stats);
    
    res.json({
      success: true,
      data: stats
    });
    
  } catch (error) {
    console.error('❌ Erro ao carregar estatísticas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// GET /api/status/redis - Status do Redis
router.get('/redis', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 Rota /api/status/redis chamada');
  try {
    console.log('📊 Verificando status do Redis...');
    
    const stats = await redisClient.getStats();
    
    console.log('✅ Status do Redis verificado:', stats);
    
    res.json({
      success: true,
      data: stats
    });
    
  } catch (error) {
    console.error('❌ Erro ao verificar status do Redis:', error);
    res.json({
      success: false,
      data: {
        connected: false,
        error: error.message,
        lastCheck: new Date().toISOString()
      }
    });
  }
});

// GET /api/status/readyz - Health check completo
router.get('/readyz', async (req, res) => {
  console.log('🔍 Rota /api/status/readyz chamada');
  try {
    const checks = {
      database: false,
      redis: false,
      whatsapp: {
        instances: [],
        totalInstances: 0,
        readyInstances: 0,
        connectedInstances: 0,
        qrPendingInstances: 0,
        errorInstances: 0
      },
      timestamp: new Date().toISOString()
    };
    
    // Verificar banco de dados
    try {
      const testQuery = await dbUtils.get('SELECT 1 as test');
      checks.database = !!testQuery;
    } catch (error) {
      console.warn('⚠️ Banco de dados não disponível:', error.message);
    }
    
    // Verificar Redis
    try {
      checks.redis = redisClient.isConnected();
    } catch (error) {
      console.warn('⚠️ Redis não disponível:', error.message);
    }
    
    // Verificar instâncias WhatsApp
    try {
      if (global.waProcessManager) {
        const instances = global.waProcessManager.getInstancesStatus();
        checks.whatsapp.instances = instances;
        checks.whatsapp.totalInstances = instances.length;
        checks.whatsapp.readyInstances = instances.filter(i => i.connected).length;
        checks.whatsapp.connectedInstances = instances.filter(i => i.status === 'ready').length;
        checks.whatsapp.qrPendingInstances = instances.filter(i => i.qrPending).length;
        checks.whatsapp.errorInstances = instances.filter(i => i.errors > 0).length;
      } else {
        // Fallback para sistema antigo
        const whatsappService = require('../services/whatsapp');
        const status = whatsappService.getStatus();
        checks.whatsapp.instances = [{
          id: 'main',
          status: status.ready ? 'ready' : (status.connected ? 'connected' : 'disconnected'),
          connected: status.ready,
          qrPending: status.qrCode ? true : false,
          errors: 0,
          messageCount: 0,
          uptime: process.uptime() * 1000,
          lastHealthCheck: new Date(),
          pid: process.pid,
          restartCount: 0
        }];
        checks.whatsapp.totalInstances = 1;
        checks.whatsapp.readyInstances = status.ready ? 1 : 0;
        checks.whatsapp.connectedInstances = status.ready ? 1 : 0;
        checks.whatsapp.qrPendingInstances = status.qrCode ? 1 : 0;
        checks.whatsapp.errorInstances = 0;
      }
    } catch (error) {
      console.warn('⚠️ Erro ao verificar instâncias WhatsApp:', error.message);
      checks.whatsapp.error = error.message;
    }
    
    const allHealthy = checks.database && checks.redis && checks.whatsapp.readyInstances > 0;
    const statusCode = allHealthy ? 200 : 503;
    
    res.status(statusCode).json({
      success: allHealthy,
      data: {
        ...checks,
        healthy: allHealthy,
        uptime: formatUptime(process.uptime())
      }
    });
    
  } catch (error) {
    console.error('❌ Erro no health check:', error);
    res.status(503).json({
      success: false,
      data: {
        healthy: false,
        error: error.message,
        timestamp: new Date().toISOString()
      }
    });
  }
});

// Função auxiliar para formatar uptime
function formatUptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  
  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  } else if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else {
    return `${minutes}m`;
  }
}

module.exports = router;
