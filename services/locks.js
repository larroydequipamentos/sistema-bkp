/**
 * Serviço de Locks Distribuídos para WhatsApp
 * - Evita sessões simultâneas
 * - Usa Redis para locks distribuídos
 * - Fallback para memória local
 */

const redisClient = require('../lib/redis');
const logger = require('../utils/logger');

class LocksService {
  constructor() {
    this.redis = redisClient;
    this.fallbackLocks = new Map(); // Fallback quando Redis não está disponível
    this.defaultTtl = 30; // 30 segundos por padrão
  }

  /**
   * Gera chave de lock
   * @param {string} type - Tipo de lock (ex: 'session', 'instance')
   * @param {string} identifier - Identificador único
   * @returns {string} - Chave do lock
   */
  generateKey(type, identifier) {
    return `${type}:${identifier}`;
  }

  /**
   * Adquire lock
   * @param {string} type - Tipo de lock
   * @param {string} identifier - Identificador único
   * @param {number} ttlSeconds - TTL em segundos (opcional)
   * @returns {Promise<boolean>} - true se adquiriu com sucesso
   */
  async acquire(type, identifier, ttlSeconds = null) {
    const key = this.generateKey(type, identifier);
    const ttl = ttlSeconds || this.defaultTtl;
    
    if (this.redis.isConnected()) {
      return await this.redis.locks.acquire(key, ttl);
    } else {
      return this._acquireFallback(key, ttl);
    }
  }

  /**
   * Libera lock
   * @param {string} type - Tipo de lock
   * @param {string} identifier - Identificador único
   * @returns {Promise<boolean>} - true se liberou com sucesso
   */
  async release(type, identifier) {
    const key = this.generateKey(type, identifier);
    
    if (this.redis.isConnected()) {
      return await this.redis.locks.release(key);
    } else {
      return this._releaseFallback(key);
    }
  }

  /**
   * Verifica se lock existe
   * @param {string} type - Tipo de lock
   * @param {string} identifier - Identificador único
   * @returns {Promise<boolean>} - true se existe
   */
  async exists(type, identifier) {
    const key = this.generateKey(type, identifier);
    
    if (this.redis.isConnected()) {
      return await this.redis.locks.exists(key);
    } else {
      return this._existsFallback(key);
    }
  }

  /**
   * Adquire lock com retry automático
   * @param {string} type - Tipo de lock
   * @param {string} identifier - Identificador único
   * @param {number} ttlSeconds - TTL em segundos
   * @param {number} maxRetries - Máximo de tentativas
   * @param {number} retryDelayMs - Delay entre tentativas em ms
   * @returns {Promise<boolean>} - true se adquiriu com sucesso
   */
  async acquireWithRetry(type, identifier, ttlSeconds = null, maxRetries = 5, retryDelayMs = 1000) {
    const ttl = ttlSeconds || this.defaultTtl;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const acquired = await this.acquire(type, identifier, ttl);
      
      if (acquired) {
        logger.info(`🔒 Lock adquirido: ${type}:${identifier} (tentativa ${attempt})`);
        return true;
      }
      
      if (attempt < maxRetries) {
        logger.info(`⏳ Aguardando para adquirir lock: ${type}:${identifier} (tentativa ${attempt}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, retryDelayMs));
      }
    }
    
    logger.warn(`❌ Falha ao adquirir lock após ${maxRetries} tentativas: ${type}:${identifier}`);
    return false;
  }

  /**
   * Executa função com lock automático
   * @param {string} type - Tipo de lock
   * @param {string} identifier - Identificador único
   * @param {Function} fn - Função a executar
   * @param {number} ttlSeconds - TTL em segundos
   * @returns {Promise<any>} - Resultado da função
   */
  async withLock(type, identifier, fn, ttlSeconds = null) {
    const acquired = await this.acquireWithRetry(type, identifier, ttlSeconds);
    
    if (!acquired) {
      throw new Error(`Não foi possível adquirir lock: ${type}:${identifier}`);
    }
    
    try {
      const result = await fn();
      return result;
    } finally {
      await this.release(type, identifier);
    }
  }

  /**
   * Locks específicos para WhatsApp
   */
  get whatsapp() {
    return {
      /**
       * Adquire lock de sessão
       * @param {string} sessionId - ID da sessão
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<boolean>}
       */
      async acquireSession(sessionId, ttlSeconds = 60) {
        return await this.acquire('session', sessionId, ttlSeconds);
      },

      /**
       * Libera lock de sessão
       * @param {string} sessionId - ID da sessão
       * @returns {Promise<boolean>}
       */
      async releaseSession(sessionId) {
        return await this.release('session', sessionId);
      },

      /**
       * Adquire lock de instância
       * @param {string} instanceId - ID da instância
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<boolean>}
       */
      async acquireInstance(instanceId, ttlSeconds = 30) {
        return await this.acquire('instance', instanceId, ttlSeconds);
      },

      /**
       * Libera lock de instância
       * @param {string} instanceId - ID da instância
       * @returns {Promise<boolean>}
       */
      async releaseInstance(instanceId) {
        return await this.release('instance', instanceId);
      },

      /**
       * Executa função com lock de sessão
       * @param {string} sessionId - ID da sessão
       * @param {Function} fn - Função a executar
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<any>}
       */
      async withSessionLock(sessionId, fn, ttlSeconds = 60) {
        return await this.withLock('session', sessionId, fn, ttlSeconds);
      },

      /**
       * Executa função com lock de instância
       * @param {string} instanceId - ID da instância
       * @param {Function} fn - Função a executar
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<any>}
       */
      async withInstanceLock(instanceId, fn, ttlSeconds = 30) {
        return await this.withLock('instance', instanceId, fn, ttlSeconds);
      }
    };
  }

  /**
   * Obtém estatísticas de locks
   * @returns {Promise<Object>}
   */
  async getStats() {
    const redisStats = await this.redis.getStats();
    
    return {
      redis: redisStats,
      fallback: {
        locksCount: this.fallbackLocks.size,
        locks: Array.from(this.fallbackLocks.keys())
      }
    };
  }

  /**
   * Limpa locks expirados do fallback
   */
  cleanup() {
    const now = Date.now();
    
    for (const [key, data] of this.fallbackLocks.entries()) {
      if (now > data.expiresAt) {
        this.fallbackLocks.delete(key);
      }
    }
  }

  // ===== MÉTODOS FALLBACK (quando Redis não está disponível) =====

  _acquireFallback(key, ttlSeconds) {
    const now = Date.now();
    const expiresAt = now + (ttlSeconds * 1000);
    
    if (this.fallbackLocks.has(key)) {
      const data = this.fallbackLocks.get(key);
      if (now < data.expiresAt) {
        return false; // Lock ainda ativo
      }
    }
    
    this.fallbackLocks.set(key, { expiresAt });
    return true;
  }

  _releaseFallback(key) {
    return this.fallbackLocks.delete(key);
  }

  _existsFallback(key) {
    if (!this.fallbackLocks.has(key)) {
      return false;
    }
    
    const data = this.fallbackLocks.get(key);
    const now = Date.now();
    
    if (now > data.expiresAt) {
      this.fallbackLocks.delete(key);
      return false;
    }
    
    return true;
  }
}

// Singleton
const locksService = new LocksService();

// Cleanup periódico a cada 2 minutos (apenas para fallback)
setInterval(() => {
  locksService.cleanup();
}, 2 * 60 * 1000);

module.exports = locksService;
