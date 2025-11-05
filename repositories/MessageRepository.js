/**
 * Repositório de mensagens
 * @fileoverview Operações específicas para mensagens
 */

const BaseRepository = require('./BaseRepository');

class MessageRepository extends BaseRepository {
  constructor(prisma) {
    super('message', prisma);
  }

  /**
   * Buscar mensagens de uma conversa
   * @param {number} conversationId - ID da conversa
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async findByConversation(conversationId, options = {}) {
    const {
      skip = 0,
      take = 50,
      orderBy = { createdAt: 'desc' },
      include = {
        conversation: true,
        user: true,
      }
    } = options;

    return await this.findMany(
      { conversationId },
      include,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar mensagens por status
   * @param {string} status - Status da mensagem
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async findByStatus(status, options = {}) {
    const {
      skip = 0,
      take = 100,
      orderBy = { updatedAt: 'desc' }
    } = options;

    return await this.findMany(
      { status },
      null,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar mensagem por WhatsApp ID
   * @param {string} waMessageId - ID da mensagem no WhatsApp
   * @returns {Promise<Object|null>} Mensagem encontrada ou null
   */
  async findByWaMessageId(waMessageId) {
    return await this.findFirst({ waMessageId });
  }

  /**
   * Buscar mensagem por Client ID
   * @param {string} clientMessageId - ID da mensagem no cliente
   * @returns {Promise<Object|null>} Mensagem encontrada ou null
   */
  async findByClientMessageId(clientMessageId) {
    return await this.findFirst({ clientMessageId });
  }

  /**
   * Buscar mensagens não lidas de uma conversa
   * @param {number} conversationId - ID da conversa
   * @returns {Promise<Array>} Lista de mensagens não lidas
   */
  async findUnreadByConversation(conversationId) {
    return await this.findMany({
      conversationId,
      isFromUser: false,
      isRead: false,
    }, null, { createdAt: 'asc' });
  }

  /**
   * Marcar mensagens como lidas
   * @param {number} conversationId - ID da conversa
   * @param {number} userId - ID do usuário
   * @returns {Promise<Object>} Resultado da atualização
   */
  async markAsRead(conversationId, userId) {
    return await this.prisma.message.updateMany({
      where: {
        conversationId,
        userId,
        isFromUser: false,
        isRead: false,
      },
      data: {
        isRead: true,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Marcar mensagem específica como lida
   * @param {number} messageId - ID da mensagem
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async markMessageAsRead(messageId) {
    return await this.update(messageId, {
      isRead: true,
      updatedAt: new Date(),
    });
  }

  /**
   * Atualizar status da mensagem
   * @param {number} messageId - ID da mensagem
   * @param {string} status - Novo status
   * @param {number} ack - ACK do WhatsApp
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async updateStatus(messageId, status, ack = null) {
    const data = {
      status,
      updatedAt: new Date(),
    };

    if (ack !== null) {
      data.ack = ack;
    }

    return await this.update(messageId, data);
  }

  /**
   * Atualizar WhatsApp ID da mensagem
   * @param {number} messageId - ID da mensagem
   * @param {string} waMessageId - ID da mensagem no WhatsApp
   * @returns {Promise<Object>} Mensagem atualizada
   */
  async updateWaMessageId(messageId, waMessageId) {
    return await this.update(messageId, {
      waMessageId,
      updatedAt: new Date(),
    });
  }

  /**
   * Buscar mensagens de mídia
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens de mídia
   */
  async findMediaMessages(options = {}) {
    const {
      skip = 0,
      take = 50,
      orderBy = { createdAt: 'desc' },
      type = null
    } = options;

    const where = {
      mediaUrl: { not: null },
    };

    if (type) {
      where.messageType = type.toUpperCase();
    }

    return await this.findMany(where, null, orderBy, skip, take);
  }

  /**
   * Buscar mensagens por período
   * @param {Date} startDate - Data inicial
   * @param {Date} endDate - Data final
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens
   */
  async findByDateRange(startDate, endDate, options = {}) {
    const {
      skip = 0,
      take = 100,
      orderBy = { createdAt: 'desc' }
    } = options;

    return await this.findMany(
      {
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      },
      null,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar mensagens de resposta
   * @param {number} messageId - ID da mensagem original
   * @returns {Promise<Array>} Lista de mensagens de resposta
   */
  async findReplies(messageId) {
    return await this.findMany({
      replyToMessageId: messageId,
    }, null, { createdAt: 'asc' });
  }

  /**
   * Contar mensagens por status
   * @param {string} status - Status da mensagem
   * @returns {Promise<number>} Quantidade de mensagens
   */
  async countByStatus(status) {
    return await this.count({ status });
  }

  /**
   * Buscar mensagens com erro
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de mensagens com erro
   */
  async findFailedMessages(options = {}) {
    const {
      skip = 0,
      take = 100,
      orderBy = { updatedAt: 'desc' }
    } = options;

    return await this.findMany(
      {
        status: 'FAILED',
        errorMessage: { not: null },
      },
      null,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar mensagens recentes
   * @param {number} limit - Limite de mensagens
   * @returns {Promise<Array>} Lista de mensagens recentes
   */
  async findRecent(limit = 20) {
    return await this.findMany(
      {},
      {
        conversation: true,
        user: true,
      },
      { createdAt: 'desc' },
      0,
      limit
    );
  }
}

module.exports = MessageRepository;
