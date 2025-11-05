/**
 * Rate Limiter para WhatsApp
 * - Por JID: máximo 1 mensagem por segundo
 * - Por instância: máximo 20 mensagens por minuto
 */

class RateLimiter {
  constructor() {
    // Por JID: { jid: { lastSent: timestamp, count: number } }
    this.jidLimits = new Map();
    
    // Por instância: { minute: timestamp, count: number }
    this.instanceLimits = {
      minute: null,
      count: 0
    };
    
    // Limites
    this.JID_LIMIT_MS = 1000; // 1 segundo entre mensagens por JID
    this.INSTANCE_LIMIT_COUNT = 20; // 20 mensagens por minuto
    this.INSTANCE_LIMIT_MS = 60000; // 1 minuto
  }

  /**
   * Verifica se pode enviar mensagem para um JID
   * @param {string} jid - JID do destinatário
   * @returns {boolean} - true se pode enviar
   */
  canSendToJid(jid) {
    const now = Date.now();
    const jidData = this.jidLimits.get(jid);
    
    if (!jidData) {
      // Primeira mensagem para este JID
      this.jidLimits.set(jid, { lastSent: now, count: 1 });
      return true;
    }
    
    const timeSinceLastSent = now - jidData.lastSent;
    
    if (timeSinceLastSent >= this.JID_LIMIT_MS) {
      // Pode enviar - atualizar timestamp
      jidData.lastSent = now;
      jidData.count++;
      return true;
    }
    
    // Muito cedo - calcular tempo restante
    const waitTime = this.JID_LIMIT_MS - timeSinceLastSent;
    console.log(`⏳ Rate limit JID: aguardar ${waitTime}ms antes de enviar para ${jid}`);
    return false;
  }

  /**
   * Verifica se pode enviar mensagem (limite da instância)
   * @returns {boolean} - true se pode enviar
   */
  canSendToInstance() {
    const now = Date.now();
    const currentMinute = Math.floor(now / this.INSTANCE_LIMIT_MS);
    
    if (this.instanceLimits.minute !== currentMinute) {
      // Nova janela de tempo - reset contador
      this.instanceLimits.minute = currentMinute;
      this.instanceLimits.count = 1;
      return true;
    }
    
    if (this.instanceLimits.count < this.INSTANCE_LIMIT_COUNT) {
      // Dentro do limite - incrementar contador
      this.instanceLimits.count++;
      return true;
    }
    
    // Limite atingido - calcular tempo restante
    const nextMinute = (currentMinute + 1) * this.INSTANCE_LIMIT_MS;
    const waitTime = nextMinute - now;
    console.log(`⏳ Rate limit instância: aguardar ${waitTime}ms (${this.instanceLimits.count}/${this.INSTANCE_LIMIT_COUNT} mensagens este minuto)`);
    return false;
  }

  /**
   * Verifica se pode enviar mensagem (ambos os limites)
   * @param {string} jid - JID do destinatário
   * @returns {Object} - { canSend: boolean, waitTime?: number, reason?: string }
   */
  checkLimits(jid) {
    // Verificar limite da instância primeiro
    if (!this.canSendToInstance()) {
      return {
        canSend: false,
        reason: 'instance_limit',
        waitTime: this.getNextMinuteWaitTime()
      };
    }
    
    // Verificar limite do JID
    if (!this.canSendToJid(jid)) {
      return {
        canSend: false,
        reason: 'jid_limit',
        waitTime: this.getJidWaitTime(jid)
      };
    }
    
    return { canSend: true };
  }

  /**
   * Obtém tempo de espera para próximo minuto
   */
  getNextMinuteWaitTime() {
    const now = Date.now();
    const currentMinute = Math.floor(now / this.INSTANCE_LIMIT_MS);
    const nextMinute = (currentMinute + 1) * this.INSTANCE_LIMIT_MS;
    return nextMinute - now;
  }

  /**
   * Obtém tempo de espera para JID
   */
  getJidWaitTime(jid) {
    const jidData = this.jidLimits.get(jid);
    if (!jidData) return 0;
    
    const now = Date.now();
    const timeSinceLastSent = now - jidData.lastSent;
    return Math.max(0, this.JID_LIMIT_MS - timeSinceLastSent);
  }

  /**
   * Aguarda até poder enviar
   * @param {string} jid - JID do destinatário
   * @returns {Promise<void>}
   */
  async waitUntilCanSend(jid) {
    while (true) {
      const result = this.checkLimits(jid);
      
      if (result.canSend) {
        return;
      }
      
      const waitTime = result.waitTime || 1000;
      console.log(`⏳ Aguardando ${waitTime}ms para rate limit (${result.reason})...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
  }

  /**
   * Limpa dados antigos (chamado periodicamente)
   */
  cleanup() {
    const now = Date.now();
    const cutoff = now - (this.INSTANCE_LIMIT_MS * 2); // Manter dados de 2 minutos
    
    for (const [jid, data] of this.jidLimits.entries()) {
      if (data.lastSent < cutoff) {
        this.jidLimits.delete(jid);
      }
    }
  }

  /**
   * Obtém estatísticas atuais
   */
  getStats() {
    return {
      jidCount: this.jidLimits.size,
      instanceCount: this.instanceLimits.count,
      instanceMinute: this.instanceLimits.minute,
      jidLimits: Object.fromEntries(this.jidLimits)
    };
  }
}

// Singleton
const rateLimiter = new RateLimiter();

// Cleanup periódico a cada 5 minutos
setInterval(() => {
  rateLimiter.cleanup();
}, 5 * 60 * 1000);

module.exports = rateLimiter;

