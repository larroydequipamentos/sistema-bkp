/**
 * Repositório de usuários
 * @fileoverview Operações específicas para usuários
 */

const BaseRepository = require('./BaseRepository');

class UserRepository extends BaseRepository {
  constructor(prisma) {
    super('user', prisma);
  }

  /**
   * Buscar usuário por username
   * @param {string} username - Nome de usuário
   * @returns {Promise<Object|null>} Usuário encontrado ou null
   */
  async findByUsername(username) {
    return await this.findFirst({ username });
  }

  /**
   * Buscar usuário por email
   * @param {string} email - Email do usuário
   * @returns {Promise<Object|null>} Usuário encontrado ou null
   */
  async findByEmail(email) {
    return await this.findFirst({ email });
  }

  /**
   * Buscar usuários ativos
   * @param {Object} options - Opções de busca
   * @returns {Promise<Array>} Lista de usuários ativos
   */
  async findActiveUsers(options = {}) {
    const { skip, take, orderBy } = options;
    return await this.findMany(
      { isActive: true },
      null,
      orderBy || { createdAt: 'desc' },
      skip,
      take
    );
  }

  /**
   * Atualizar última atividade do usuário
   * @param {number} userId - ID do usuário
   * @returns {Promise<Object>} Usuário atualizado
   */
  async updateLastActivity(userId) {
    return await this.update(userId, {
      updatedAt: new Date(),
    });
  }

  /**
   * Desativar usuário
   * @param {number} userId - ID do usuário
   * @returns {Promise<Object>} Usuário desativado
   */
  async deactivateUser(userId) {
    return await this.update(userId, {
      isActive: false,
      updatedAt: new Date(),
    });
  }

  /**
   * Ativar usuário
   * @param {number} userId - ID do usuário
   * @returns {Promise<Object>} Usuário ativado
   */
  async activateUser(userId) {
    return await this.update(userId, {
      isActive: true,
      updatedAt: new Date(),
    });
  }
}

module.exports = UserRepository;
