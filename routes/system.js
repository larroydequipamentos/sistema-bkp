const express = require('express');
const router = express.Router();
const { dbUtils } = require('../database/database');
const { getPrismaClient, isConnected, getStats } = require('../database/postgres');
const whatsappService = require('../services/whatsapp');
const os = require('os');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

// Status geral do sistema
router.get('/status', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 Obtendo status geral do sistema...');

    const status = {
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      nodeVersion: process.version,
      platform: os.platform(),
      arch: os.arch(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        system: Math.round(os.totalmem() / 1024 / 1024 / 1024)
      },
      whatsapp: whatsappService.getStatus(),
      database: await getDatabaseStatus(),
      statistics: await getSystemStatistics()
    };

    console.log('✅ Status do sistema obtido');

    res.json({
      success: true,
      data: status
    });

  } catch (error) {
    console.error('❌ Erro ao obter status do sistema:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Estatísticas do sistema
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('📊 Obtendo estatísticas do sistema...');

    const stats = await getSystemStatistics();

    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    console.error('❌ Erro ao obter estatísticas:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Informações do servidor
router.get('/info', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('ℹ️ Obtendo informações do servidor...');

    const info = {
      nodeVersion: process.version,
      platform: os.platform(),
      arch: os.arch(),
      uptime: process.uptime(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        system: Math.round(os.totalmem() / 1024 / 1024 / 1024),
        free: Math.round(os.freemem() / 1024 / 1024 / 1024)
      },
      cpu: {
        cores: os.cpus().length,
        model: os.cpus()[0].model
      },
      loadAverage: os.loadavg(),
      networkInterfaces: Object.keys(os.networkInterfaces())
    };

    res.json({
      success: true,
      data: info
    });

  } catch (error) {
    console.error('❌ Erro ao obter informações do servidor:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Função auxiliar para obter status do banco
async function getDatabaseStatus() {
  try {
    const connected = await isConnected();
    return {
      connected: connected,
      lastCheck: new Date().toISOString()
    };
  } catch (error) {
    return {
      connected: false,
      error: error.message,
      lastCheck: new Date().toISOString()
    };
  }
}

// Função auxiliar para obter estatísticas do sistema
async function getSystemStatistics() {
  try {
    const stats = await getStats();

    // Obter estatísticas adicionais
    const prisma = getPrismaClient();

    // Conversas ativas (últimas 24 horas)
    const activeConversations = await prisma.message.groupBy({
      by: ['conversationId'],
      where: {
        createdAt: {
          gte: new Date(Date.now() - 24 * 60 * 60 * 1000)
        }
      },
      _count: {
        id: true
      }
    });
    stats.activeConversations = activeConversations.length;

    // Mensagens não lidas
    const unreadMessages = await prisma.message.count({
      where: {
        direction: 'in',
        status: {
          not: 'read'
        }
      }
    });
    stats.unreadMessages = unreadMessages;

    // Status do WhatsApp
    const whatsappStatus = whatsappService.getStatus();
    stats.whatsapp = {
      connected: whatsappStatus.connected,
      ready: whatsappStatus.ready,
      phoneNumber: whatsappStatus.phoneNumber
    };

    // Status dos serviços
    stats.services = {
      realtimeSync: whatsappService.realtimeSync ? whatsappService.realtimeSync.getStats() : null,
      messageStatus: whatsappService.messageStatusService ? whatsappService.messageStatusService.getStats() : null
    };

    return stats;

  } catch (error) {
    console.error('❌ Erro ao obter estatísticas PostgreSQL:', error);
    return {
      conversations: 0,
      messages: 0,
      users: 0,
      instances: 0,
      activeConversations: 0,
      unreadMessages: 0,
      error: error.message
    };
  }
}

module.exports = router;
