// Sistema de retry inteligente com classificação de erros
const { recordRetry, recordDLQ } = require('./metricsService');

function isSessionClosedError(e) {
  return /Session closed|Execution context was destroyed|Target closed|Protocol error|Target crashed/i
    .test(String(e?.message || e));
}

function isTimeoutError(e) {
  return /timeout|navigation timeout|waiting for/i.test(String(e?.message || e));
}

function is429(e) {
  return (e?.status === 429) || /too many requests|rate limit/i.test(String(e?.message || e));
}

function isFatalError(e) {
  return /Número não registrado|invalid jid|unsupported media|bad request 400/i
    .test(String(e?.message || e));
}

function isTransient(e) {
  return isSessionClosedError(e) || isTimeoutError(e) || is429(e);
}

function sleep(ms) { 
  return new Promise(r => setTimeout(r, ms)); 
}

function backoffMs(attempt, { base = 500, cap = 15000, jitterFactor = 0.1 } = {}) {
  // Exponential backoff com jitter
  const exponentialDelay = Math.min(cap, base * Math.pow(2, attempt));
  
  // Jitter aleatório entre -jitterFactor e +jitterFactor
  const jitterRange = exponentialDelay * jitterFactor;
  const jitter = (Math.random() * 2 - 1) * jitterRange;
  
  const finalDelay = Math.max(0, exponentialDelay + jitter);
  
  return Math.floor(finalDelay);
}

/**
 * Backoff com jitter mais sofisticado (Full Jitter)
 * Reduz contenção em sistemas distribuídos
 */
function backoffMsFullJitter(attempt, { base = 500, cap = 15000 } = {}) {
  const exponentialDelay = Math.min(cap, base * Math.pow(2, attempt));
  const jitteredDelay = Math.random() * exponentialDelay;
  return Math.floor(jitteredDelay);
}

/**
 * Backoff com jitter igual (Equal Jitter)
 * Compromisso entre Full Jitter e sem jitter
 */
function backoffMsEqualJitter(attempt, { base = 500, cap = 15000 } = {}) {
  const exponentialDelay = Math.min(cap, base * Math.pow(2, attempt));
  const halfDelay = exponentialDelay / 2;
  const jitteredDelay = halfDelay + (Math.random() * halfDelay);
  return Math.floor(jitteredDelay);
}

module.exports = { 
  isSessionClosedError, 
  isTimeoutError, 
  is429, 
  isFatalError, 
  isTransient, 
  backoffMs, 
  backoffMsFullJitter,
  backoffMsEqualJitter,
  sleep 
};
