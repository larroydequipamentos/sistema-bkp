/**
 * Serviço de Idempotência para WhatsApp
 * - Evita envio duplicado de mensagens
 * - Usa Redis para persistência
 * - Fallback para memória local
 */

const redisClient = require('../lib/redis');
const logger = require('../utils/logger');

class IdempotencyService {
  constructor() {
    this.redis = redisClient;
    this.fallbackCache = new Map(); // Fallback quando Redis não está disponível
    this.defaultTtl = 3600; // 1 hora por padrão
  }

  /**
   * Gera chave única para mensagem
   * @param {string} clientMsgId - ID único da mensagem do cliente
   * @param {string} jid - JID do destinatário
   * @param {string} instanceId - ID da instância
   * @returns {string} - Chave única
   */
  generateKey(clientMsgId, jid, instanceId = 'default') {
    return `${instanceId}:${jid}:${clientMsgId}`;
  }

  /**
   * Verifica se mensagem já foi processada
   * @param {string} clientMsgId - ID único da mensagem do cliente
   * @param {string} jid - JID do destinatário
   * @param {string} instanceId - ID da instância
   * @returns {Promise<boolean>} - true se já foi processada
   */
  async hasBeenProcessed(clientMsgId, jid, instanceId = 'default') {
    const key = this.generateKey(clientMsgId, jid, instanceId);
    
    if (this.redis.isConnected()) {
      return await this.redis.idempotency.has(key);
    } else {
      return this._hasBeenProcessedFallback(key);
    }
  }

  /**
   * Marca mensagem como processada
   * @param {string} clientMsgId - ID único da mensagem do cliente
   * @param {string} jid - JID do destinatário
   * @param {string} instanceId - ID da instância
   * @param {number} ttlSeconds - TTL em segundos (opcional)
   * @returns {Promise<boolean>} - true se marcou com sucesso
   */
  async markAsProcessed(clientMsgId, jid, instanceId = 'default', ttlSeconds = null) {
    const key = this.generateKey(clientMsgId, jid, instanceId);
    const ttl = ttlSeconds || this.defaultTtl;
    
    if (this.redis.isConnected()) {
      return await this.redis.idempotency.set(key, ttl);
    } else {
      return this._markAsProcessedFallback(key, ttl);
    }
  }

  /**
   * Remove marcação de processamento (para casos especiais)
   * @param {string} clientMsgId - ID único da mensagem do cliente
   * @param {string} jid - JID do destinatário
   * @param {string} instanceId - ID da instância
   * @returns {Promise<boolean>} - true se removeu com sucesso
   */
  async unmarkAsProcessed(clientMsgId, jid, instanceId = 'default') {
    const key = this.generateKey(clientMsgId, jid, instanceId);
    
    if (this.redis.isConnected()) {
      return await this.redis.idempotency.delete(key);
    } else {
      return this._unmarkAsProcessedFallback(key);
    }
  }

  /**
   * Verifica e marca mensagem como processada (operação atômica)
   * @param {string} clientMsgId - ID único da mensagem do cliente
   * @param {string} jid - JID do destinatário
   * @param {string} instanceId - ID da instância
   * @param {number} ttlSeconds - TTL em segundos (opcional)
   * @returns {Promise<{alreadyProcessed: boolean, marked: boolean}>}
   */
  async checkAndMark(clientMsgId, jid, instanceId = 'default', ttlSeconds = null) {
    const key = this.generateKey(clientMsgId, jid, instanceId);
    const ttl = ttlSeconds || this.defaultTtl;
    
    if (this.redis.isConnected()) {
      // Verificar se já existe
      const exists = await this.redis.idempotency.has(key);
      
      if (exists) {
        return { alreadyProcessed: true, marked: false };
      }
      
      // Marcar como processada
      const marked = await this.redis.idempotency.set(key, ttl);
      return { alreadyProcessed: false, marked };
    } else {
      return this._checkAndMarkFallback(key, ttl);
    }
  }

  /**
   * Obtém estatísticas de idempotência
   * @returns {Promise<Object>}
   */
  async getStats() {
    const redisStats = await this.redis.getStats();
    
    return {
      redis: redisStats,
      fallback: {
        cacheSize: this.fallbackCache.size,
        keys: Array.from(this.fallbackCache.keys())
      }
    };
  }

  /**
   * Limpa cache de fallback
   */
  cleanup() {
    const now = Date.now();
    const cutoff = now - (this.defaultTtl * 1000);
    
    for (const [key, timestamp] of this.fallbackCache.entries()) {
      if (timestamp < cutoff) {
        this.fallbackCache.delete(key);
      }
    }
  }

  // ===== MÉTODOS FALLBACK (quando Redis não está disponível) =====

  _hasBeenProcessedFallback(key) {
    return this.fallbackCache.has(key);
  }

  _markAsProcessedFallback(key, ttlSeconds) {
    const now = Date.now();
    this.fallbackCache.set(key, now);
    
    // Agendar remoção automática
    setTimeout(() => {
      this.fallbackCache.delete(key);
    }, ttlSeconds * 1000);
    
    return true;
  }

  _unmarkAsProcessedFallback(key) {
    return this.fallbackCache.delete(key);
  }

  _checkAndMarkFallback(key, ttlSeconds) {
    const exists = this.fallbackCache.has(key);
    
    if (exists) {
      return { alreadyProcessed: true, marked: false };
    }
    
    const now = Date.now();
    this.fallbackCache.set(key, now);
    
    // Agendar remoção automática
    setTimeout(() => {
      this.fallbackCache.delete(key);
    }, ttlSeconds * 1000);
    
    return { alreadyProcessed: false, marked: true };
  }
}

// Singleton
const idempotencyService = new IdempotencyService();

// Cleanup periódico a cada 10 minutos (apenas para fallback)
setInterval(() => {
  idempotencyService.cleanup();
}, 10 * 60 * 1000);

module.exports = idempotencyService;
