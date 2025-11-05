/**
 * Repositório de conversas
 * @fileoverview Operações específicas para conversas
 */

const BaseRepository = require('./BaseRepository');

class ConversationRepository extends BaseRepository {
  constructor(prisma) {
    super('conversation', prisma);
  }

  /**
   * Buscar conversa por JID e instância
   * @param {string} jid - JID da conversa
   * @param {number} instanceId - ID da instância
   * @returns {Promise<Object|null>} Conversa encontrada ou null
   */
  async findByJidAndInstance(jid, instanceId) {
    return await this.findFirst({
      jid,
      instanceId,
    });
  }

  /**
   * Buscar conversas de um usuário
   * @param {number} userId - ID do usuário
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de conversas
   */
  async findByUser(userId, options = {}) {
    const { 
      skip, 
      take, 
      orderBy = { updatedAt: 'desc' },
      include = {
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' }
        }
      }
    } = options;

    return await this.findMany(
      { userId },
      include,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar conversas de uma instância
   * @param {number} instanceId - ID da instância
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de conversas
   */
  async findByInstance(instanceId, options = {}) {
    const { 
      skip, 
      take, 
      orderBy = { updatedAt: 'desc' },
      include = {
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' }
        }
      }
    } = options;

    return await this.findMany(
      { instanceId },
      include,
      orderBy,
      skip,
      take
    );
  }

  /**
   * Buscar conversas não lidas
   * @param {number} userId - ID do usuário
   * @returns {Promise<Array>} Lista de conversas não lidas
   */
  async findUnreadConversations(userId) {
    return await this.findMany({
      userId,
      unreadCount: { gt: 0 },
    });
  }

  /**
   * Buscar conversas fixadas
   * @param {number} userId - ID do usuário
   * @returns {Promise<Array>} Lista de conversas fixadas
   */
  async findPinnedConversations(userId) {
    return await this.findMany({
      userId,
      isPinned: true,
    }, null, { updatedAt: 'desc' });
  }

  /**
   * Atualizar última mensagem da conversa
   * @param {number} conversationId - ID da conversa
   * @param {string} lastMessage - Última mensagem
   * @param {Date} lastMessageTime - Timestamp da última mensagem
   * @returns {Promise<Object>} Conversa atualizada
   */
  async updateLastMessage(conversationId, lastMessage, lastMessageTime) {
    return await this.update(conversationId, {
      lastMessage,
      lastMessageTime,
      lastMessagePreview: lastMessage?.substring(0, 100) || null,
      updatedAt: new Date(),
    });
  }

  /**
   * Incrementar contador de não lidas
   * @param {number} conversationId - ID da conversa
   * @param {number} count - Quantidade para incrementar
   * @returns {Promise<Object>} Conversa atualizada
   */
  async incrementUnreadCount(conversationId, count = 1) {
    const conversation = await this.findById(conversationId);
    if (!conversation) {
      throw new Error('Conversa não encontrada');
    }

    return await this.update(conversationId, {
      unreadCount: conversation.unreadCount + count,
      updatedAt: new Date(),
    });
  }

  /**
   * Zerar contador de não lidas
   * @param {number} conversationId - ID da conversa
   * @returns {Promise<Object>} Conversa atualizada
   */
  async resetUnreadCount(conversationId) {
    return await this.update(conversationId, {
      unreadCount: 0,
      markedUnread: false,
      updatedAt: new Date(),
    });
  }

  /**
   * Fixar/desfixar conversa
   * @param {number} conversationId - ID da conversa
   * @param {boolean} pinned - Se deve fixar
   * @returns {Promise<Object>} Conversa atualizada
   */
  async togglePin(conversationId, pinned) {
    return await this.update(conversationId, {
      isPinned: pinned,
      updatedAt: new Date(),
    });
  }

  /**
   * Atualizar etiquetas da conversa
   * @param {number} conversationId - ID da conversa
   * @param {Array} labels - Lista de etiquetas
   * @returns {Promise<Object>} Conversa atualizada
   */
  async updateLabels(conversationId, labels) {
    return await this.update(conversationId, {
      labels: labels || [],
      updatedAt: new Date(),
    });
  }

  /**
   * Buscar conversas por etiqueta
   * @param {number} userId - ID do usuário
   * @param {string} label - Etiqueta para buscar
   * @returns {Promise<Array>} Lista de conversas com a etiqueta
   */
  async findByLabel(userId, label) {
    return await this.rawQuery(
      `SELECT * FROM conversations 
       WHERE user_id = $1 
       AND labels::text LIKE $2`,
      [userId, `%"${label}"%`]
    );
  }

  /**
   * Buscar conversas por tipo
   * @param {number} userId - ID do usuário
   * @param {string} type - Tipo da conversa (individual/group)
   * @returns {Promise<Array>} Lista de conversas do tipo
   */
  async findByType(userId, type) {
    return await this.findMany({
      userId,
      conversationType: type.toUpperCase(),
    });
  }
}

module.exports = ConversationRepository;
