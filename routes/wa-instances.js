const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { logger } = require('../utils/logger');

/**
 * Rotas para gerenciar instâncias WhatsApp
 * Requer autenticação de admin
 */

// GET /api/wa-instances - Listar todas as instâncias
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!global.waProcessManager) {
      return res.status(503).json({
        success: false,
        message: 'Gerenciador de processos WhatsApp não disponível'
      });
    }

    const instances = global.waProcessManager.getInstancesStatus();
    
    logger.info({
      event: 'wa_instances_listed',
      userId: req.user.id,
      instanceCount: instances.length
    }, `Listando ${instances.length} instâncias WhatsApp`);

    res.json({
      success: true,
      data: {
        instances,
        total: instances.length,
        ready: instances.filter(i => i.connected).length,
        errors: instances.filter(i => i.errors > 0).length
      }
    });

  } catch (error) {
    logger.error({
      event: 'wa_instances_list_failed',
      userId: req.user.id,
      error: error.message
    }, `Falha ao listar instâncias: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// GET /api/wa-instances/:id - Obter status de instância específica
router.get('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!global.waProcessManager) {
      return res.status(503).json({
        success: false,
        message: 'Gerenciador de processos WhatsApp não disponível'
      });
    }

    const instance = global.waProcessManager.getInstanceStatus(id);
    
    if (!instance) {
      return res.status(404).json({
        success: false,
        message: `Instância ${id} não encontrada`
      });
    }

    logger.info({
      event: 'wa_instance_status_retrieved',
      userId: req.user.id,
      instanceId: id,
      status: instance.status
    }, `Status da instância ${id} obtido`);

    res.json({
      success: true,
      data: instance
    });

  } catch (error) {
    logger.error({
      event: 'wa_instance_status_failed',
      userId: req.user.id,
      instanceId: req.params.id,
      error: error.message
    }, `Falha ao obter status da instância: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// POST /api/wa-instances - Criar nova instância
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { instanceId, config = {} } = req.body;

    if (!instanceId) {
      return res.status(400).json({
        success: false,
        message: 'ID da instância é obrigatório'
      });
    }

    if (!global.waProcessManager) {
      return res.status(503).json({
        success: false,
        message: 'Gerenciador de processos WhatsApp não disponível'
      });
    }

    const instance = await global.waProcessManager.startInstance(instanceId, config);

    logger.info({
      event: 'wa_instance_created',
      userId: req.user.id,
      instanceId: instanceId,
      pid: instance.process.pid
    }, `Instância WhatsApp ${instanceId} criada (PID: ${instance.process.pid})`);

    res.status(201).json({
      success: true,
      data: {
        id: instanceId,
        status: instance.status,
        pid: instance.process.pid,
        startedAt: instance.startedAt
      },
      message: `Instância ${instanceId} criada com sucesso`
    });

  } catch (error) {
    logger.error({
      event: 'wa_instance_create_failed',
      userId: req.user.id,
      instanceId: req.body.instanceId,
      error: error.message
    }, `Falha ao criar instância: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// DELETE /api/wa-instances/:id - Parar instância
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!global.waProcessManager) {
      return res.status(503).json({
        success: false,
        message: 'Gerenciador de processos WhatsApp não disponível'
      });
    }

    await global.waProcessManager.stopInstance(id);

    logger.info({
      event: 'wa_instance_stopped',
      userId: req.user.id,
      instanceId: id
    }, `Instância WhatsApp ${id} parada`);

    res.json({
      success: true,
      message: `Instância ${id} parada com sucesso`
    });

  } catch (error) {
    logger.error({
      event: 'wa_instance_stop_failed',
      userId: req.user.id,
      instanceId: req.params.id,
      error: error.message
    }, `Falha ao parar instância: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// POST /api/wa-instances/:id/send - Enviar mensagem via instância específica
router.post('/:id/send', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { jid, content, media, caption, replyTo } = req.body;

    if (!jid || (!content && !media)) {
      return res.status(400).json({
        success: false,
        message: 'JID e conteúdo (ou mídia) são obrigatórios'
      });
    }

    if (!global.waProcessManager) {
      return res.status(503).json({
        success: false,
        message: 'Gerenciador de processos WhatsApp não disponível'
      });
    }

    const messageData = {
      jid,
      content,
      media,
      caption,
      replyTo
    };

    const result = await global.waProcessManager.sendMessage(id, messageData);

    logger.info({
      event: 'wa_message_sent',
      userId: req.user.id,
      instanceId: id,
      jid: jid,
      hasMedia: !!media
    }, `Mensagem enviada via instância ${id} para ${jid}`);

    res.json({
      success: true,
      data: result,
      message: 'Mensagem enviada com sucesso'
    });

  } catch (error) {
    logger.error({
      event: 'wa_message_send_failed',
      userId: req.user.id,
      instanceId: req.params.id,
      error: error.message
    }, `Falha ao enviar mensagem: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// GET /api/wa-instances/:id/logs - Obter logs da instância
router.get('/:id/logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 100, offset = 0 } = req.query;

    // Em uma implementação real, você salvaria os logs em arquivo ou banco
    // Por enquanto, retornamos logs simulados
    const logs = [
      {
        timestamp: new Date().toISOString(),
        level: 'info',
        message: `Instância ${id} funcionando normalmente`,
        instanceId: id
      },
      {
        timestamp: new Date(Date.now() - 60000).toISOString(),
        level: 'info',
        message: `Instância ${id} inicializada`,
        instanceId: id
      }
    ];

    logger.info({
      event: 'wa_instance_logs_retrieved',
      userId: req.user.id,
      instanceId: id,
      limit,
      offset
    }, `Logs da instância ${id} obtidos`);

    res.json({
      success: true,
      data: {
        logs: logs.slice(offset, offset + parseInt(limit)),
        total: logs.length,
        hasMore: (parseInt(offset) + parseInt(limit)) < logs.length
      }
    });

  } catch (error) {
    logger.error({
      event: 'wa_instance_logs_failed',
      userId: req.user.id,
      instanceId: req.params.id,
      error: error.message
    }, `Falha ao obter logs da instância: ${error.message}`);

    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

module.exports = router;

