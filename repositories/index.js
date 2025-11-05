/**
 * Repositórios principais
 * @fileoverview Agregação de todos os repositórios
 */

const { getPrismaClient } = require('../lib/prisma');
const UserRepository = require('./UserRepository');
const ConversationRepository = require('./ConversationRepository');
const MessageRepository = require('./MessageRepository');
const InstanceRepository = require('./InstanceRepository');

class Repositories {
  constructor() {
    this.prisma = getPrismaClient();
    this.user = new UserRepository(this.prisma);
    this.conversation = new ConversationRepository(this.prisma);
    this.message = new MessageRepository(this.prisma);
    this.instance = new InstanceRepository(this.prisma);
  }

  /**
   * Obter cliente Prisma
   * @returns {PrismaClient} Cliente Prisma
   */
  getPrisma() {
    return this.prisma;
  }

  /**
   * Executar transação
   * @param {Function} callback - Função a ser executada na transação
   * @returns {Promise} Resultado da transação
   */
  async transaction(callback) {
    return await this.prisma.$transaction(callback);
  }

  /**
   * Fechar conexão
   */
  async disconnect() {
    await this.prisma.$disconnect();
  }
}

// Singleton dos repositórios
let repositories = null;

/**
 * Obter instância dos repositórios
 * @returns {Repositories} Instância dos repositórios
 */
function getRepositories() {
  if (!repositories) {
    repositories = new Repositories();
  }
  return repositories;
}

module.exports = {
  Repositories,
  getRepositories,
};
