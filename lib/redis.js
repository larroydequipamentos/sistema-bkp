/**
 * Cliente Redis para WhatsApp Multiuser
 * - Rate limiting por JID e instância
 * - Idempotência para mensagens
 * - Locks para evitar sessões simultâneas
 */

const Redis = require('ioredis');
const logger = require('../utils/logger');

// Função pura para compor chave (sem depender de `this`)
const _composeKey = (prefix, namespace, ...parts) =>
  [prefix, namespace, ...parts].filter(Boolean).join(':');

// Detecta se o cliente Redis está conectado (node-redis v4 ou ioredis)
const _isClientConnected = (client) => {
  if (!client) return false;
  // node-redis v4
  if (typeof client.isOpen === 'boolean') return client.isOpen;
  // ioredis
  return client.status === 'ready' || client.status === 'connect' || client.status === 'connected';
};

class RedisClient {
  constructor() {
    this.client = null;
    this.connected = false;
    this.keyPrefix = process.env.REDIS_KEY_PREFIX || 'wa_multiuser';
  }

  /**
   * Conecta ao Redis
   */
  async connect() {
    try {
      const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
      
      this.client = new Redis(redisUrl, {
        retryDelayOnFailover: 100,
        maxRetriesPerRequest: 3,
        lazyConnect: true,
        connectTimeout: 10000,
        commandTimeout: 5000,
        retryDelayOnClusterDown: 300,
        enableOfflineQueue: false,
        maxLoadingTimeout: 10000,
      });

      // Event listeners
      this.client.on('connect', () => {
        console.log('🔗 Redis conectado');
        this.connected = true;
      });

      this.client.on('error', (err) => {
        logger.error('❌ Erro Redis:', err);
        this.connected = false;
      });

      this.client.on('close', () => {
        console.log('🔌 Redis desconectado');
        this.connected = false;
      });

      await this.client.connect();
      return true;
    } catch (error) {
      logger.error('❌ Falha ao conectar Redis:', error);
      this.connected = false;
      return false;
    }
  }

  /**
   * Desconecta do Redis
   */
  async disconnect() {
    if (this.client) {
      await this.client.disconnect();
      this.connected = false;
    }
  }

  /**
   * Verifica se está conectado
   */
  isConnected() {
    return this.connected && _isClientConnected(this.client);
  }

  /**
   * Gera chave com prefixo
   */
  buildKey(suffix) {
    return `${this.keyPrefix}:${suffix}`;
  }


  /**
   * Rate Limiter
   */
  get rateLimiter() {
    const self = this;
    return {
      /**
       * Incrementa contador e retorna informações do rate limit
       * @param {string} key - Chave única (ex: jid:5511999999999)
       * @param {number} windowMs - Janela de tempo em ms
       * @param {number} limit - Limite máximo
       * @returns {Promise<{count: number, resetInMs: number, canProceed: boolean}>}
       */
      async increment(key, windowMs = 60000, limit = 20) {
        if (!self.isConnected()) {
          return { count: 0, resetInMs: 0, canProceed: true };
        }

        try {
          const redisKey = _composeKey(self.keyPrefix, 'rate_limit', key);
          const now = Date.now();
          const window = Math.floor(now / windowMs);
          const windowKey = `${redisKey}:${window}`;
          
          // Incrementar contador
          const count = await self.client.incr(windowKey);
          
          // Definir TTL apenas na primeira execução
          if (count === 1) {
            await self.client.expire(windowKey, Math.ceil(windowMs / 1000));
          }
          
          const resetInMs = ((window + 1) * windowMs) - now;
          const canProceed = count <= limit;
          
          return {
            count,
            resetInMs,
            canProceed
          };
        } catch (error) {
          console.error('❌ Erro no rate limiter:', error);
          return { count: 0, resetInMs: 0, canProceed: true };
        }
      },

      /**
       * Verifica se pode prosseguir sem incrementar
       * @param {string} key - Chave única
       * @param {number} windowMs - Janela de tempo em ms
       * @param {number} limit - Limite máximo
       * @returns {Promise<{count: number, resetInMs: number, canProceed: boolean}>}
       */
      async check(key, windowMs = 60000, limit = 20) {
        if (!self.isConnected()) {
          return { count: 0, resetInMs: 0, canProceed: true };
        }

        try {
          const redisKey = _composeKey(self.keyPrefix, 'rate_limit', key);
          const now = Date.now();
          const window = Math.floor(now / windowMs);
          const windowKey = `${redisKey}:${window}`;
          
          const count = await self.client.get(windowKey) || 0;
          const resetInMs = ((window + 1) * windowMs) - now;
          const canProceed = count < limit;
          
          return {
            count: parseInt(count),
            resetInMs,
            canProceed
          };
        } catch (error) {
          console.error('❌ Erro ao verificar rate limit:', error);
          return { count: 0, resetInMs: 0, canProceed: true };
        }
      }
    };
  }

  /**
   * Idempotência
   */
  get idempotency() {
    const self = this;
    return {
      /**
       * Verifica se chave já existe
       * @param {string} key - Chave única (ex: msg:uuid)
       * @returns {Promise<boolean>}
       */
      async has(key) {
        if (!self.isConnected()) {
          return false;
        }

        try {
          const redisKey = _composeKey(self.keyPrefix, 'idempotency', key);
          const exists = await self.client.exists(redisKey);
          return exists === 1;
        } catch (error) {
          console.error('❌ Erro ao verificar idempotência:', error);
          return false;
        }
      },

      /**
       * Define chave com TTL
       * @param {string} key - Chave única
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<boolean>}
       */
      async set(key, ttlSeconds = 3600) {
        if (!self.isConnected()) {
          return false;
        }

        try {
          const redisKey = _composeKey(self.keyPrefix, 'idempotency', key);
          await self.client.setex(redisKey, ttlSeconds, '1');
          return true;
        } catch (error) {
          console.error('❌ Erro ao definir idempotência:', error);
          return false;
        }
      },

      /**
       * Remove chave
       * @param {string} key - Chave única
       * @returns {Promise<boolean>}
       */
      async delete(key) {
        if (!self.isConnected()) {
          return false;
        }

        try {
          const redisKey = _composeKey(self.keyPrefix, 'idempotency', key);
          await self.client.del(redisKey);
          return true;
        } catch (error) {
          console.error('❌ Erro ao remover idempotência:', error);
          return false;
        }
      }
    };
  }

  /**
   * Locks distribuídos
   */
  get locks() {
    return {
      /**
       * Adquire lock com TTL
       * @param {string} key - Chave do lock
       * @param {number} ttlSeconds - TTL em segundos
       * @returns {Promise<boolean>}
       */
      async acquire(key, ttlSeconds = 30) {
        if (!_isClientConnected(this.client)) {
          return true; // Fallback para quando Redis não está disponível
        }

        try {
          const redisKey = _composeKey(this.keyPrefix, 'lock', key);
          const result = await this.client.set(redisKey, '1', 'EX', ttlSeconds, 'NX');
          return result === 'OK';
        } catch (error) {
          console.error('❌ Erro ao adquirir lock:', error);
          return false;
        }
      },

      /**
       * Libera lock
       * @param {string} key - Chave do lock
       * @returns {Promise<boolean>}
       */
      async release(key) {
        if (!_isClientConnected(this.client)) {
          return true;
        }

        try {
          const redisKey = _composeKey(this.keyPrefix, 'lock', key);
          await this.client.del(redisKey);
          return true;
        } catch (error) {
          console.error('❌ Erro ao liberar lock:', error);
          return false;
        }
      },

      /**
       * Verifica se lock existe
       * @param {string} key - Chave do lock
       * @returns {Promise<boolean>}
       */
      async exists(key) {
        if (!_isClientConnected(this.client)) {
          return false;
        }

        try {
          const redisKey = _composeKey(this.keyPrefix, 'lock', key);
          const exists = await this.client.exists(redisKey);
          return exists === 1;
        } catch (error) {
          console.error('❌ Erro ao verificar lock:', error);
          return false;
        }
      }
    };
  }

  /**
   * Estatísticas do Redis
   */
  async getStats() {
    if (!_isClientConnected(this.client)) {
      return {
        connected: false,
        error: 'Redis não conectado'
      };
    }

    try {
      const info = await this.client.info('memory');
      const keyspace = await this.client.info('keyspace');
      
      // Contar chaves por padrão
      const rateLimitKeys = await this.client.keys(_composeKey(this.keyPrefix, 'rate_limit', '*'));
      const idempotencyKeys = await this.client.keys(_composeKey(this.keyPrefix, 'idempotency', '*'));
      const lockKeys = await this.client.keys(_composeKey(this.keyPrefix, 'lock', '*'));

      return {
        connected: true,
        memory: info,
        keyspace: keyspace,
        keyCounts: {
          rateLimit: rateLimitKeys.length,
          idempotency: idempotencyKeys.length,
          locks: lockKeys.length
        }
      };
    } catch (error) {
      console.error('❌ Erro ao obter estatísticas Redis:', error);
      return {
        connected: false,
        error: error.message
      };
    }
  }
}

// Singleton
const redisClient = new RedisClient();

module.exports = redisClient;
