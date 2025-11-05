/**
 * Repositório de instâncias WhatsApp
 * @fileoverview Operações específicas para instâncias
 */

const BaseRepository = require('./BaseRepository');

class InstanceRepository extends BaseRepository {
  constructor(prisma) {
    super('instance', prisma);
  }

  /**
   * Buscar instância por telefone
   * @param {string} phone - Número do telefone
   * @returns {Promise<Object|null>} Instância encontrada ou null
   */
  async findByPhone(phone) {
    return await this.findFirst({ phone });
  }

  /**
   * Buscar instâncias por status
   * @param {string} status - Status da instância
   * @returns {Promise<Array>} Lista de instâncias
   */
  async findByStatus(status) {
    return await this.findMany({ status });
  }

  /**
   * Buscar instâncias ativas
   * @returns {Promise<Array>} Lista de instâncias ativas
   */
  async findActiveInstances() {
    return await this.findMany({
      status: { in: ['CONNECTED', 'READY'] },
    });
  }

  /**
   * Atualizar status da instância
   * @param {number} instanceId - ID da instância
   * @param {string} status - Novo status
   * @returns {Promise<Object>} Instância atualizada
   */
  async updateStatus(instanceId, status) {
    const data = {
      status,
      updatedAt: new Date(),
    };

    if (status === 'READY') {
      data.readyAt = new Date();
    }

    if (status === 'CONNECTED' || status === 'READY') {
      data.lastSeenAt = new Date();
    }

    return await this.update(instanceId, data);
  }

  /**
   * Marcar instância como vista
   * @param {number} instanceId - ID da instância
   * @returns {Promise<Object>} Instância atualizada
   */
  async markAsSeen(instanceId) {
    return await this.update(instanceId, {
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    });
  }

  /**
   * Criar ou atualizar instância
   * @param {string} phone - Número do telefone
   * @param {string} status - Status da instância
   * @returns {Promise<Object>} Instância criada ou atualizada
   */
  async upsert(phone, status = 'DISCONNECTED') {
    const existing = await this.findByPhone(phone);
    
    if (existing) {
      return await this.updateStatus(existing.id, status);
    }

    return await this.create({
      phone,
      status,
      readyAt: status === 'READY' ? new Date() : null,
      lastSeenAt: new Date(),
    });
  }

  /**
   * Buscar instância principal
   * @returns {Promise<Object|null>} Instância principal ou null
   */
  async findMainInstance() {
    return await this.findByPhone('main');
  }

  /**
   * Criar instância principal se não existir
   * @returns {Promise<Object>} Instância principal
   */
  async ensureMainInstance() {
    let mainInstance = await this.findMainInstance();
    
    if (!mainInstance) {
      mainInstance = await this.create({
        phone: 'main',
        status: 'DISCONNECTED',
      });
    }

    return mainInstance;
  }

  /**
   * Buscar estatísticas das instâncias
   * @returns {Promise<Object>} Estatísticas das instâncias
   */
  async getStats() {
    const stats = await this.prisma.instance.groupBy({
      by: ['status'],
      _count: {
        id: true,
      },
    });

    const total = await this.count();
    const active = await this.count({
      status: { in: ['CONNECTED', 'READY'] },
    });

    return {
      total,
      active,
      byStatus: stats.reduce((acc, stat) => {
        acc[stat.status] = stat._count.id;
        return acc;
      }, {}),
    };
  }

  /**
   * Limpar instâncias antigas
   * @param {number} daysOld - Dias de idade para considerar antiga
   * @returns {Promise<number>} Quantidade de instâncias removidas
   */
  async cleanupOldInstances(daysOld = 30) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await this.prisma.instance.deleteMany({
      where: {
        status: 'DISCONNECTED',
        lastSeenAt: { lt: cutoffDate },
      },
    });

    return result.count;
  }
}

module.exports = InstanceRepository;
