const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { dbUtils } = require('../database/database');
const { authenticateToken } = require('../middleware/auth');

/**
 * POST /api/messages/send
 * API stateless - cria job e retorna 202 Accepted
 */
router.post('/send', authenticateToken, async (req, res) => {
  try {
    const { 
      jid, 
      content, 
      media, 
      caption, 
      replyTo,
      conversationId 
    } = req.body;

    if (!jid && !conversationId) {
      return res.status(400).json({
        success: false,
        message: 'JID ou conversationId é obrigatório'
      });
    }

    // Gerar ID único para a mensagem
    const clientMsgId = uuidv4();
    
    // Determinar JID se não fornecido
    let targetJid = jid;
    if (!targetJid && conversationId) {
      const conversation = await dbUtils.get(
        'SELECT jid FROM conversations WHERE id = ?',
        [conversationId]
      );
      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: 'Conversa não encontrada'
        });
      }
      targetJid = conversation.jid;
    }

    // Normalizar JID
    if (!targetJid.includes('@')) {
      if (targetJid.includes('g.us')) {
        targetJid = `${targetJid}@g.us`;
      } else {
        targetJid = `${String(targetJid).replace(/\D/g, '')}@c.us`;
      }
    }

    // Criar payload da mensagem
    const messagePayload = {
      jid: targetJid,
      content: content || '',
      media: media || null,
      caption: caption || null,
      replyTo: replyTo || null,
      clientMsgId: clientMsgId,
      userId: req.user.id,
      timestamp: new Date().toISOString()
    };

    // Criar job de envio
    await dbUtils.run(`
      INSERT INTO send_jobs (instance_id, jid, payload, client_msg_id, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [
      'main', // Instância padrão
      targetJid,
      JSON.stringify(messagePayload),
      clientMsgId,
      'queued',
      new Date()
    ]);

    // Criar registro de mensagem no BD (status: queued)
    const messageResult = await dbUtils.run(`
      INSERT INTO messages (
        instance_id, conversation_id, user_id, jid, direction, content, 
        media_url, client_msg_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'main',
      conversationId || null,
      req.user.id,
      targetJid,
      'out',
      content || '',
      media || null,
      clientMsgId,
      'queued',
      new Date()
    ]);

    // Buscar conversa para atualizar
    let conversation = null;
    if (conversationId) {
      conversation = await dbUtils.get(
        'SELECT * FROM conversations WHERE id = ?',
        [conversationId]
      );
    } else {
      // Buscar ou criar conversa pelo JID
      conversation = await dbUtils.get(
        'SELECT * FROM conversations WHERE instance_id = ? AND jid = ?',
        ['main', targetJid]
      );
      
      if (!conversation) {
        // Criar conversa básica
        const contactNumber = targetJid.replace('@c.us', '').replace('@g.us', '');
        const convResult = await dbUtils.run(`
          INSERT INTO conversations (instance_id, jid, contact_number, contact_name, conversation_type)
          VALUES (?, ?, ?, ?, ?)
        `, [
          'main',
          targetJid,
          contactNumber,
          contactNumber,
          targetJid.includes('@g.us') ? 'group' : 'individual'
        ]);
        
        conversation = await dbUtils.get(
          'SELECT * FROM conversations WHERE id = ?',
          [convResult.lastID]
        );
      }
    }

    // Atualizar conversation_id da mensagem
    if (conversation) {
      await dbUtils.run(
        'UPDATE messages SET conversation_id = ? WHERE id = ?',
        [conversation.id, messageResult.lastID]
      );
    }

    // Emitir evento via WebSocket (UI otimista)
    if (global.io) {
      global.io.emit('message-queued', {
        clientMsgId: clientMsgId,
        conversationId: conversation?.id,
        jid: targetJid,
        content: content,
        status: 'queued',
        timestamp: new Date().toISOString()
      });
    }

    console.log(`📝 Job criado: ${clientMsgId} para ${targetJid}`);

    // Retornar 202 Accepted
    res.status(202).json({
      success: true,
      message: 'Mensagem enfileirada para envio',
      clientMsgId: clientMsgId,
      status: 'queued',
      estimatedDelivery: new Date(Date.now() + 5000).toISOString() // Estimativa de 5s
    });

  } catch (error) {
    console.error('❌ Erro ao criar job de envio:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/messages/conversations
 * Listar conversas do usuário
 */
router.get('/conversations', authenticateToken, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    
    const conversations = await dbUtils.all(`
      SELECT 
        c.*,
        (SELECT COUNT(*) FROM messages m 
         WHERE m.conversation_id = c.id 
         AND m.direction = 'in' 
         AND m.is_read = FALSE) as unread_count
      FROM conversations c
      WHERE c.instance_id = 'main'
      ORDER BY c.updated_at DESC
      LIMIT ? OFFSET ?
    `, [parseInt(limit), parseInt(offset)]);

    res.json({
      success: true,
      conversations: conversations,
      hasMore: conversations.length === parseInt(limit)
    });

  } catch (error) {
    console.error('❌ Erro ao buscar conversas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao buscar conversas'
    });
  }
});

/**
 * GET /api/messages/:conversationId
 * Buscar mensagens de uma conversa
 */
router.get('/:conversationId', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit = 50, offset = 0 } = req.query;
    
    const messages = await dbUtils.all(`
      SELECT 
        m.*,
        c.contact_name,
        c.contact_number
      FROM messages m
      JOIN conversations c ON m.conversation_id = c.id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at DESC
      LIMIT ? OFFSET ?
    `, [conversationId, parseInt(limit), parseInt(offset)]);

    // Marcar mensagens como lidas
    await dbUtils.run(
      'UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND direction = ?',
      [conversationId, 'in']
    );

    // Atualizar unread_count da conversa
    await dbUtils.run(`
      UPDATE conversations SET 
        unread_count = 0,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [conversationId]);

    res.json({
      success: true,
      messages: messages.reverse(), // Ordem cronológica
      hasMore: messages.length === parseInt(limit)
    });

  } catch (error) {
    console.error('❌ Erro ao buscar mensagens:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao buscar mensagens'
    });
  }
});

/**
 * GET /api/messages/status/:clientMsgId
 * Verificar status de uma mensagem
 */
router.get('/status/:clientMsgId', authenticateToken, async (req, res) => {
  try {
    const { clientMsgId } = req.params;
    
    const message = await dbUtils.get(
      'SELECT * FROM messages WHERE client_msg_id = ?',
      [clientMsgId]
    );

    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Mensagem não encontrada'
      });
    }

    res.json({
      success: true,
      message: {
        clientMsgId: message.client_msg_id,
        waMsgId: message.wa_msg_id,
        status: message.status,
        ack: message.ack,
        error: message.error_message,
        createdAt: message.created_at,
        updatedAt: message.updated_at
      }
    });

  } catch (error) {
    console.error('❌ Erro ao verificar status:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao verificar status'
    });
  }
});

/**
 * POST /api/messages/mark-read
 * Marcar conversa como lida
 */
router.post('/mark-read', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.body;
    
    if (!conversationId) {
      return res.status(400).json({
        success: false,
        message: 'conversationId é obrigatório'
      });
    }

    // Marcar mensagens como lidas
    await dbUtils.run(
      'UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND direction = ?',
      [conversationId, 'in']
    );

    // Atualizar unread_count da conversa
    await dbUtils.run(`
      UPDATE conversations SET 
        unread_count = 0,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [conversationId]);

    res.json({
      success: true,
      message: 'Conversa marcada como lida'
    });

  } catch (error) {
    console.error('❌ Erro ao marcar como lida:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao marcar como lida'
    });
  }
});

module.exports = router;
