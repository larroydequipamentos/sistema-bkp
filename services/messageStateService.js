/**
 * Serviço de Estados de Mensagens e Sistema de Retry
 * @fileoverview Gerencia máquina de estados, idempotência e retry com jitter
 */

const { dbUtils } = require('../database/database');
const { logger } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class MessageStateService {
  constructor() {
    this.maxAttempts = parseInt(process.env.MAX_MESSAGE_ATTEMPTS) || 3;
    this.baseDelay = parseInt(process.env.RETRY_BASE_DELAY_MS) || 1000;
    this.maxDelay = parseInt(process.env.RETRY_MAX_DELAY_MS) || 30000;
    this.jitterFactor = parseFloat(process.env.RETRY_JITTER_FACTOR) || 0.1;
    this.fatalErrorPatterns = [
      /session.*closed/i,
      /number.*invalid/i,
      /blocked.*number/i,
      /not.*registered/i,
      /rate.*limit.*exceeded/i,
      /4\d{2}/, // 4xx errors
      /5\d{2}/  // 5xx errors
    ];
  }

  /**
   * Estados possíveis das mensagens
   */
  static get STATES() {
    return {
      QUEUED: 'queued',
      SENDING: 'sending', 
      SENT: 'sent',
      DELIVERED: 'delivered',
      READ: 'read',
      FAILED: 'failed',
      RECEIVED: 'received',
      REVOKED: 'revoked'
    };
  }

  /**
   * Razões para DLQ
   */
  static get DLQ_REASONS() {
    return {
      FATAL_ERROR: 'fatal_error',
      MAX_ATTEMPTS: 'max_attempts',
      SESSION_CLOSED: 'session_closed',
      INVALID_NUMBER: 'invalid_number',
      RATE_LIMITED: 'rate_limited',
      BLOCKED_NUMBER: 'blocked_number',
      UNKNOWN_ERROR: 'unknown_error'
    };
  }

  /**
   * Gerar chave de idempotência
   * @param {string} userId - ID do usuário
   * @param {string} content - Conteúdo da mensagem
   * @param {string} jid - JID do destinatário
   * @returns {string} Chave de idempotência
   */
  generateIdempotencyKey(userId, content, jid) {
    const timestamp = Date.now();
    const hash = require('crypto')
      .createHash('md5')
      .update(`${userId}-${content}-${jid}-${timestamp}`)
      .digest('hex');
    return `msg-${hash}`;
  }

  /**
   * Verificar se erro é fatal
   * @param {Error|string} error - Erro a verificar
   * @returns {boolean} True se for fatal
   */
  isFatalError(error) {
    const errorMessage = error.message || error.toString();
    return this.fatalErrorPatterns.some(pattern => pattern.test(errorMessage));
  }

  /**
   * Calcular delay com jitter para retry
   * @param {number} attempt - Número da tentativa (1-based)
   * @returns {number} Delay em milissegundos
   */
  calculateRetryDelay(attempt) {
    // Exponential backoff com jitter
    const exponentialDelay = this.baseDelay * Math.pow(2, attempt - 1);
    const cappedDelay = Math.min(exponentialDelay, this.maxDelay);
    
    // Adicionar jitter aleatório (±10% por padrão)
    const jitter = cappedDelay * this.jitterFactor * (Math.random() * 2 - 1);
    const finalDelay = Math.max(100, cappedDelay + jitter);
    
    return Math.round(finalDelay);
  }

  /**
   * Obter razão da DLQ baseada no erro
   * @param {Error|string} error - Erro
   * @returns {string} Razão da DLQ
   */
  getDLQReason(error) {
    const errorMessage = error.message || error.toString();
    
    if (/session.*closed/i.test(errorMessage)) {
      return MessageStateService.DLQ_REASONS.SESSION_CLOSED;
    }
    if (/number.*invalid/i.test(errorMessage) || /not.*registered/i.test(errorMessage)) {
      return MessageStateService.DLQ_REASONS.INVALID_NUMBER;
    }
    if (/blocked.*number/i.test(errorMessage)) {
      return MessageStateService.DLQ_REASONS.BLOCKED_NUMBER;
    }
    if (/rate.*limit/i.test(errorMessage)) {
      return MessageStateService.DLQ_REASONS.RATE_LIMITED;
    }
    if (/4\d{2}/.test(errorMessage)) {
      return MessageStateService.DLQ_REASONS.FATAL_ERROR;
    }
    
    return MessageStateService.DLQ_REASONS.UNKNOWN_ERROR;
  }

  /**
   * Atualizar estado da mensagem
   * @param {number} messageId - ID da mensagem
   * @param {string} state - Novo estado
   * @param {Object} options - Opções adicionais
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async updateMessageState(messageId, state, options = {}) {
    try {
      const {
        error = null,
        waMessageId = null,
        ack = null,
        incrementAttempts = false
      } = options;

      const updateFields = ['state = ?'];
      const params = [state];

      if (error) {
        updateFields.push('lastError = ?');
        params.push(error.message || error.toString());
      }

      if (waMessageId) {
        updateFields.push('wa_msg_id = ?');
        params.push(waMessageId);
      }

      if (ack !== null) {
        updateFields.push('ack = ?');
        params.push(ack);
      }

      if (incrementAttempts) {
        updateFields.push('attempts = attempts + 1');
        updateFields.push('lastAttemptAt = CURRENT_TIMESTAMP');
      }

      updateFields.push('updated_at = CURRENT_TIMESTAMP');

      const query = `UPDATE messages SET ${updateFields.join(', ')} WHERE id = ?`;
      params.push(messageId);

      await dbUtils.run(query, params);

      // Buscar mensagem atualizada
      const message = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [messageId]);
      
      logger.info(`Estado da mensagem atualizado`, {
        messageId,
        state,
        error: error?.message,
        waMessageId,
        ack
      });

      return message;

    } catch (error) {
      logger.error('Erro ao atualizar estado da mensagem:', error);
      throw error;
    }
  }

  /**
   * Mover mensagem para DLQ
   * @param {number} messageId - ID da mensagem
   * @param {string} reason - Razão da DLQ
   * @param {Object} payload - Payload da mensagem
   * @param {string} errorDetails - Detalhes do erro
   * @returns {Promise<number>} ID da entrada na DLQ
   */
  async moveToDLQ(messageId, reason, payload, errorDetails = null) {
    try {
      const dlqId = await dbUtils.run(
        `SELECT move_message_to_dlq(?, ?, ?, ?) as dlq_id`,
        [messageId, reason, JSON.stringify(payload), errorDetails]
      );

      logger.info(`Mensagem movida para DLQ`, {
        messageId,
        reason,
        dlqId: dlqId.dlq_id,
        errorDetails
      });

      return dlqId.dlq_id;

    } catch (error) {
      logger.error('Erro ao mover mensagem para DLQ:', error);
      throw error;
    }
  }

  /**
   * Processar retry de mensagem
   * @param {number} messageId - ID da mensagem
   * @param {Function} sendFunction - Função de envio
   * @returns {Promise<Object>} Resultado do processamento
   */
  async processRetry(messageId, sendFunction) {
    try {
      // Buscar mensagem
      const message = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [messageId]);
      if (!message) {
        throw new Error('Mensagem não encontrada');
      }

      // Verificar se pode tentar novamente
      if (message.attempts >= this.maxAttempts) {
        logger.warn(`Máximo de tentativas atingido para mensagem ${messageId}`);
        
        // Mover para DLQ
        const payload = {
          id: message.id,
          conversation_id: message.conversation_id,
          jid: message.jid,
          body: message.body,
          message_type: message.message_type,
          direction: message.direction
        };

        await this.moveToDLQ(
          messageId,
          MessageStateService.DLQ_REASONS.MAX_ATTEMPTS,
          payload,
          `Máximo de ${this.maxAttempts} tentativas atingido`
        );

        return { success: false, reason: 'max_attempts_reached' };
      }

      // Calcular delay
      const delay = this.calculateRetryDelay(message.attempts + 1);
      
      logger.info(`Agendando retry para mensagem ${messageId}`, {
        attempt: message.attempts + 1,
        maxAttempts: this.maxAttempts,
        delayMs: delay
      });

      // Aguardar delay
      await new Promise(resolve => setTimeout(resolve, delay));

      // Atualizar estado para sending
      await this.updateMessageState(messageId, MessageStateService.STATES.SENDING, {
        incrementAttempts: true
      });

      try {
        // Tentar enviar
        const result = await sendFunction(message);
        
        // Sucesso - atualizar estado
        await this.updateMessageState(messageId, MessageStateService.STATES.SENT, {
          waMessageId: result.waMessageId,
          ack: result.ack
        });

        logger.info(`Mensagem enviada com sucesso no retry`, {
          messageId,
          attempt: message.attempts + 1
        });

        return { success: true, result };

      } catch (error) {
        logger.error(`Erro no retry da mensagem ${messageId}:`, error);

        // Verificar se é erro fatal
        if (this.isFatalError(error)) {
          const reason = this.getDLQReason(error);
          const payload = {
            id: message.id,
            conversation_id: message.conversation_id,
            jid: message.jid,
            body: message.body,
            message_type: message.message_type,
            direction: message.direction
          };

          await this.moveToDLQ(messageId, reason, payload, error.message);
          
          return { success: false, reason: 'fatal_error', dlqReason: reason };
        }

        // Erro não fatal - manter em queued para próxima tentativa
        await this.updateMessageState(messageId, MessageStateService.STATES.QUEUED, {
          error
        });

        return { success: false, reason: 'retry_later', error: error.message };
      }

    } catch (error) {
      logger.error('Erro no processamento de retry:', error);
      throw error;
    }
  }

  /**
   * Verificar idempotência
   * @param {string} idempotencyKey - Chave de idempotência
   * @returns {Promise<Object|null>} Mensagem existente ou null
   */
  async checkIdempotency(idempotencyKey) {
    try {
      const message = await dbUtils.get(
        'SELECT * FROM messages WHERE idempotencyKey = ?',
        [idempotencyKey]
      );

      if (message) {
        logger.info(`Mensagem idempotente encontrada`, {
          messageId: message.id,
          idempotencyKey,
          state: message.state
        });
      }

      return message;

    } catch (error) {
      logger.error('Erro ao verificar idempotência:', error);
      throw error;
    }
  }

  /**
   * Criar mensagem com idempotência
   * @param {Object} messageData - Dados da mensagem
   * @param {string} idempotencyKey - Chave de idempotência (opcional)
   * @returns {Promise<Object>} Mensagem criada
   */
  async createMessageWithIdempotency(messageData, idempotencyKey = null) {
    try {
      // Gerar chave de idempotência se não fornecida
      if (!idempotencyKey) {
        idempotencyKey = this.generateIdempotencyKey(
          messageData.userId,
          messageData.content || messageData.body,
          messageData.jid
        );
      }

      // Verificar idempotência
      const existingMessage = await this.checkIdempotency(idempotencyKey);
      if (existingMessage) {
        return {
          message: existingMessage,
          isIdempotent: true,
          idempotencyKey
        };
      }

      // Criar nova mensagem
      const message = await dbUtils.run(
        `INSERT INTO messages (
          conversation_id, user_id, instance_id, jid, direction, body, content,
          message_type, is_from_user, is_read, timestamp, status, state,
          message_id, client_msg_id, ack, attempts, idempotencyKey
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          messageData.conversationId,
          messageData.userId,
          messageData.instanceId,
          messageData.jid,
          messageData.direction,
          messageData.body || messageData.content,
          messageData.content || messageData.body,
          messageData.messageType,
          messageData.isFromUser,
          messageData.isRead,
          messageData.timestamp || new Date(),
          messageData.status || MessageStateService.STATES.QUEUED,
          MessageStateService.STATES.QUEUED,
          messageData.messageId || uuidv4(),
          messageData.clientMessageId || uuidv4(),
          messageData.ack || 0,
          messageData.attempts || 0,
          idempotencyKey
        ]
      );

      const createdMessage = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [message.id]);

      logger.info(`Mensagem criada com idempotência`, {
        messageId: createdMessage.id,
        idempotencyKey,
        state: createdMessage.state
      });

      return {
        message: createdMessage,
        isIdempotent: false,
        idempotencyKey
      };

    } catch (error) {
      logger.error('Erro ao criar mensagem com idempotência:', error);
      throw error;
    }
  }

  /**
   * Buscar mensagens para retry
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async getMessagesForRetry(options = {}) {
    try {
      const {
        limit = 100,
        maxAge = 24 * 60 * 60 * 1000, // 24 horas em ms
        states = [MessageStateService.STATES.QUEUED, MessageStateService.STATES.SENDING]
      } = options;

      const maxAgeDate = new Date(Date.now() - maxAge);

      const messages = await dbUtils.all(
        `SELECT * FROM messages 
         WHERE state IN (${states.map(() => '?').join(',')})
         AND (lastAttemptAt IS NULL OR lastAttemptAt < ?)
         AND attempts < ?
         ORDER BY created_at ASC
         LIMIT ?`,
        [...states, maxAgeDate, this.maxAttempts, limit]
      );

      logger.debug(`Mensagens encontradas para retry: ${messages.length}`, {
        states,
        maxAge,
        limit
      });

      return messages;

    } catch (error) {
      logger.error('Erro ao buscar mensagens para retry:', error);
      throw error;
    }
  }

  /**
   * Obter estatísticas de estados
   * @returns {Promise<Object>} Estatísticas
   */
  async getStateStatistics() {
    try {
      const stats = await dbUtils.all(
        `SELECT 
          state,
          COUNT(*) as count,
          AVG(attempts) as avg_attempts,
          MAX(attempts) as max_attempts
         FROM messages 
         WHERE created_at >= CURRENT_DATE - INTERVAL '7 days'
         GROUP BY state
         ORDER BY count DESC`
      );

      const dlqStats = await dbUtils.get(
        `SELECT 
          COUNT(*) as total,
          COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
          COUNT(CASE WHEN status = 'reprocessed' THEN 1 END) as reprocessed
         FROM messages_dlq`
      );

      return {
        messageStates: stats,
        dlq: dlqStats
      };

    } catch (error) {
      logger.error('Erro ao obter estatísticas de estados:', error);
      throw error;
    }
  }
}

module.exports = MessageStateService;
