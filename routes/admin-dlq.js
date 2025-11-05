/**
 * Rotas Admin para DLQ (Dead Letter Queue)
 * @fileoverview Endpoints para gerenciar mensagens na fila de falhas definitivas
 */

const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { dbUtils } = require('../database/database');
const MessageStateService = require('../services/messageStateService');
const { logger } = require('../utils/logger');

const messageStateService = new MessageStateService();

/**
 * GET /admin/dlq
 * Listar mensagens na DLQ
 */
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      status = 'pending',
      reason = null,
      startDate = null,
      endDate = null
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const limitNum = parseInt(limit);

    // Construir query dinâmica
    let whereConditions = ['1=1'];
    let params = [];

    if (status && status !== 'all') {
      whereConditions.push('dlq.status = ?');
      params.push(status);
    }

    if (reason) {
      whereConditions.push('dlq.reason = ?');
      params.push(reason);
    }

    if (startDate) {
      whereConditions.push('dlq.createdAt >= ?');
      params.push(new Date(startDate));
    }

    if (endDate) {
      whereConditions.push('dlq.createdAt <= ?');
      params.push(new Date(endDate));
    }

    const whereClause = whereConditions.join(' AND ');

    // Query principal
    const query = `
      SELECT 
        dlq.id,
        dlq.msgId,
        dlq.reason,
        dlq.payload,
        dlq.errorDetails,
        dlq.originalAttempts,
        dlq.createdAt,
        dlq.reprocessedAt,
        dlq.reprocessedBy,
        dlq.status,
        m.conversation_id,
        m.jid,
        m.body,
        m.message_type,
        m.direction,
        m.attempts as current_attempts,
        m.state as current_state,
        c.contact_name,
        c.contact_number,
        u.username as reprocessed_by_username
      FROM messages_dlq dlq
      LEFT JOIN messages m ON dlq.msgId = m.id
      LEFT JOIN conversations c ON m.conversation_id = c.id
      LEFT JOIN users u ON dlq.reprocessedBy = u.id
      WHERE ${whereClause}
      ORDER BY dlq.createdAt DESC
      LIMIT ? OFFSET ?
    `;

    params.push(limitNum, offset);

    const messages = await dbUtils.all(query, params);

    // Contar total
    const countQuery = `
      SELECT COUNT(*) as total
      FROM messages_dlq dlq
      LEFT JOIN messages m ON dlq.msgId = m.id
      WHERE ${whereClause}
    `;

    const countParams = params.slice(0, -2); // Remove limit e offset
    const countResult = await dbUtils.get(countQuery, countParams);
    const total = countResult.total;

    // Estatísticas por razão
    const reasonStats = await dbUtils.all(`
      SELECT 
        reason,
        COUNT(*) as count,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
        COUNT(CASE WHEN status = 'reprocessed' THEN 1 END) as reprocessed
      FROM messages_dlq
      GROUP BY reason
      ORDER BY count DESC
    `);

    // Estatísticas por status
    const statusStats = await dbUtils.all(`
      SELECT 
        status,
        COUNT(*) as count
      FROM messages_dlq
      GROUP BY status
      ORDER BY count DESC
    `);

    logger.info(`DLQ listada`, {
      page,
      limit,
      status,
      reason,
      total,
      returned: messages.length
    });

    res.json({
      success: true,
      data: {
        messages: messages.map(msg => ({
          ...msg,
          payload: typeof msg.payload === 'string' ? JSON.parse(msg.payload) : msg.payload
        })),
        pagination: {
          page: parseInt(page),
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        },
        statistics: {
          byReason: reasonStats,
          byStatus: statusStats
        }
      }
    });

  } catch (error) {
    logger.error('Erro ao listar DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * GET /admin/dlq/:id
 * Obter detalhes de uma mensagem na DLQ
 */
router.get('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const message = await dbUtils.get(`
      SELECT 
        dlq.*,
        m.*,
        c.contact_name,
        c.contact_number,
        c.conversation_type,
        u.username as reprocessed_by_username
      FROM messages_dlq dlq
      LEFT JOIN messages m ON dlq.msgId = m.id
      LEFT JOIN conversations c ON m.conversation_id = c.id
      LEFT JOIN users u ON dlq.reprocessedBy = u.id
      WHERE dlq.id = ?
    `, [id]);

    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Mensagem não encontrada na DLQ'
      });
    }

    // Parse do payload se for string
    if (typeof message.payload === 'string') {
      message.payload = JSON.parse(message.payload);
    }

    logger.info(`Detalhes da DLQ obtidos`, { dlqId: id });

    res.json({
      success: true,
      data: message
    });

  } catch (error) {
    logger.error('Erro ao obter detalhes da DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * POST /admin/dlq/reprocess/:id
 * Reprocessar mensagem da DLQ
 */
router.post('/reprocess/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    // Verificar se a mensagem existe na DLQ
    const dlqMessage = await dbUtils.get(
      'SELECT * FROM messages_dlq WHERE id = ? AND status = ?',
      [id, 'pending']
    );

    if (!dlqMessage) {
      return res.status(404).json({
        success: false,
        message: 'Mensagem não encontrada na DLQ ou já foi reprocessada'
      });
    }

    // Verificar se a mensagem original ainda existe
    const originalMessage = await dbUtils.get(
      'SELECT * FROM messages WHERE id = ?',
      [dlqMessage.msgId]
    );

    if (!originalMessage) {
      return res.status(404).json({
        success: false,
        message: 'Mensagem original não encontrada'
      });
    }

    // Reprocessar usando a função do banco
    const reprocessResult = await dbUtils.run(
      'SELECT reprocess_dlq_message(?, ?) as success',
      [id, userId]
    );

    if (!reprocessResult.success) {
      return res.status(400).json({
        success: false,
        message: 'Falha ao reprocessar mensagem'
      });
    }

    logger.info(`Mensagem reprocessada da DLQ`, {
      dlqId: id,
      messageId: dlqMessage.msgId,
      reprocessedBy: userId
    });

    res.json({
      success: true,
      message: 'Mensagem reprocessada com sucesso',
      data: {
        dlqId: id,
        messageId: dlqMessage.msgId,
        reprocessedAt: new Date(),
        reprocessedBy: userId
      }
    });

  } catch (error) {
    logger.error('Erro ao reprocessar mensagem da DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * POST /admin/dlq/reprocess-batch
 * Reprocessar múltiplas mensagens da DLQ
 */
router.post('/reprocess-batch', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { ids, reason = null } = req.body;
    const userId = req.user.id;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Lista de IDs é obrigatória'
      });
    }

    if (ids.length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Máximo de 100 mensagens por lote'
      });
    }

    // Filtrar por razão se especificada
    let whereClause = 'id IN (' + ids.map(() => '?').join(',') + ') AND status = ?';
    let params = [...ids, 'pending'];

    if (reason) {
      whereClause += ' AND reason = ?';
      params.push(reason);
    }

    // Buscar mensagens elegíveis
    const eligibleMessages = await dbUtils.all(
      `SELECT id, msgId FROM messages_dlq WHERE ${whereClause}`,
      params
    );

    if (eligibleMessages.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Nenhuma mensagem elegível para reprocessamento'
      });
    }

    // Reprocessar em lote
    const results = {
      success: 0,
      failed: 0,
      errors: []
    };

    for (const dlqMessage of eligibleMessages) {
      try {
        const reprocessResult = await dbUtils.run(
          'SELECT reprocess_dlq_message(?, ?) as success',
          [dlqMessage.id, userId]
        );

        if (reprocessResult.success) {
          results.success++;
        } else {
          results.failed++;
          results.errors.push({
            dlqId: dlqMessage.id,
            messageId: dlqMessage.msgId,
            error: 'Falha na função de reprocessamento'
          });
        }
      } catch (error) {
        results.failed++;
        results.errors.push({
          dlqId: dlqMessage.id,
          messageId: dlqMessage.msgId,
          error: error.message
        });
      }
    }

    logger.info(`Lote de mensagens reprocessado da DLQ`, {
      total: eligibleMessages.length,
      success: results.success,
      failed: results.failed,
      reprocessedBy: userId
    });

    res.json({
      success: true,
      message: `Reprocessamento concluído: ${results.success} sucessos, ${results.failed} falhas`,
      data: results
    });

  } catch (error) {
    logger.error('Erro ao reprocessar lote da DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * DELETE /admin/dlq/:id
 * Marcar mensagem como falha permanente (não será mais reprocessada)
 */
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    // Verificar se a mensagem existe
    const dlqMessage = await dbUtils.get(
      'SELECT * FROM messages_dlq WHERE id = ?',
      [id]
    );

    if (!dlqMessage) {
      return res.status(404).json({
        success: false,
        message: 'Mensagem não encontrada na DLQ'
      });
    }

    // Marcar como falha permanente
    await dbUtils.run(
      'UPDATE messages_dlq SET status = ? WHERE id = ?',
      ['permanent_failure', id]
    );

    logger.info(`Mensagem marcada como falha permanente na DLQ`, {
      dlqId: id,
      messageId: dlqMessage.msgId
    });

    res.json({
      success: true,
      message: 'Mensagem marcada como falha permanente'
    });

  } catch (error) {
    logger.error('Erro ao marcar mensagem como falha permanente:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * GET /admin/dlq/stats
 * Obter estatísticas da DLQ
 */
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { days = 7 } = req.query;

    // Estatísticas gerais
    const generalStats = await dbUtils.get(`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
        COUNT(CASE WHEN status = 'reprocessed' THEN 1 END) as reprocessed,
        COUNT(CASE WHEN status = 'permanent_failure' THEN 1 END) as permanent_failure
      FROM messages_dlq
      WHERE createdAt >= CURRENT_DATE - INTERVAL '${parseInt(days)} days'
    `);

    // Estatísticas por razão
    const reasonStats = await dbUtils.all(`
      SELECT 
        reason,
        COUNT(*) as count,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
        COUNT(CASE WHEN status = 'reprocessed' THEN 1 END) as reprocessed
      FROM messages_dlq
      WHERE createdAt >= CURRENT_DATE - INTERVAL '${parseInt(days)} days'
      GROUP BY reason
      ORDER BY count DESC
    `);

    // Estatísticas por dia
    const dailyStats = await dbUtils.all(`
      SELECT 
        DATE(createdAt) as date,
        COUNT(*) as total,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
        COUNT(CASE WHEN status = 'reprocessed' THEN 1 END) as reprocessed
      FROM messages_dlq
      WHERE createdAt >= CURRENT_DATE - INTERVAL '${parseInt(days)} days'
      GROUP BY DATE(createdAt)
      ORDER BY date DESC
    `);

    // Top mensagens com mais tentativas
    const topAttempts = await dbUtils.all(`
      SELECT 
        dlq.id,
        dlq.msgId,
        dlq.reason,
        dlq.originalAttempts,
        dlq.createdAt,
        m.jid,
        c.contact_name,
        c.contact_number
      FROM messages_dlq dlq
      LEFT JOIN messages m ON dlq.msgId = m.id
      LEFT JOIN conversations c ON m.conversation_id = c.id
      WHERE dlq.createdAt >= CURRENT_DATE - INTERVAL '${parseInt(days)} days'
      ORDER BY dlq.originalAttempts DESC
      LIMIT 10
    `);

    logger.info(`Estatísticas da DLQ obtidas`, { days });

    res.json({
      success: true,
      data: {
        general: generalStats,
        byReason: reasonStats,
        daily: dailyStats,
        topAttempts: topAttempts
      }
    });

  } catch (error) {
    logger.error('Erro ao obter estatísticas da DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

/**
 * POST /admin/dlq/cleanup
 * Limpar mensagens antigas da DLQ
 */
router.post('/cleanup', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { daysOld = 30, dryRun = false } = req.body;

    if (daysOld < 7) {
      return res.status(400).json({
        success: false,
        message: 'Mínimo de 7 dias para limpeza'
      });
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - parseInt(daysOld));

    // Buscar mensagens para limpeza
    const messagesToClean = await dbUtils.all(
      `SELECT id, msgId, reason, createdAt 
       FROM messages_dlq 
       WHERE createdAt < ? AND status = 'permanent_failure'`,
      [cutoffDate]
    );

    if (messagesToClean.length === 0) {
      return res.json({
        success: true,
        message: 'Nenhuma mensagem elegível para limpeza',
        data: { cleaned: 0 }
      });
    }

    if (dryRun) {
      return res.json({
        success: true,
        message: `Modo simulação: ${messagesToClean.length} mensagens seriam removidas`,
        data: { 
          wouldClean: messagesToClean.length,
          cutoffDate: cutoffDate.toISOString()
        }
      });
    }

    // Executar limpeza
    const result = await dbUtils.run(
      'DELETE FROM messages_dlq WHERE createdAt < ? AND status = ?',
      [cutoffDate, 'permanent_failure']
    );

    logger.info(`Limpeza da DLQ executada`, {
      daysOld,
      cleaned: result.changes,
      cutoffDate: cutoffDate.toISOString()
    });

    res.json({
      success: true,
      message: `${result.changes} mensagens removidas da DLQ`,
      data: { 
        cleaned: result.changes,
        cutoffDate: cutoffDate.toISOString()
      }
    });

  } catch (error) {
    logger.error('Erro na limpeza da DLQ:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

module.exports = router;
