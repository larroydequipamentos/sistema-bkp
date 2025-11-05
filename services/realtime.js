const { dbUtils } = require('../database/database');

class RealtimeService {
  constructor(io) {
    this.io = io;
    this.isListening = false;
    this.listeners = new Map();
  }

  async start() {
    console.log('🔄 Iniciando serviço de tempo real...');
    
    try {
      // Para SQLite, usar polling em vez de LISTEN/NOTIFY
      this.startPolling();
      this.isListening = true;
      
      console.log('✅ Serviço de tempo real iniciado');
    } catch (error) {
      console.error('❌ Erro ao iniciar serviço de tempo real:', error);
    }
  }

  startPolling() {
    // POLLING DESABILITADO para melhor performance
    // O sistema agora usa eventos diretos do WhatsApp (message_create)
    // que são muito mais rápidos que polling
    // Mantido apenas como fallback em caso de necessidade
    console.log('⚠️ Polling de realtime desabilitado - usando eventos diretos do WhatsApp para melhor performance');
    
    // Se realmente precisar de polling, descomente abaixo e ajuste o intervalo
    // setInterval(async () => {
    //   await this.checkForUpdates();
    // }, 5000); // Polling mais espaçado se necessário (5 segundos)
  }

  async checkForUpdates() {
    try {
      // Verificar mensagens novas
      const newMessages = await dbUtils.all(`
        SELECT m.*, c.contact_name, c.contact_number
        FROM messages m
        JOIN conversations c ON m.conversation_id = c.id
        WHERE m.created_at > datetime('now', '-2 seconds')
        ORDER BY m.created_at DESC
      `);

      for (const message of newMessages) {
        this.io.emit('new-message', {
          instanceId: message.instance_id,
          conversationId: message.conversation_id,
          message: {
            id: message.id,
            clientMsgId: message.client_msg_id,
            waMsgId: message.wa_msg_id,
            jid: message.jid,
            direction: message.direction,
            body: message.content,
            mediaUrl: message.media_url,
            mediaType: message.media_mime_type,
            status: message.status,
            ack: message.ack,
            isFromUser: message.direction === 'out',
            senderName: message.contact_name,
            timestamp: message.created_at
          }
        });
      }

      // Verificar atualizações de status
      const statusUpdates = await dbUtils.all(`
        SELECT client_msg_id, wa_msg_id, status, ack, error_message
        FROM messages
        WHERE created_at > datetime('now', '-2 seconds')
        AND direction = 'out'
        AND status IN ('sent', 'delivered', 'read', 'failed')
      `);

      for (const update of statusUpdates) {
        this.io.emit('message-status-update', {
          instanceId: 'main',
          clientMsgId: update.client_msg_id,
          waMsgId: update.wa_msg_id,
          status: update.status,
          ack: update.ack,
          error: update.error_message,
          timestamp: new Date().toISOString()
        });
      }

      // Verificar conversas atualizadas
      const updatedConversations = await dbUtils.all(`
        SELECT c.*,
               (SELECT COUNT(*) FROM messages m 
                WHERE m.conversation_id = c.id 
                AND m.direction = 'in' 
                AND m.is_read = FALSE) as unread_count
        FROM conversations c
        WHERE c.created_at > datetime('now', '-2 seconds')
      `);

      for (const conversation of updatedConversations) {
        this.io.emit('conversation-updated', {
          instanceId: conversation.instance_id,
          conversation: {
            id: conversation.id,
            jid: conversation.jid,
            contactName: conversation.contact_name,
            contactNumber: conversation.contact_number,
            conversationType: conversation.conversation_type,
            lastMessageAt: conversation.last_message_at,
            lastMessagePreview: conversation.last_message_preview,
            unreadCount: conversation.unread_count,
            isPinned: conversation.is_pinned,
            updatedAt: conversation.updated_at
          }
        });
      }

    } catch (error) {
      console.error('❌ Erro ao verificar atualizações:', error);
    }
  }

  // Método para notificar mudanças específicas
  async notifyMessageUpdate(messageId, updates) {
    try {
      const message = await dbUtils.get(
        'SELECT * FROM messages WHERE id = ?',
        [messageId]
      );

      if (message) {
        this.io.emit('message-updated', {
          instanceId: message.instance_id,
          messageId: message.id,
          clientMsgId: message.client_msg_id,
          waMsgId: message.wa_msg_id,
          updates: updates,
          timestamp: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error('❌ Erro ao notificar atualização de mensagem:', error);
    }
  }

  async notifyConversationUpdate(conversationId, updates) {
    try {
      const conversation = await dbUtils.get(
        'SELECT * FROM conversations WHERE id = ?',
        [conversationId]
      );

      if (conversation) {
        this.io.emit('conversation-updated', {
          instanceId: conversation.instance_id,
          conversationId: conversation.id,
          updates: updates,
          timestamp: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error('❌ Erro ao notificar atualização de conversa:', error);
    }
  }

  // Método para notificar status do WhatsApp
  notifyWhatsAppStatus(instanceId, status) {
    this.io.emit('whatsapp-status', {
      instanceId: instanceId,
      ...status,
      timestamp: new Date().toISOString()
    });
  }

  // Método para notificar QR Code
  notifyQRCode(instanceId, qr) {
    this.io.emit('whatsapp-qr', {
      instanceId: instanceId,
      qr: qr,
      timestamp: new Date().toISOString()
    });
  }

  // Método para notificar erro
  notifyError(instanceId, error) {
    this.io.emit('whatsapp-error', {
      instanceId: instanceId,
      error: error.message || error,
      timestamp: new Date().toISOString()
    });
  }

  stop() {
    this.isListening = false;
    console.log('⏹️ Serviço de tempo real parado');
  }
}

module.exports = { RealtimeService };
