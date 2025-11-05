const { dbUtils } = require('../database/database');
const { ackToStatus } = require('../utils/ackMap');

class MessageStatusService {
  constructor() {
    this.statusMap = new Map(); // Cache de status de mensagens
    this.pendingMessages = new Set(); // Mensagens aguardando confirmação
  }

  // Atualizar status de mensagem
  async updateMessageStatus(waMessageId, ack, status = null) {
    try {
      console.log(`📨 Atualizando status da mensagem ${waMessageId}: ACK=${ack}, Status=${status}`);
      
      // Mapear ACK para status se não fornecido
      if (!status) {
        status = ackToStatus(ack);
      }

      // Buscar mensagem no banco
      const message = await dbUtils.get(
        'SELECT * FROM messages WHERE wa_message_id = ? OR message_id = ?',
        [waMessageId, waMessageId]
      );

      if (!message) {
        console.log(`⚠️ Mensagem ${waMessageId} não encontrada no banco`);
        return false;
      }

      // Atualizar status no banco
      await dbUtils.run(
        'UPDATE messages SET status = ?, ack = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [status, ack, message.id]
      );

      // Atualizar cache
      this.statusMap.set(waMessageId, { status, ack, timestamp: new Date() });

      // Remover da lista de pendentes se foi confirmada
      if (status === 'sent' || status === 'delivered' || status === 'read') {
        this.pendingMessages.delete(waMessageId);
      }

      console.log(`✅ Status atualizado: ${status} (ACK: ${ack})`);

      // Emitir via WebSocket para atualizar frontend
      if (global.io) {
        global.io.emit('message-status-update', {
          messageId: waMessageId,
          ack: ack,
          status: status,
          conversationId: message.conversation_id,
          timestamp: new Date().toISOString()
        });
      }

      return true;

    } catch (error) {
      console.error('❌ Erro ao atualizar status da mensagem:', error);
      return false;
    }
  }

  // Marcar mensagem como enviando
  async markAsSending(messageId, waMessageId = null) {
    try {
      await dbUtils.run(
        'UPDATE messages SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['sending', messageId]
      );

      if (waMessageId) {
        this.pendingMessages.add(waMessageId);
        this.statusMap.set(waMessageId, { status: 'sending', ack: 0, timestamp: new Date() });
      }

      console.log(`📤 Mensagem ${messageId} marcada como enviando`);
    } catch (error) {
      console.error('❌ Erro ao marcar mensagem como enviando:', error);
    }
  }

  // Marcar mensagem como enviada
  async markAsSent(messageId, waMessageId, ack = 1) {
    try {
      await dbUtils.run(
        'UPDATE messages SET status = ?, ack = ?, wa_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['sent', ack, waMessageId, messageId]
      );

      this.pendingMessages.delete(waMessageId);
      this.statusMap.set(waMessageId, { status: 'sent', ack, timestamp: new Date() });

      console.log(`✅ Mensagem ${messageId} marcada como enviada (WA ID: ${waMessageId})`);

      // Emitir via WebSocket
      if (global.io) {
        const message = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [messageId]);
        if (message) {
          global.io.emit('message-status-update', {
            messageId: waMessageId,
            ack: ack,
            status: 'sent',
            conversationId: message.conversation_id,
            timestamp: new Date().toISOString()
          });
        }
      }
    } catch (error) {
      console.error('❌ Erro ao marcar mensagem como enviada:', error);
    }
  }

  // Marcar mensagem como falhou
  async markAsFailed(messageId, error = 'Erro desconhecido') {
    try {
      await dbUtils.run(
        'UPDATE messages SET status = ?, error_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['failed', error, messageId]
      );

      console.log(`❌ Mensagem ${messageId} marcada como falhou: ${error}`);

      // Emitir via WebSocket
      if (global.io) {
        const message = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [messageId]);
        if (message) {
          global.io.emit('message-status-update', {
            messageId: message.wa_message_id || message.message_id,
            ack: -1,
            status: 'failed',
            conversationId: message.conversation_id,
            error: error,
            timestamp: new Date().toISOString()
          });
        }
      }
    } catch (error) {
      console.error('❌ Erro ao marcar mensagem como falhou:', error);
    }
  }

  // Obter status de mensagem
  async getMessageStatus(waMessageId) {
    try {
      // Verificar cache primeiro
      if (this.statusMap.has(waMessageId)) {
        return this.statusMap.get(waMessageId);
      }

      // Buscar no banco
      const message = await dbUtils.get(
        'SELECT status, ack, updated_at FROM messages WHERE wa_message_id = ? OR message_id = ?',
        [waMessageId, waMessageId]
      );

      if (message) {
        const status = {
          status: message.status,
          ack: message.ack,
          timestamp: new Date(message.updated_at)
        };
        
        // Atualizar cache
        this.statusMap.set(waMessageId, status);
        return status;
      }

      return null;
    } catch (error) {
      console.error('❌ Erro ao obter status da mensagem:', error);
      return null;
    }
  }

  // Verificar mensagens pendentes
  async checkPendingMessages() {
    try {
      const pending = await dbUtils.all(
        'SELECT id, message_id, wa_message_id, created_at FROM messages WHERE status = ? AND created_at < datetime("now", "-5 minutes")',
        ['sending']
      );

      console.log(`📋 Verificando ${pending.length} mensagens pendentes...`);

      for (const message of pending) {
        // Marcar como falhou se está pendente há mais de 5 minutos
        await this.markAsFailed(message.id, 'Timeout - mensagem não confirmada');
      }

      return pending.length;
    } catch (error) {
      console.error('❌ Erro ao verificar mensagens pendentes:', error);
      return 0;
    }
  }

  // Limpar cache antigo
  cleanOldCache() {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    for (const [waMessageId, status] of this.statusMap.entries()) {
      if (status.timestamp < oneHourAgo) {
        this.statusMap.delete(waMessageId);
      }
    }

    console.log(`🧹 Cache limpo. Tamanho atual: ${this.statusMap.size}`);
  }

  // Obter estatísticas
  getStats() {
    return {
      cacheSize: this.statusMap.size,
      pendingMessages: this.pendingMessages.size,
      statusDistribution: this.getStatusDistribution()
    };
  }

  // Obter distribuição de status
  getStatusDistribution() {
    const distribution = {};
    for (const status of this.statusMap.values()) {
      distribution[status.status] = (distribution[status.status] || 0) + 1;
    }
    return distribution;
  }

  // Iniciar monitoramento de mensagens pendentes (DESABILITADO TEMPORARIAMENTE)
  startMonitoring() {
    console.log('⚠️ Monitoramento de status desabilitado temporariamente para estabilidade');
    return;
    
    // console.log('🔄 Iniciando monitoramento de status de mensagens...');
    
    // // Verificar mensagens pendentes a cada 2 minutos
    // this.monitoringInterval = setInterval(async () => {
    //   await this.checkPendingMessages();
    //   this.cleanOldCache();
    // }, 120000); // 2 minutos

    // console.log('✅ Monitoramento de status iniciado');
  }

  // Parar monitoramento
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
    }
    console.log('⏹️ Monitoramento de status parado');
  }
}

module.exports = MessageStatusService;
