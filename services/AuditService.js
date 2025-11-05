/**
 * Serviço de Auditoria
 * @fileoverview Serviço para gerenciar logs de auditoria do sistema
 */

const Audit = require('../models/Audit');
const logger = require('../utils/logger');

class AuditService {
  /**
   * Registrar ação de auditoria
   * @param {Object} params - Parâmetros da auditoria
   * @param {number} params.userId - ID do usuário
   * @param {string} params.tenantId - ID do tenant
   * @param {string} params.action - Ação realizada
   * @param {string} params.resource - Recurso afetado
   * @param {string} params.resourceId - ID do recurso (opcional)
   * @param {Object} params.metadata - Metadados adicionais (opcional)
   * @param {string} params.ipAddress - Endereço IP (opcional)
   * @param {string} params.userAgent - User Agent (opcional)
   * @returns {Promise<Object>} Log de auditoria criado
   */
  static async logAction({
    userId,
    tenantId,
    action,
    resource,
    resourceId = null,
    metadata = {},
    ipAddress = null,
    userAgent = null
  }) {
    try {
      const auditData = {
        user_id: userId,
        tenant_id: tenantId,
        action,
        resource,
        resource_id: resourceId,
        metadata,
        ip_address: ipAddress,
        user_agent: userAgent
      };

      const audit = await Audit.create(auditData);

      logger.info('Ação auditada', {
        auditId: audit.id,
        userId,
        tenantId,
        action,
        resource,
        resourceId,
        ipAddress
      });

      return audit;
    } catch (error) {
      logger.error('Erro ao registrar auditoria', {
        error: error.message,
        userId,
        tenantId,
        action,
        resource
      });
      throw error;
    }
  }

  /**
   * Registrar login de usuário
   * @param {Object} params - Parâmetros do login
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logLogin({ userId, tenantId, ipAddress, userAgent, success = true }) {
    return await this.logAction({
      userId,
      tenantId,
      action: success ? 'login' : 'login_failed',
      resource: 'user',
      resourceId: userId.toString(),
      metadata: { success },
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar logout de usuário
   * @param {Object} params - Parâmetros do logout
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logLogout({ userId, tenantId, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'logout',
      resource: 'user',
      resourceId: userId.toString(),
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar criação de recurso
   * @param {Object} params - Parâmetros da criação
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logCreate({ userId, tenantId, resource, resourceId, metadata = {}, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'create',
      resource,
      resourceId: resourceId?.toString(),
      metadata,
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar atualização de recurso
   * @param {Object} params - Parâmetros da atualização
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logUpdate({ userId, tenantId, resource, resourceId, metadata = {}, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'update',
      resource,
      resourceId: resourceId?.toString(),
      metadata,
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar exclusão de recurso
   * @param {Object} params - Parâmetros da exclusão
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logDelete({ userId, tenantId, resource, resourceId, metadata = {}, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'delete',
      resource,
      resourceId: resourceId?.toString(),
      metadata,
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar envio de mensagem
   * @param {Object} params - Parâmetros do envio
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logMessageSend({ userId, tenantId, messageId, conversationId, messageType, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'send_message',
      resource: 'message',
      resourceId: messageId?.toString(),
      metadata: {
        conversationId,
        messageType
      },
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar acesso a dados sensíveis
   * @param {Object} params - Parâmetros do acesso
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logSensitiveAccess({ userId, tenantId, resource, resourceId, metadata = {}, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'sensitive_access',
      resource,
      resourceId: resourceId?.toString(),
      metadata,
      ipAddress,
      userAgent
    });
  }

  /**
   * Registrar tentativa de acesso negado
   * @param {Object} params - Parâmetros do acesso negado
   * @returns {Promise<Object>} Log de auditoria
   */
  static async logAccessDenied({ userId, tenantId, resource, reason, ipAddress, userAgent }) {
    return await this.logAction({
      userId,
      tenantId,
      action: 'access_denied',
      resource,
      metadata: { reason },
      ipAddress,
      userAgent
    });
  }

  /**
   * Obter logs de auditoria por tenant
   * @param {string} tenantId - ID do tenant
   * @param {Object} filters - Filtros de busca
   * @returns {Promise<Array>} Lista de logs
   */
  static async getLogsByTenant(tenantId, filters = {}) {
    const {
      startDate,
      endDate,
      action,
      resource,
      userId,
      limit = 100,
      offset = 0
    } = filters;

    let where = { tenant_id: tenantId };

    if (startDate && endDate) {
      where.created_at = {
        $gte: startDate,
        $lte: endDate
      };
    }

    if (action) where.action = action;
    if (resource) where.resource = resource;
    if (userId) where.user_id = userId;

    return await Audit.findByTenant(tenantId, limit, offset);
  }

  /**
   * Obter estatísticas de auditoria
   * @param {string} tenantId - ID do tenant
   * @param {Object} filters - Filtros de busca
   * @returns {Promise<Object>} Estatísticas
   */
  static async getStats(tenantId, filters = {}) {
    const { startDate, endDate } = filters;
    
    const stats = await Audit.getStatsByTenant(tenantId, startDate, endDate);
    const topActions = await Audit.getTopActionsByTenant(tenantId, 10, startDate, endDate);
    const topUsers = await Audit.getTopUsersByTenant(tenantId, 10, startDate, endDate);

    return {
      ...stats,
      topActions,
      topUsers
    };
  }

  /**
   * Limpar logs antigos
   * @param {number} daysOld - Dias para manter os logs
   * @returns {Promise<number>} Quantidade de logs removidos
   */
  static async cleanupOldLogs(daysOld = 90) {
    try {
      const deletedCount = await Audit.cleanupOldLogs(daysOld);
      
      logger.info('Logs de auditoria limpos', {
        deletedCount,
        daysOld
      });

      return deletedCount;
    } catch (error) {
      logger.error('Erro ao limpar logs de auditoria', {
        error: error.message,
        daysOld
      });
      throw error;
    }
  }

  /**
   * Middleware para auditoria automática
   * @param {string} action - Ação a ser auditada
   * @param {string} resource - Recurso afetado
   * @returns {Function} Middleware
   */
  static auditMiddleware(action, resource) {
    return async (req, res, next) => {
      const originalSend = res.send;
      
      res.send = function(data) {
        // Registrar auditoria após a resposta
        if (req.user && req.user.tenant_id) {
          AuditService.logAction({
            userId: req.user.id,
            tenantId: req.user.tenant_id,
            action,
            resource,
            resourceId: req.params.id,
            metadata: {
              method: req.method,
              path: req.path,
              statusCode: res.statusCode,
              body: req.method !== 'GET' ? req.body : undefined
            },
            ipAddress: req.ip,
            userAgent: req.get('User-Agent')
          }).catch(error => {
            logger.error('Erro ao registrar auditoria automática', {
              error: error.message,
              action,
              resource,
              userId: req.user?.id
            });
          });
        }

        originalSend.call(this, data);
      };

      next();
    };
  }
}

module.exports = AuditService;
