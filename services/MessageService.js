/**
 * Service de mensagens com Prisma
 * @fileoverview Service adaptado para usar repositórios Prisma
 */

const { getRepositories } = require('../repositories');
const { logger } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class MessageService {
  constructor() {
    this.repos = getRepositories();
  }

  /**
   * Criar nova mensagem
   * @param {Object} messageData - Dados da mensagem
   * @returns {Promise<Object>} Mensagem criada
   */
  async createMessage(messageData) {
    try {
      const {
        conversationId,
        userId,
        content,
        messageType = 'TEXT',
        isFromUser = false,
        mediaUrl = null,
        mediaFilename = null,
        mediaSize = null,
        mediaMimeType = null,
        mediaWidth = null,
        mediaHeight = null,
        mediaDurationSec = null,
        mediaThumbnailUrl = null,
        mediaPosterUrl = null,
        replyToMessageId = null,
      } = messageData;

      // Obter instância principal
      const mainInstance = await this.repos.instance.findMainInstance();
      if (!mainInstance) {
        throw new Error('Instância principal não encontrada');
      }

      // Obter conversa para pegar o JID
      const conversation = await this.repos.conversation.findById(conversationId);
      if (!conversation) {
        throw new Error('Conversa não encontrada');
      }

      const message = await this.repos.message.create({
        conversationId,
        userId,
        instanceId: mainInstance.id,
        jid: conversation.jid,
        direction: isFromUser ? 'OUT' : 'IN',
        body: content,
        content,
        messageType: messageType.toUpperCase(),
        isFromUser,
        isRead: isFromUser, // Mensagens enviadas são consideradas lidas
        timestamp: new Date(),
        status: isFromUser ? 'SENDING' : 'RECEIVED',
        messageId: uuidv4(),
        clientMessageId: uuidv4(),
        ack: 0,
        attempts: 0,
        replyToMessageId,
        
        // Campos de mídia
        mediaUrl,
        mediaFilename,
        mediaSize: mediaSize ? BigInt(mediaSize) : null,
        mediaMimeType,
        mediaWidth,
        mediaHeight,
        mediaDurationSec,
        mediaThumbnailUrl,
        mediaPosterUrl,
      });

      // Atualizar última mensagem da conversa
      await this.repos.conversation.updateLastMessage(
        conversationId,
        content,
        new Date()
      );

      // Incrementar contador de não lidas se for mensagem recebida
      if (!isFromUser) {
        await this.repos.conversation.incrementUnreadCount(conversationId);
      }

      logger.info(`Mensagem criada: ${message.id}`, {
        conversationId,
        userId,
        messageType,
        isFromUser,
      });

      return message;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_create',
        messageData: JSON.stringify(messageData)
      });
      throw error;
    }
  }

  /**
   * Buscar mensagens de uma conversa
   * @param {number} conversationId - ID da conversa
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async getConversationMessages(conversationId, options = {}) {
    try {
      const {
        skip = 0,
        take = 50,
        includeUser = true,
        includeConversation = false,
      } = options;

      const include = {};
      if (includeUser) include.user = true;
      if (includeConversation) include.conversation = true;

      const messages = await this.repos.message.findByConversation(
        conversationId,
        {
          skip,
          take,
          include,
          orderBy: { createdAt: 'desc' },
        }
      );

      logger.debug(`Mensagens encontradas: ${messages.length}`, {
        conversationId,
        skip,
        take,
      });

      return messages;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_get_conversation',
        conversationId,
        options
      });
      throw error;
    }
  }

  /**
   * Marcar mensagens como lidas
   * @param {number} conversationId - ID da conversa
   * @param {number} userId - ID do usuário
   * @returns {Promise<Object>} Resultado da operação
   */
  async markAsRead(conversationId, userId) {
    try {
      // Marcar mensagens como lidas
      const result = await this.repos.message.markAsRead(conversationId, userId);

      // Zerar contador de não lidas da conversa
      await this.repos.conversation.resetUnreadCount(conversationId);

      logger.info(`Mensagens marcadas como lidas`, {
        conversationId,
        userId,
        updatedCount: result.count,
      });

      return result;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_mark_read',
        conversationId,
        userId
      });
      throw error;
    }
  }

  /**
   * Atualizar status da mensagem
   * @param {number} messageId - ID da mensagem
   * @param {string} status - Novo status
   * @param {number} ack - ACK do WhatsApp
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async updateStatus(messageId, status, ack = null) {
    try {
      const message = await this.repos.message.updateStatus(messageId, status, ack);

      logger.info(`Status da mensagem atualizado`, {
        messageId,
        status,
        ack,
      });

      return message;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_update_status',
        messageId,
        status,
        ack
      });
      throw error;
    }
  }

  /**
   * Buscar mensagens por status
   * @param {string} status - Status da mensagem
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async getMessagesByStatus(status, options = {}) {
    try {
      const {
        skip = 0,
        take = 100,
        includeUser = true,
      } = options;

      const include = {};
      if (includeUser) include.user = true;

      const messages = await this.repos.message.findByStatus(status, {
        skip,
        take,
        include,
      });

      logger.debug(`Mensagens encontradas por status: ${messages.length}`, {
        status,
        skip,
        take,
      });

      return messages;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_get_by_status',
        status,
        options
      });
      throw error;
    }
  }

  /**
   * Buscar mensagens de mídia
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens de mídia
   */
  async getMediaMessages(options = {}) {
    try {
      const {
        skip = 0,
        take = 50,
        type = null,
      } = options;

      const messages = await this.repos.message.findMediaMessages({
        skip,
        take,
        type,
      });

      logger.debug(`Mensagens de mídia encontradas: ${messages.length}`, {
        skip,
        take,
        type,
      });

      return messages;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_get_media',
        options
      });
      throw error;
    }
  }

  /**
   * Buscar mensagens recentes
   * @param {number} limit - Limite de mensagens
   * @returns {Promise<Array>} Lista de mensagens recentes
   */
  async getRecentMessages(limit = 20) {
    try {
      const messages = await this.repos.message.findRecent(limit);

      logger.debug(`Mensagens recentes encontradas: ${messages.length}`, {
        limit,
      });

      return messages;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_get_recent',
        limit
      });
      throw error;
    }
  }

  /**
   * Buscar mensagem por WhatsApp ID
   * @param {string} waMessageId - ID da mensagem no WhatsApp
   * @returns {Promise<Object|null>} Mensagem encontrada ou null
   */
  async findByWaMessageId(waMessageId) {
    try {
      const message = await this.repos.message.findByWaMessageId(waMessageId);

      logger.debug(`Mensagem encontrada por WA ID: ${!!message}`, {
        waMessageId,
      });

      return message;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_find_by_wa_id',
        waMessageId
      });
      throw error;
    }
  }

  /**
   * Atualizar WhatsApp ID da mensagem
   * @param {number} messageId - ID da mensagem
   * @param {string} waMessageId - ID da mensagem no WhatsApp
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async updateWaMessageId(messageId, waMessageId) {
    try {
      const message = await this.repos.message.updateWaMessageId(messageId, waMessageId);

      logger.info(`WhatsApp ID atualizado`, {
        messageId,
        waMessageId,
      });

      return message;

    } catch (error) {
      logger.logError(error, { 
        context: 'message_update_wa_id',
        messageId,
        waMessageId
      });
      throw error;
    }
  }
}

module.exports = MessageService;
