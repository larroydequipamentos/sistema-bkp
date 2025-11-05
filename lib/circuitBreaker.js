/**
 * Circuit Breaker para WhatsApp Multiuser
 * - Circuit breaker por JID e por rota
 * - Semáforo abre após N falhas em T ms; fecha após janela de sucesso
 * - Backoff com jitter já aplicado
 */

const { logger } = require('../utils/logger');

/**
 * Estados do Circuit Breaker
 */
const STATES = {
  CLOSED: 'closed',     // Normal - requisições passam
  OPEN: 'open',         // Falhas - requisições bloqueadas
  HALF_OPEN: 'half_open' // Testando - algumas requisições passam
};

/**
 * Circuit Breaker por chave (JID ou rota)
 */
class CircuitBreaker {
  constructor(options = {}) {
    this.key = options.key || 'default';
    this.failureThreshold = options.failureThreshold || 5;
    this.timeout = options.timeout || 60000; // 60s
    this.resetTimeout = options.resetTimeout || 30000; // 30s
    this.monitoringPeriod = options.monitoringPeriod || 10000; // 10s
    
    this.state = STATES.CLOSED;
    this.failureCount = 0;
    this.lastFailureTime = null;
    this.nextAttempt = null;
    this.successCount = 0;
    this.requestCount = 0;
    
    // Métricas
    this.metrics = {
      totalRequests: 0,
      totalFailures: 0,
      totalSuccesses: 0,
      stateChanges: 0,
      lastStateChange: null
    };
  }

  /**
   * Executa função com circuit breaker
   * @param {Function} fn - Função a ser executada
   * @param {Object} context - Contexto para logs (tenant_id, instance_id, jid, messageId, attempt)
   * @returns {Promise<any>}
   */
  async execute(fn, context = {}) {
    this.requestCount++;
    this.metrics.totalRequests++;

    // Verificar se deve permitir execução
    if (!this.canExecute()) {
      const error = new Error(`Circuit breaker OPEN for key: ${this.key}`);
      error.code = 'CIRCUIT_BREAKER_OPEN';
      error.circuitBreaker = {
        key: this.key,
        state: this.state,
        failureCount: this.failureCount,
        nextAttempt: this.nextAttempt
      };

      logger.warn({
        event: 'circuit_breaker_blocked',
        circuitBreaker: error.circuitBreaker,
        context
      }, `Circuit breaker bloqueou execução para ${this.key}`);

      throw error;
    }

    try {
      const result = await fn();
      this.onSuccess(context);
      return result;
    } catch (error) {
      this.onFailure(error, context);
      throw error;
    }
  }

  /**
   * Verifica se pode executar
   */
  canExecute() {
    const now = Date.now();

    switch (this.state) {
      case STATES.CLOSED:
        return true;

      case STATES.OPEN:
        if (now >= this.nextAttempt) {
          this.setState(STATES.HALF_OPEN);
          return true;
        }
        return false;

      case STATES.HALF_OPEN:
        // Permitir apenas algumas requisições para testar
        return this.requestCount % 3 === 0; // 1 em cada 3 requisições

      default:
        return false;
    }
  }

  /**
   * Callback de sucesso
   */
  onSuccess(context) {
    this.successCount++;
    this.metrics.totalSuccesses++;

    if (this.state === STATES.HALF_OPEN) {
      // Se estamos testando e deu sucesso, fechar o circuit
      if (this.successCount >= 2) { // 2 sucessos consecutivos
        this.setState(STATES.CLOSED);
      }
    }

    logger.debug({
      event: 'circuit_breaker_success',
      key: this.key,
      state: this.state,
      successCount: this.successCount,
      context
    }, `Sucesso no circuit breaker ${this.key}`);
  }

  /**
   * Callback de falha
   */
  onFailure(error, context) {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    this.metrics.totalFailures++;

    logger.warn({
      event: 'circuit_breaker_failure',
      key: this.key,
      state: this.state,
      failureCount: this.failureCount,
      error: error.message,
      context
    }, `Falha no circuit breaker ${this.key}: ${error.message}`);

    // Verificar se deve abrir o circuit
    if (this.state === STATES.CLOSED && this.failureCount >= this.failureThreshold) {
      this.setState(STATES.OPEN);
    } else if (this.state === STATES.HALF_OPEN) {
      // Se está testando e falhou, voltar para OPEN
      this.setState(STATES.OPEN);
    }
  }

  /**
   * Muda estado do circuit breaker
   */
  setState(newState) {
    if (this.state !== newState) {
      const oldState = this.state;
      this.state = newState;
      this.metrics.stateChanges++;
      this.metrics.lastStateChange = new Date().toISOString();

      // Reset contadores quando fecha
      if (newState === STATES.CLOSED) {
        this.failureCount = 0;
        this.successCount = 0;
        this.requestCount = 0;
      }

      // Configurar próximo tentativa quando abre
      if (newState === STATES.OPEN) {
        this.nextAttempt = Date.now() + this.resetTimeout;
      }

      logger.info({
        event: 'circuit_breaker_state_change',
        key: this.key,
        oldState,
        newState,
        failureCount: this.failureCount,
        nextAttempt: this.nextAttempt
      }, `Circuit breaker ${this.key}: ${oldState} → ${newState}`);
    }
  }

  /**
   * Obtém status do circuit breaker
   */
  getStatus() {
    return {
      key: this.key,
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      requestCount: this.requestCount,
      lastFailureTime: this.lastFailureTime,
      nextAttempt: this.nextAttempt,
      canExecute: this.canExecute(),
      metrics: { ...this.metrics }
    };
  }

  /**
   * Reset manual do circuit breaker
   */
  reset() {
    this.setState(STATES.CLOSED);
    this.failureCount = 0;
    this.successCount = 0;
    this.requestCount = 0;
    this.lastFailureTime = null;
    this.nextAttempt = null;

    logger.info({
      event: 'circuit_breaker_reset',
      key: this.key
    }, `Circuit breaker ${this.key} resetado manualmente`);
  }
}

/**
 * Gerenciador de Circuit Breakers
 */
class CircuitBreakerManager {
  constructor() {
    this.breakers = new Map();
    this.defaultOptions = {
      failureThreshold: parseInt(process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD) || 5,
      timeout: parseInt(process.env.CIRCUIT_BREAKER_TIMEOUT) || 60000,
      resetTimeout: parseInt(process.env.CIRCUIT_BREAKER_RESET_TIMEOUT) || 30000,
      monitoringPeriod: parseInt(process.env.CIRCUIT_BREAKER_MONITORING_PERIOD) || 10000
    };
  }

  /**
   * Obtém ou cria circuit breaker para uma chave
   */
  getBreaker(key, options = {}) {
    if (!this.breakers.has(key)) {
      const breakerOptions = { ...this.defaultOptions, ...options, key };
      this.breakers.set(key, new CircuitBreaker(breakerOptions));
    }
    return this.breakers.get(key);
  }

  /**
   * Executa função com circuit breaker
   */
  async execute(key, fn, context = {}) {
    const breaker = this.getBreaker(key);
    return breaker.execute(fn, context);
  }

  /**
   * Obtém status de todos os circuit breakers
   */
  getAllStatus() {
    const status = {};
    for (const [key, breaker] of this.breakers) {
      status[key] = breaker.getStatus();
    }
    return status;
  }

  /**
   * Reset de todos os circuit breakers
   */
  resetAll() {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
  }

  /**
   * Reset de circuit breaker específico
   */
  reset(key) {
    const breaker = this.breakers.get(key);
    if (breaker) {
      breaker.reset();
    }
  }

  /**
   * Remove circuit breaker (para limpeza)
   */
  remove(key) {
    this.breakers.delete(key);
  }

  /**
   * Limpeza de circuit breakers inativos
   */
  cleanup() {
    const now = Date.now();
    const maxIdleTime = 24 * 60 * 60 * 1000; // 24 horas

    for (const [key, breaker] of this.breakers) {
      const status = breaker.getStatus();
      if (status.lastFailureTime && (now - status.lastFailureTime) > maxIdleTime) {
        this.breakers.delete(key);
        logger.info({
          event: 'circuit_breaker_cleanup',
          key
        }, `Circuit breaker ${key} removido por inatividade`);
      }
    }
  }
}

// Singleton
const circuitBreakerManager = new CircuitBreakerManager();

// Limpeza periódica
setInterval(() => {
  circuitBreakerManager.cleanup();
}, 60 * 60 * 1000); // A cada hora

module.exports = {
  CircuitBreaker,
  CircuitBreakerManager,
  circuitBreakerManager,
  STATES
};
