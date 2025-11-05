/**
 * Repositório base com operações CRUD genéricas e suporte a multi-tenant
 * @fileoverview Classe base para todos os repositórios
 */

const { logger } = require('../utils/logger');

class BaseRepository {
  constructor(model, prisma) {
    this.model = model;
    this.prisma = prisma;
  }

  /**
   * Aplicar filtro de tenant_id automaticamente
   * @param {Object} where - Condições de busca
   * @param {string} tenantId - ID do tenant
   * @returns {Object} Condições com filtro de tenant
   */
  _applyTenantFilter(where = {}, tenantId = null) {
    if (tenantId) {
      return { ...where, tenant_id: tenantId };
    }
    return where;
  }

  /**
   * Criar um novo registro
   * @param {Object} data - Dados do registro
   * @returns {Promise<Object>} Registro criado
   */
  async create(data) {
    try {
      const result = await this.prisma[this.model].create({
        data,
      });
      
      logger.database.debug({
        model: this.model,
        operation: 'create',
        id: result.id,
      }, 'Record created');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_create',
        model: this.model,
        data: JSON.stringify(data)
      });
      throw error;
    }
  }

  /**
   * Buscar por ID
   * @param {number} id - ID do registro
   * @param {Object} include - Relacionamentos para incluir
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<Object|null>} Registro encontrado ou null
   */
  async findById(id, include = null, tenantId = null) {
    try {
      const where = { id: parseInt(id) };
      const options = { where: this._applyTenantFilter(where, tenantId) };
      if (include) {
        options.include = include;
      }

      const result = await this.prisma[this.model].findUnique(options);
      
      logger.database.debug({
        model: this.model,
        operation: 'findById',
        id,
        tenantId,
        found: !!result,
      }, 'Record found by ID');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_findById',
        model: this.model,
        id,
        tenantId
      });
      throw error;
    }
  }

  /**
   * Buscar todos os registros
   * @param {Object} where - Condições de busca
   * @param {Object} include - Relacionamentos para incluir
   * @param {Object} orderBy - Ordenação
   * @param {number} skip - Registros para pular
   * @param {number} take - Quantidade de registros
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<Array>} Lista de registros
   */
  async findMany(where = {}, include = null, orderBy = null, skip = null, take = null, tenantId = null) {
    try {
      const filteredWhere = this._applyTenantFilter(where, tenantId);
      const options = { where: filteredWhere };
      
      if (include) options.include = include;
      if (orderBy) options.orderBy = orderBy;
      if (skip !== null) options.skip = skip;
      if (take !== null) options.take = take;

      const result = await this.prisma[this.model].findMany(options);
      
      logger.database.debug({
        model: this.model,
        operation: 'findMany',
        count: result.length,
        where: JSON.stringify(filteredWhere),
        tenantId,
      }, 'Records found');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_findMany',
        model: this.model,
        where: JSON.stringify(where),
        tenantId
      });
      throw error;
    }
  }

  /**
   * Buscar o primeiro registro que atende às condições
   * @param {Object} where - Condições de busca
   * @param {Object} include - Relacionamentos para incluir
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<Object|null>} Primeiro registro encontrado ou null
   */
  async findFirst(where = {}, include = null, tenantId = null) {
    try {
      const filteredWhere = this._applyTenantFilter(where, tenantId);
      const options = { where: filteredWhere };
      if (include) options.include = include;

      const result = await this.prisma[this.model].findFirst(options);
      
      logger.database.debug({
        model: this.model,
        operation: 'findFirst',
        found: !!result,
        where: JSON.stringify(filteredWhere),
        tenantId,
      }, 'First record found');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_findFirst',
        model: this.model,
        where: JSON.stringify(where),
        tenantId
      });
      throw error;
    }
  }

  /**
   * Atualizar registro por ID
   * @param {number} id - ID do registro
   * @param {Object} data - Dados para atualizar
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<Object>} Registro atualizado
   */
  async update(id, data, tenantId = null) {
    try {
      const where = { id: parseInt(id) };
      const result = await this.prisma[this.model].update({
        where: this._applyTenantFilter(where, tenantId),
        data,
      });
      
      logger.database.debug({
        model: this.model,
        operation: 'update',
        id,
        tenantId,
      }, 'Record updated');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_update',
        model: this.model,
        id,
        tenantId,
        data: JSON.stringify(data)
      });
      throw error;
    }
  }

  /**
   * Deletar registro por ID
   * @param {number} id - ID do registro
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<Object>} Registro deletado
   */
  async delete(id, tenantId = null) {
    try {
      const where = { id: parseInt(id) };
      const result = await this.prisma[this.model].delete({
        where: this._applyTenantFilter(where, tenantId),
      });
      
      logger.database.debug({
        model: this.model,
        operation: 'delete',
        id,
        tenantId,
      }, 'Record deleted');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_delete',
        model: this.model,
        id,
        tenantId
      });
      throw error;
    }
  }

  /**
   * Contar registros
   * @param {Object} where - Condições de busca
   * @param {string} tenantId - ID do tenant (opcional)
   * @returns {Promise<number>} Quantidade de registros
   */
  async count(where = {}, tenantId = null) {
    try {
      const filteredWhere = this._applyTenantFilter(where, tenantId);
      const result = await this.prisma[this.model].count({ where: filteredWhere });
      
      logger.database.debug({
        model: this.model,
        operation: 'count',
        count: result,
        where: JSON.stringify(filteredWhere),
        tenantId,
      }, 'Records counted');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_count',
        model: this.model,
        where: JSON.stringify(where),
        tenantId
      });
      throw error;
    }
  }

  /**
   * Executar query SQL raw
   * @param {string} query - Query SQL
   * @param {Array} params - Parâmetros da query
   * @returns {Promise} Resultado da query
   */
  async rawQuery(query, params = []) {
    try {
      const result = await this.prisma.$queryRawUnsafe(query, ...params);
      
      logger.database.debug({
        model: this.model,
        operation: 'rawQuery',
        query: query.substring(0, 100) + '...',
      }, 'Raw query executed');
      
      return result;
    } catch (error) {
      logger.logError(error, { 
        context: 'repository_rawQuery',
        model: this.model,
        query: query.substring(0, 100) + '...'
      });
      throw error;
    }
  }
}

module.exports = BaseRepository;
