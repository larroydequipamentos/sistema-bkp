/**
 * Service de banco de dados com Prisma
 * @fileoverview Service adaptado para usar repositórios Prisma
 */

const { getRepositories } = require('../repositories');
const { logger } = require('../utils/logger');

class DatabaseService {
  constructor() {
    this.repos = getRepositories();
  }

  /**
   * Obter repositórios
   * @returns {Object} Repositórios disponíveis
   */
  getRepositories() {
    return this.repos;
  }

  /**
   * Executar transação
   * @param {Function} callback - Função a ser executada na transação
   * @returns {Promise} Resultado da transação
   */
  async transaction(callback) {
    return await this.repos.transaction(callback);
  }

  /**
   * Verificar saúde do banco
   * @returns {Promise<Object>} Status do banco
   */
  async healthCheck() {
    try {
      const start = Date.now();
      
      // Testar conexão
      await this.repos.prisma.$queryRaw`SELECT 1`;
      
      const duration = Date.now() - start;
      
      // Obter estatísticas básicas
      const [userCount, conversationCount, messageCount, instanceCount] = await Promise.all([
        this.repos.user.count(),
        this.repos.conversation.count(),
        this.repos.message.count(),
        this.repos.instance.count(),
      ]);

      return {
        status: 'healthy',
        database: 'postgresql',
        responseTime: `${duration}ms`,
        stats: {
          users: userCount,
          conversations: conversationCount,
          messages: messageCount,
          instances: instanceCount,
        },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      logger.logError(error, { context: 'database_health_check' });
      return {
        status: 'unhealthy',
        database: 'postgresql',
        error: error.message,
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * Obter estatísticas do sistema
   * @returns {Promise<Object>} Estatísticas do sistema
   */
  async getSystemStats() {
    try {
      const [
        totalUsers,
        activeUsers,
        totalConversations,
        unreadConversations,
        totalMessages,
        recentMessages,
        instances,
      ] = await Promise.all([
        this.repos.user.count(),
        this.repos.user.count({ isActive: true }),
        this.repos.conversation.count(),
        this.repos.conversation.count({ unreadCount: { gt: 0 } }),
        this.repos.message.count(),
        this.repos.message.count({
          createdAt: {
            gte: new Date(Date.now() - 24 * 60 * 60 * 1000), // Últimas 24h
          },
        }),
        this.repos.instance.findMany(),
      ]);

      const activeInstances = instances.filter(inst => 
        ['CONNECTED', 'READY'].includes(inst.status)
      ).length;

      return {
        users: {
          total: totalUsers,
          active: activeUsers,
        },
        conversations: {
          total: totalConversations,
          unread: unreadConversations,
        },
        messages: {
          total: totalMessages,
          last24h: recentMessages,
        },
        instances: {
          total: instances.length,
          active: activeInstances,
          status: instances.reduce((acc, inst) => {
            acc[inst.status] = (acc[inst.status] || 0) + 1;
            return acc;
          }, {}),
        },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      logger.logError(error, { context: 'system_stats' });
      throw error;
    }
  }

  /**
   * Limpar dados antigos
   * @param {Object} options - Opções de limpeza
   * @returns {Promise<Object>} Resultado da limpeza
   */
  async cleanup(options = {}) {
    const {
      olderThanDays = 30,
      dryRun = true,
    } = options;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - olderThanDays);

    const results = {};

    try {
      // Limpar mensagens antigas com status failed
      const failedMessages = await this.repos.message.count({
        status: 'FAILED',
        createdAt: { lt: cutoffDate },
      });

      if (!dryRun && failedMessages > 0) {
        const deletedFailed = await this.repos.prisma.message.deleteMany({
          where: {
            status: 'FAILED',
            createdAt: { lt: cutoffDate },
          },
        });
        results.failedMessages = deletedFailed.count;
      } else {
        results.failedMessages = failedMessages;
      }

      // Limpar sessões expiradas
      const expiredSessions = await this.repos.prisma.activeSession.count({
        where: {
          expiresAt: { lt: new Date() },
        },
      });

      if (!dryRun && expiredSessions > 0) {
        const deletedSessions = await this.repos.prisma.activeSession.deleteMany({
          where: {
            expiresAt: { lt: new Date() },
          },
        });
        results.expiredSessions = deletedSessions.count;
      } else {
        results.expiredSessions = expiredSessions;
      }

      // Limpar jobs antigos
      const oldJobs = await this.repos.prisma.sendJob.count({
        where: {
          status: { in: ['DONE', 'FAILED'] },
          completedAt: { lt: cutoffDate },
        },
      });

      if (!dryRun && oldJobs > 0) {
        const deletedJobs = await this.repos.prisma.sendJob.deleteMany({
          where: {
            status: { in: ['DONE', 'FAILED'] },
            completedAt: { lt: cutoffDate },
          },
        });
        results.oldJobs = deletedJobs.count;
      } else {
        results.oldJobs = oldJobs;
      }

      results.dryRun = dryRun;
      results.cutoffDate = cutoffDate.toISOString();

      logger.info('Limpeza de dados concluída', results);
      return results;

    } catch (error) {
      logger.logError(error, { context: 'database_cleanup' });
      throw error;
    }
  }

  /**
   * Fechar conexão
   */
  async disconnect() {
    await this.repos.disconnect();
  }
}

module.exports = DatabaseService;
