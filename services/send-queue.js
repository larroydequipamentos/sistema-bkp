// Fila de envio com concorrência 1 por instância e Redis
const rateLimiterRedis = require('./rate-limiter-redis');
const idempotencyService = require('./idempotency');
const locksService = require('./locks');
const logger = require('../utils/logger');
const { updateQueueLength, recordRetry, recordDLQ } = require('./metricsService');

class SendQueue {
  constructor({ label = 'default', instanceId = 'default' } = {}) {
    this.label = label;
    this.instanceId = instanceId;
    this.q = [];           // [{ fn, resolve, reject, clientMsgId, jid }]
    this.running = false;
  }
  
  enqueue(fn, clientMsgId = null, jid = null) {
    return new Promise((resolve, reject) => {
      this.q.push({ fn, resolve, reject, clientMsgId, jid });
      
      // Atualizar métrica de tamanho da fila
      updateQueueLength({ 
        queueType: this.label, 
        length: this.q.length 
      });
      
      this._run();
    });
  }
  
  async _run() {
    if (this.running) return;
    this.running = true;
    
    let lastMediaTime = 0;
    
    while (this.q.length) {
      const { fn, resolve, reject, clientMsgId, jid } = this.q.shift();
      
      // Atualizar métrica de tamanho da fila
      updateQueueLength({ 
        queueType: this.label, 
        length: this.q.length 
      });
      
      try {
        // Verificar idempotência se clientMsgId fornecido
        if (clientMsgId && jid) {
          const { alreadyProcessed } = await idempotencyService.checkAndMark(
            clientMsgId, 
            jid, 
            this.instanceId
          );
          
          if (alreadyProcessed) {
            logger.info(`🔄 Mensagem já processada: ${clientMsgId}`);
            resolve({ idempotent: true, message: 'Mensagem já processada' });
            continue;
          }
        }
        
        // Aplicar rate limiting se JID fornecido
        if (jid) {
          await rateLimiterRedis.waitUntilCanSend(jid);
        }
        
        // Adquirir lock da instância
        const lockAcquired = await locksService.whatsapp.acquireInstance(
          this.instanceId, 
          30
        );
        
        if (!lockAcquired) {
          logger.warn(`🔒 Não foi possível adquirir lock da instância: ${this.instanceId}`);
          // Recolocar na fila
          this.q.unshift({ fn, resolve, reject, clientMsgId, jid });
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }
        
        try {
          const res = await fn();
          
          // Registrar envio para rate limiting
          if (jid) {
            await rateLimiterRedis.recordSend(jid);
          }
          
          resolve(res);
          
        } finally {
          // Liberar lock da instância
          await locksService.whatsapp.releaseInstance(this.instanceId);
        }
        
        // Delay entre mídias sequenciais (250ms)
        const now = Date.now();
        if (lastMediaTime > 0) {
          const timeSinceLastMedia = now - lastMediaTime;
          if (timeSinceLastMedia < 250) {
            const delay = 250 - timeSinceLastMedia;
            logger.info(`⏳ Delay entre mídias: ${delay}ms`);
            await new Promise(resolve => setTimeout(resolve, delay));
          }
        }
        lastMediaTime = Date.now();
        
      } catch (e) {
        logger.error(`❌ Erro na fila de envio:`, e);
        reject(e);
      }
    }
    this.running = false;
  }
  
  getQueueLength() {
    return this.q.length;
  }
  
  clear() {
    this.q.forEach(({ reject }) => reject(new Error('Queue cleared')));
    this.q = [];
  }

  /**
   * Obtém estatísticas da fila
   */
  async getStats() {
    const rateLimiterStats = await rateLimiterRedis.getStats();
    const idempotencyStats = await idempotencyService.getStats();
    const locksStats = await locksService.getStats();
    
    return {
      queue: {
        label: this.label,
        instanceId: this.instanceId,
        length: this.q.length,
        running: this.running
      },
      rateLimiter: rateLimiterStats,
      idempotency: idempotencyStats,
      locks: locksStats
    };
  }
}

module.exports = { SendQueue };
