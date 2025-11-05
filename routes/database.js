const express = require('express');
const router = express.Router();
const { dbUtils } = require('../database/database');
const { getPrismaClient, isConnected, getStats, getInfo } = require('../database/postgres');
const fs = require('fs');
const path = require('path');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

// Verificar status do banco de dados
router.get('/status', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 Verificando status do banco de dados PostgreSQL...');
    
    // Testar conexão com PostgreSQL
    const connected = await isConnected();
    
    if (!connected) {
      throw new Error('Falha na conexão com PostgreSQL');
    }

    // Obter informações do banco
    const info = await getInfo();

    console.log('✅ Status do banco PostgreSQL:', info);

    res.json({
      success: true,
      data: info
    });

  } catch (error) {
    console.error('❌ Erro ao verificar status do banco PostgreSQL:', error);
    
    res.json({
      success: false,
      message: error.message,
      data: {
        connected: false,
        error: error.message,
        lastCheck: new Date().toISOString()
      }
    });
  }
});

// Obter estatísticas do banco
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('📊 Obtendo estatísticas do banco PostgreSQL...');

    const stats = await getStats();

    // Obter estatísticas adicionais
    const prisma = getPrismaClient();

    // Mensagens por tipo
    const messagesByType = await prisma.message.groupBy({
      by: ['mediaType'],
      _count: {
        id: true
      }
    });
    stats.messagesByType = messagesByType.reduce((acc, row) => {
      acc[row.mediaType || 'text'] = row._count.id;
      return acc;
    }, {});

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

    // Mensagens por dia (últimos 7 dias)
    const messagesByDay = await prisma.$queryRaw`
      SELECT 
        DATE(created_at) as date,
        COUNT(*) as count
      FROM messages 
      WHERE created_at > NOW() - INTERVAL '7 days'
      GROUP BY DATE(created_at)
      ORDER BY date DESC
    `;
    stats.messagesByDay = messagesByDay;

    console.log('✅ Estatísticas PostgreSQL obtidas:', stats);

    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    console.error('❌ Erro ao obter estatísticas PostgreSQL:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Verificar integridade do banco
router.post('/check-integrity', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 Verificando integridade do banco PostgreSQL...');

    const prisma = getPrismaClient();
    const results = {};

    // Verificação básica de integridade
    const integrity = await prisma.$queryRaw`SELECT 1 as test`;
    results.integrity = integrity ? 'OK' : 'ERRO';

    // Verificar mensagens órfãs
    const orphanMessages = await prisma.message.count({
      where: {
        conversation: null
      }
    });
    results.orphanMessages = orphanMessages;

    // Verificar conversas vazias
    const emptyConversations = await prisma.conversation.count({
      where: {
        messages: {
          none: {}
        }
      }
    });
    results.emptyConversations = emptyConversations;

    // Verificar contadores incorretos (simplificado para PostgreSQL)
    const incorrectCounters = await prisma.$queryRaw`
      SELECT COUNT(*) as count
      FROM conversations c
      LEFT JOIN (
        SELECT conversation_id, COUNT(*) as actual_count
        FROM messages
        WHERE direction = 'in' AND status != 'read'
        GROUP BY conversation_id
      ) m ON c.id = m.conversation_id
      WHERE c.unread_count != COALESCE(m.actual_count, 0)
    `;
    results.incorrectCounters = parseInt(incorrectCounters[0].count);

    console.log('✅ Verificação de integridade PostgreSQL concluída:', results);

    res.json({
      success: true,
      data: results
    });

  } catch (error) {
    console.error('❌ Erro na verificação de integridade PostgreSQL:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Corrigir problemas de integridade
router.post('/fix-integrity', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔧 Corrigindo problemas de integridade PostgreSQL...');

    const prisma = getPrismaClient();
    const fixes = {};

    // Corrigir contadores de mensagens não lidas
    const conversations = await prisma.conversation.findMany({
      select: { id: true }
    });
    
    let fixedCounters = 0;
    for (const conv of conversations) {
      const unreadCount = await prisma.message.count({
        where: {
          conversationId: conv.id,
          direction: 'in',
          status: {
            not: 'read'
          }
        }
      });

      await prisma.conversation.update({
        where: { id: conv.id },
        data: { unreadCount: unreadCount }
      });

      if (unreadCount > 0) {
        fixedCounters++;
      }
    }

    fixes.fixedCounters = fixedCounters;

    // Atualizar última mensagem das conversas
    let updatedConversations = 0;
    for (const conv of conversations) {
      const lastMessage = await prisma.message.findFirst({
        where: { conversationId: conv.id },
        orderBy: { createdAt: 'desc' },
        select: {
          body: true,
          createdAt: true,
          direction: true
        }
      });

      if (lastMessage) {
        await prisma.conversation.update({
          where: { id: conv.id },
          data: {
            lastMessagePreview: lastMessage.body,
            lastMessageAt: lastMessage.createdAt,
            updatedAt: new Date()
          }
        });
        updatedConversations++;
      }
    }

    fixes.updatedConversations = updatedConversations;

    console.log('✅ Correções PostgreSQL aplicadas:', fixes);

    res.json({
      success: true,
      data: fixes
    });

  } catch (error) {
    console.error('❌ Erro ao corrigir integridade PostgreSQL:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Função auxiliar para formatar bytes
function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

module.exports = router;
