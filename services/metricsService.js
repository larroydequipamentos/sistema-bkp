/**
 * Serviço de Métricas Prometheus
 * 
 * Este serviço fornece métricas customizadas para observabilidade do sistema WhatsApp multiusuário.
 * Inclui contadores, gauges e histogramas para monitoramento de performance e saúde do sistema.
 * 
 * @author Diego
 * @version 1.0.0
 */

const client = require('prom-client');
// Usar console.log temporariamente para evitar erro
const logger = console;

/**
 * Registro de métricas customizadas
 */
const register = new client.Registry();

/**
 * Configuração do cliente Prometheus
 */
client.collectDefaultMetrics({
  register,
  prefix: 'whatsapp_multiuser_',
  gcDurationBuckets: [0.001, 0.01, 0.1, 1, 2, 5],
  eventLoopMonitoringPrecision: 10
});

/**
 * ===========================================
 * MÉTRICAS CUSTOMIZADAS
 * ===========================================
 */

// Contador de mensagens enviadas
const messagesSentTotal = new client.Counter({
  name: 'whatsapp_multiuser_messages_sent_total',
  help: 'Total de mensagens enviadas via WhatsApp',
  labelNames: ['message_type', 'status', 'user_id'],
  registers: [register]
});

// Contador de mensagens falhadas
const messagesFailedTotal = new client.Counter({
  name: 'whatsapp_multiuser_messages_failed_total',
  help: 'Total de mensagens que falharam no envio',
  labelNames: ['error_type', 'retry_count', 'user_id'],
  registers: [register]
});

// Gauge do tamanho da fila de mensagens
const queueLength = new client.Gauge({
  name: 'whatsapp_multiuser_queue_length',
  help: 'Número atual de mensagens na fila de envio',
  labelNames: ['queue_type'],
  registers: [register]
});

// Contador de tentativas de retry
const retryTotal = new client.Counter({
  name: 'whatsapp_multiuser_retry_total',
  help: 'Total de tentativas de retry para envio de mensagens',
  labelNames: ['message_id', 'attempt_number', 'reason'],
  registers: [register]
});

// Contador de mensagens na DLQ (Dead Letter Queue)
const dlqTotal = new client.Counter({
  name: 'whatsapp_multiuser_dlq_total',
  help: 'Total de mensagens enviadas para Dead Letter Queue',
  labelNames: ['reason', 'user_id'],
  registers: [register]
});

// Gauge de status de conexão do WhatsApp
const waConnectedGauge = new client.Gauge({
  name: 'whatsapp_multiuser_wa_connected_gauge',
  help: 'Status de conexão do WhatsApp (1 = conectado, 0 = desconectado)',
  registers: [register]
});

// Histograma de tempo de envio de mensagens
const timeToSentMs = new client.Histogram({
  name: 'whatsapp_multiuser_time_to_sent_ms',
  help: 'Tempo em milissegundos para envio de mensagens',
  labelNames: ['message_type', 'user_id'],
  buckets: [10, 50, 100, 500, 1000, 2000, 5000, 10000, 30000],
  registers: [register]
});

// Histograma de tempo de leitura de mensagens
const timeToReadMs = new client.Histogram({
  name: 'whatsapp_multiuser_time_to_read_ms',
  help: 'Tempo em milissegundos para leitura de mensagens',
  labelNames: ['message_type', 'user_id'],
  buckets: [10, 50, 100, 500, 1000, 2000, 5000, 10000, 30000],
  registers: [register]
});

// Contador de conexões WebSocket
const websocketConnectionsTotal = new client.Counter({
  name: 'whatsapp_multiuser_websocket_connections_total',
  help: 'Total de conexões WebSocket estabelecidas',
  labelNames: ['event'],
  registers: [register]
});

// Gauge de conexões WebSocket ativas
const websocketActiveConnections = new client.Gauge({
  name: 'whatsapp_multiuser_websocket_active_connections',
  help: 'Número atual de conexões WebSocket ativas',
  registers: [register]
});

// Contador de requisições HTTP
const httpRequestsTotal = new client.Counter({
  name: 'whatsapp_multiuser_http_requests_total',
  help: 'Total de requisições HTTP processadas',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

// Histograma de duração de requisições HTTP
const httpRequestDuration = new client.Histogram({
  name: 'whatsapp_multiuser_http_request_duration_ms',
  help: 'Duração das requisições HTTP em milissegundos',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [1, 5, 15, 50, 100, 200, 300, 400, 500, 1000, 2000, 5000],
  registers: [register]
});

// Gauge de uso de memória
const memoryUsage = new client.Gauge({
  name: 'whatsapp_multiuser_memory_usage_bytes',
  help: 'Uso de memória do processo em bytes',
  labelNames: ['type'],
  registers: [register]
});

// Gauge de uso de CPU
const cpuUsage = new client.Gauge({
  name: 'whatsapp_multiuser_cpu_usage_percent',
  help: 'Uso de CPU do processo em percentual',
  registers: [register]
});

/**
 * ===========================================
 * FUNÇÕES DE ATUALIZAÇÃO DE MÉTRICAS
 * ===========================================
 */

/**
 * Atualiza métricas de sistema (memória e CPU)
 */
function updateSystemMetrics() {
  try {
    const memUsage = process.memoryUsage();
    
    memoryUsage.set({ type: 'rss' }, memUsage.rss);
    memoryUsage.set({ type: 'heapTotal' }, memUsage.heapTotal);
    memoryUsage.set({ type: 'heapUsed' }, memUsage.heapUsed);
    memoryUsage.set({ type: 'external' }, memUsage.external);
    
    // CPU usage seria implementado com uma biblioteca como 'pidusage' se necessário
    // Por agora, mantemos apenas as métricas de memória
    
  } catch (error) {
    logger.error('Erro ao atualizar métricas de sistema:', error);
  }
}

/**
 * Registra envio de mensagem
 * @param {Object} params - Parâmetros da mensagem
 * @param {string} params.messageType - Tipo da mensagem
 * @param {string} params.status - Status do envio
 * @param {number} params.userId - ID do usuário
 * @param {number} params.duration - Duração do envio em ms
 */
function recordMessageSent({ messageType, status, userId, duration }) {
  try {
    messagesSentTotal.inc({ 
      message_type: messageType || 'unknown',
      status: status || 'unknown',
      user_id: userId?.toString() || 'unknown'
    });
    
    if (duration !== undefined) {
      timeToSentMs.observe(
        { 
          message_type: messageType || 'unknown',
          user_id: userId?.toString() || 'unknown'
        },
        duration
      );
    }
  } catch (error) {
    logger.error('Erro ao registrar mensagem enviada:', error);
  }
}

/**
 * Registra falha no envio de mensagem
 * @param {Object} params - Parâmetros da falha
 * @param {string} params.errorType - Tipo do erro
 * @param {number} params.retryCount - Número de tentativas
 * @param {number} params.userId - ID do usuário
 */
function recordMessageFailed({ errorType, retryCount, userId }) {
  try {
    messagesFailedTotal.inc({
      error_type: errorType || 'unknown',
      retry_count: retryCount?.toString() || '0',
      user_id: userId?.toString() || 'unknown'
    });
  } catch (error) {
    logger.error('Erro ao registrar falha de mensagem:', error);
  }
}

/**
 * Atualiza tamanho da fila
 * @param {Object} params - Parâmetros da fila
 * @param {string} params.queueType - Tipo da fila
 * @param {number} params.length - Tamanho atual da fila
 */
function updateQueueLength({ queueType, length }) {
  try {
    queueLength.set({ queue_type: queueType || 'default' }, length || 0);
  } catch (error) {
    logger.error('Erro ao atualizar tamanho da fila:', error);
  }
}

/**
 * Registra tentativa de retry
 * @param {Object} params - Parâmetros do retry
 * @param {string} params.messageId - ID da mensagem
 * @param {number} params.attemptNumber - Número da tentativa
 * @param {string} params.reason - Motivo do retry
 */
function recordRetry({ messageId, attemptNumber, reason }) {
  try {
    retryTotal.inc({
      message_id: messageId?.toString() || 'unknown',
      attempt_number: attemptNumber?.toString() || '0',
      reason: reason || 'unknown'
    });
  } catch (error) {
    logger.error('Erro ao registrar retry:', error);
  }
}

/**
 * Registra mensagem enviada para DLQ
 * @param {Object} params - Parâmetros da DLQ
 * @param {string} params.reason - Motivo de envio para DLQ
 * @param {number} params.userId - ID do usuário
 */
function recordDLQ({ reason, userId }) {
  try {
    dlqTotal.inc({
      reason: reason || 'unknown',
      user_id: userId?.toString() || 'unknown'
    });
  } catch (error) {
    logger.error('Erro ao registrar DLQ:', error);
  }
}

/**
 * Atualiza status de conexão do WhatsApp
 * @param {boolean} connected - Status de conexão
 */
function updateWhatsAppConnection(connected) {
  try {
    waConnectedGauge.set(connected ? 1 : 0);
  } catch (error) {
    logger.error('Erro ao atualizar status do WhatsApp:', error);
  }
}

/**
 * Registra leitura de mensagem
 * @param {Object} params - Parâmetros da leitura
 * @param {string} params.messageType - Tipo da mensagem
 * @param {number} params.userId - ID do usuário
 * @param {number} params.duration - Duração da leitura em ms
 */
function recordMessageRead({ messageType, userId, duration }) {
  try {
    if (duration !== undefined) {
      timeToReadMs.observe(
        { 
          message_type: messageType || 'unknown',
          user_id: userId?.toString() || 'unknown'
        },
        duration
      );
    }
  } catch (error) {
    logger.error('Erro ao registrar leitura de mensagem:', error);
  }
}

/**
 * Registra conexão WebSocket
 * @param {string} event - Tipo de evento (connect, disconnect)
 */
function recordWebSocketConnection(event) {
  try {
    websocketConnectionsTotal.inc({ event });
  } catch (error) {
    logger.error('Erro ao registrar conexão WebSocket:', error);
  }
}

/**
 * Atualiza número de conexões WebSocket ativas
 * @param {number} count - Número de conexões ativas
 */
function updateWebSocketActiveConnections(count) {
  try {
    websocketActiveConnections.set(count || 0);
  } catch (error) {
    logger.error('Erro ao atualizar conexões WebSocket ativas:', error);
  }
}

/**
 * Registra requisição HTTP
 * @param {Object} params - Parâmetros da requisição
 * @param {string} params.method - Método HTTP
 * @param {string} params.route - Rota da requisição
 * @param {number} params.statusCode - Código de status
 * @param {number} params.duration - Duração em ms
 */
function recordHttpRequest({ method, route, statusCode, duration }) {
  try {
    httpRequestsTotal.inc({
      method: method || 'unknown',
      route: route || 'unknown',
      status_code: statusCode?.toString() || 'unknown'
    });
    
    if (duration !== undefined) {
      httpRequestDuration.observe(
        {
          method: method || 'unknown',
          route: route || 'unknown',
          status_code: statusCode?.toString() || 'unknown'
        },
        duration
      );
    }
  } catch (error) {
    logger.error('Erro ao registrar requisição HTTP:', error);
  }
}

/**
 * ===========================================
 * INICIALIZAÇÃO E CONFIGURAÇÃO
 * ===========================================
 */

/**
 * Inicializa o serviço de métricas
 */
function initialize() {
  try {
    // Atualizar métricas de sistema a cada 30 segundos
    setInterval(updateSystemMetrics, 30000);
    
    // Atualizar métricas iniciais
    updateSystemMetrics();
    
    logger.info('✅ Serviço de métricas Prometheus inicializado');
    
    return {
      register,
      recordMessageSent,
      recordMessageFailed,
      updateQueueLength,
      recordRetry,
      recordDLQ,
      updateWhatsAppConnection,
      recordMessageRead,
      recordWebSocketConnection,
      updateWebSocketActiveConnections,
      recordHttpRequest
    };
  } catch (error) {
    logger.error('❌ Erro ao inicializar serviço de métricas:', error);
    throw error;
  }
}

module.exports = {
  initialize,
  register,
  recordMessageSent,
  recordMessageFailed,
  updateQueueLength,
  recordRetry,
  recordDLQ,
  updateWhatsAppConnection,
  recordMessageRead,
  recordWebSocketConnection,
  updateWebSocketActiveConnections,
  recordHttpRequest
};
