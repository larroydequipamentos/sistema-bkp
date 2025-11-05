/**
 * Rate Limiter com Redis para WhatsApp
 * - Por JID: máximo 1 mensagem por segundo
 * - Por instância: máximo 20 mensagens por minuto
 * - Usa Redis para persistência e escalabilidade
 */

const redisClient = require('../lib/redis');
const logger = require('../utils/logger');

class RateLimiterRedis {
  constructor() {
    this.redis = redisClient;
    
    // Limites
    this.JID_LIMIT_MS = 1000; // 1 segundo entre mensagens por JID
    this.INSTANCE_LIMIT_COUNT = 20; // 20 mensagens por minuto
    this.INSTANCE_LIMIT_MS = 60000; // 1 minuto
    
    // Fallback para quando Redis não está disponível
    this.fallbackLimits = new Map();
    this.fallbackInstance = { minute: null, count: 0 };
  }

  /**
   * Verifica se pode enviar mensagem para um JID
   * @param {string} jid - JID do destinatário
   * @returns {Promise<boolean>} - true se pode enviar
   */
  async canSendToJid(jid) {
    if (this.redis.isConnected()) {
      const result = await this.redis.rateLimiter.check(
        `jid:${jid}`, 
        this.JID_LIMIT_MS, 
        1
      );
      return result.canProceed;
    } else {
      // Fallback para memória local
      return this._canSendToJidFallback(jid);
    }
  }

  /**
   * Verifica se pode enviar mensagem (limite da instância)
   * @returns {Promise<boolean>} - true se pode enviar
   */
  async canSendToInstance() {
    if (this.redis.isConnected()) {
      const result = await this.redis.rateLimiter.check(
        'instance', 
        this.INSTANCE_LIMIT_MS, 
        this.INSTANCE_LIMIT_COUNT
      );
      return result.canProceed;
    } else {
      // Fallback para memória local
      return this._canSendToInstanceFallback();
    }
  }

  /**
   * Verifica se pode enviar mensagem (ambos os limites)
   * @param {string} jid - JID do destinatário
   * @returns {Promise<Object>} - { canSend: boolean, waitTime?: number, reason?: string }
   */
  async checkLimits(jid) {
    // Verificar limite da instância primeiro
    if (!(await this.canSendToInstance())) {
      const waitTime = await this.getNextMinuteWaitTime();
      return {
        canSend: false,
        reason: 'instance_limit',
        waitTime
      };
    }
    
    // Verificar limite do JID
    if (!(await this.canSendToJid(jid))) {
      const waitTime = await this.getJidWaitTime(jid);
      return {
        canSend: false,
        reason: 'jid_limit',
        waitTime
      };
    }
    
    return { canSend: true };
  }

  /**
   * Registra envio de mensagem (incrementa contadores)
   * @param {string} jid - JID do destinatário
   * @returns {Promise<void>}
   */
  async recordSend(jid) {
    if (this.redis.isConnected()) {
      // Incrementar contador do JID
      await this.redis.rateLimiter.increment(
        `jid:${jid}`, 
        this.JID_LIMIT_MS, 
        1
      );
      
      // Incrementar contador da instância
      await this.redis.rateLimiter.increment(
        'instance', 
        this.INSTANCE_LIMIT_MS, 
        this.INSTANCE_LIMIT_COUNT
      );
    } else {
      // Fallback para memória local
      this._recordSendFallback(jid);
    }
  }

  /**
   * Aguarda até poder enviar
   * @param {string} jid - JID do destinatário
   * @returns {Promise<void>}
   */
  async waitUntilCanSend(jid) {
    while (true) {
      const result = await this.checkLimits(jid);
      
      if (result.canSend) {
        return;
      }
      
      const waitTime = result.waitTime || 1000;
      logger.info(`⏳ Aguardando ${waitTime}ms para rate limit (${result.reason})...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
  }

  /**
   * Obtém tempo de espera para próximo minuto
   * @returns {Promise<number>}
   */
  async getNextMinuteWaitTime() {
    if (this.redis.isConnected()) {
      const result = await this.redis.rateLimiter.check(
        'instance', 
        this.INSTANCE_LIMIT_MS, 
        this.INSTANCE_LIMIT_COUNT
      );
      return result.resetInMs;
    } else {
      return this._getNextMinuteWaitTimeFallback();
    }
  }

  /**
   * Obtém tempo de espera para JID
   * @param {string} jid - JID do destinatário
   * @returns {Promise<number>}
   */
  async getJidWaitTime(jid) {
    if (this.redis.isConnected()) {
      const result = await this.redis.rateLimiter.check(
        `jid:${jid}`, 
        this.JID_LIMIT_MS, 
        1
      );
      return result.resetInMs;
    } else {
      return this._getJidWaitTimeFallback(jid);
    }
  }

  /**
   * Obtém estatísticas atuais
   * @returns {Promise<Object>}
   */
  async getStats() {
    const redisStats = await this.redis.getStats();
    
    return {
      redis: redisStats,
      limits: {
        jidLimitMs: this.JID_LIMIT_MS,
        instanceLimitCount: this.INSTANCE_LIMIT_COUNT,
        instanceLimitMs: this.INSTANCE_LIMIT_MS
      },
      fallback: {
        jidCount: this.fallbackLimits.size,
        instanceCount: this.fallbackInstance.count,
        instanceMinute: this.fallbackInstance.minute
      }
    };
  }

  // ===== MÉTODOS FALLBACK (quando Redis não está disponível) =====

  _canSendToJidFallback(jid) {
    const now = Date.now();
    const jidData = this.fallbackLimits.get(jid);
    
    if (!jidData) {
      this.fallbackLimits.set(jid, { lastSent: now, count: 1 });
      return true;
    }
    
    const timeSinceLastSent = now - jidData.lastSent;
    
    if (timeSinceLastSent >= this.JID_LIMIT_MS) {
      jidData.lastSent = now;
      jidData.count++;
      return true;
    }
    
    return false;
  }

  _canSendToInstanceFallback() {
    const now = Date.now();
    const currentMinute = Math.floor(now / this.INSTANCE_LIMIT_MS);
    
    if (this.fallbackInstance.minute !== currentMinute) {
      this.fallbackInstance.minute = currentMinute;
      this.fallbackInstance.count = 1;
      return true;
    }
    
    if (this.fallbackInstance.count < this.INSTANCE_LIMIT_COUNT) {
      this.fallbackInstance.count++;
      return true;
    }
    
    return false;
  }

  _recordSendFallback(jid) {
    const now = Date.now();
    
    // Registrar JID
    const jidData = this.fallbackLimits.get(jid);
    if (jidData) {
      jidData.lastSent = now;
      jidData.count++;
    } else {
      this.fallbackLimits.set(jid, { lastSent: now, count: 1 });
    }
    
    // Registrar instância
    const currentMinute = Math.floor(now / this.INSTANCE_LIMIT_MS);
    if (this.fallbackInstance.minute !== currentMinute) {
      this.fallbackInstance.minute = currentMinute;
      this.fallbackInstance.count = 1;
    } else {
      this.fallbackInstance.count++;
    }
  }

  _getNextMinuteWaitTimeFallback() {
    const now = Date.now();
    const currentMinute = Math.floor(now / this.INSTANCE_LIMIT_MS);
    const nextMinute = (currentMinute + 1) * this.INSTANCE_LIMIT_MS;
    return nextMinute - now;
  }

  _getJidWaitTimeFallback(jid) {
    const jidData = this.fallbackLimits.get(jid);
    if (!jidData) return 0;
    
    const now = Date.now();
    const timeSinceLastSent = now - jidData.lastSent;
    return Math.max(0, this.JID_LIMIT_MS - timeSinceLastSent);
  }

  /**
   * Limpa dados antigos (fallback)
   */
  cleanup() {
    const now = Date.now();
    const cutoff = now - (this.INSTANCE_LIMIT_MS * 2);
    
    for (const [jid, data] of this.fallbackLimits.entries()) {
      if (data.lastSent < cutoff) {
        this.fallbackLimits.delete(jid);
      }
    }
  }
}

// Singleton
const rateLimiterRedis = new RateLimiterRedis();

// Cleanup periódico a cada 5 minutos (apenas para fallback)
setInterval(() => {
  rateLimiterRedis.cleanup();
}, 5 * 60 * 1000);

module.exports = rateLimiterRedis;
