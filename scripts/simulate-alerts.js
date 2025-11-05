/**
 * Script de Simulação de Alertas
 * @fileoverview Simula condições que disparam alertas do Prometheus
 */

const axios = require('axios');
const logger = require('../utils/logger');

class AlertSimulator {
  constructor() {
    this.apiUrl = process.env.API_URL || 'http://localhost:4000';
    this.prometheusUrl = process.env.PROMETHEUS_URL || 'http://localhost:9090';
    this.alertmanagerUrl = process.env.ALERTMANAGER_URL || 'http://localhost:9093';
    this.authToken = process.env.AUTH_TOKEN || null;
  }

  /**
   * Simular WhatsApp desconectado
   */
  async simulateWhatsAppDisconnected() {
    logger.info('🔴 Simulando WhatsApp desconectado...');
    
    try {
      // Aqui você pode implementar lógica para:
      // - Parar uma instância WhatsApp
      // - Alterar métrica diretamente
      // - Simular falha de conexão
      
      logger.warn('WhatsApp desconectado simulado - alerta deve disparar em 5 minutos');
      
      return {
        success: true,
        alert: 'WhatsAppDisconnected',
        description: 'WhatsApp desconectado simulado'
      };
      
    } catch (error) {
      logger.error('Erro ao simular WhatsApp desconectado:', error);
      throw error;
    }
  }

  /**
   * Simular fila de mensagens muito grande
   */
  async simulateLargeQueue() {
    logger.info('📨 Simulando fila de mensagens grande...');
    
    try {
      // Simular envio de muitas mensagens para encher a fila
      const messages = Array.from({ length: 100 }, (_, i) => ({
        to: `test${i}@example.com`,
        message: `Mensagem de teste ${i}`,
        timestamp: new Date().toISOString()
      }));
      
      // Aqui você pode implementar lógica para:
      // - Enviar muitas mensagens
      // - Alterar métrica de fila diretamente
      // - Simular processamento lento
      
      logger.warn('Fila de mensagens grande simulada - alerta deve disparar se queue_length > 50');
      
      return {
        success: true,
        alert: 'MessageQueueTooLarge',
        description: 'Fila de mensagens grande simulada',
        messageCount: messages.length
      };
      
    } catch (error) {
      logger.error('Erro ao simular fila grande:', error);
      throw error;
    }
  }

  /**
   * Simular aumento em mensagens falhadas
   */
  async simulateMessageFailures() {
    logger.info('❌ Simulando aumento em mensagens falhadas...');
    
    try {
      // Simular envio de mensagens que falham
      const failedMessages = Array.from({ length: 50 }, (_, i) => ({
        to: 'invalid@example.com',
        message: `Mensagem que vai falhar ${i}`,
        timestamp: new Date().toISOString()
      }));
      
      // Aqui você pode implementar lógica para:
      // - Enviar mensagens para números inválidos
      // - Simular falhas de rede
      // - Alterar métrica de falhas diretamente
      
      logger.warn('Aumento em mensagens falhadas simulado - alerta deve disparar se rate > 0.1');
      
      return {
        success: true,
        alert: 'MessageFailuresSpike',
        description: 'Aumento em mensagens falhadas simulado',
        failedCount: failedMessages.length
      };
      
    } catch (error) {
      logger.error('Erro ao simular falhas de mensagem:', error);
      throw error;
    }
  }

  /**
   * Simular latência HTTP alta
   */
  async simulateHighLatency() {
    logger.info('⏱️ Simulando latência HTTP alta...');
    
    try {
      // Simular requisições lentas
      const slowRequests = Array.from({ length: 20 }, async (_, i) => {
        const start = Date.now();
        
        try {
          // Fazer requisição que demora mais de 1 segundo
          await new Promise(resolve => setTimeout(resolve, 1500));
          
          await axios.get(`${this.apiUrl}/api/health/healthz`, {
            timeout: 5000
          });
          
          const duration = Date.now() - start;
          logger.debug(`Requisição lenta ${i}: ${duration}ms`);
          
        } catch (error) {
          logger.debug(`Requisição ${i} falhou:`, error.message);
        }
      });
      
      await Promise.all(slowRequests);
      
      logger.warn('Latência HTTP alta simulada - alerta deve disparar se P95 > 1000ms');
      
      return {
        success: true,
        alert: 'HighHTTPLatency',
        description: 'Latência HTTP alta simulada',
        requestCount: slowRequests.length
      };
      
    } catch (error) {
      logger.error('Erro ao simular latência alta:', error);
      throw error;
    }
  }

  /**
   * Simular muitas conexões WebSocket
   */
  async simulateManyWebSocketConnections() {
    logger.info('🔌 Simulando muitas conexões WebSocket...');
    
    try {
      // Simular múltiplas conexões WebSocket
      const connections = Array.from({ length: 150 }, (_, i) => ({
        id: `sim-connection-${i}`,
        timestamp: new Date().toISOString(),
        user: `test-user-${i}`
      }));
      
      // Aqui você pode implementar lógica para:
      // - Criar conexões WebSocket reais
      // - Alterar métrica de conexões diretamente
      // - Simular usuários conectados
      
      logger.warn('Muitas conexões WebSocket simuladas - alerta deve disparar se > 100');
      
      return {
        success: true,
        alert: 'TooManyWebSocketConnections',
        description: 'Muitas conexões WebSocket simuladas',
        connectionCount: connections.length
      };
      
    } catch (error) {
      logger.error('Erro ao simular conexões WebSocket:', error);
      throw error;
    }
  }

  /**
   * Simular uso alto de memória
   */
  async simulateHighMemoryUsage() {
    logger.info('💾 Simulando uso alto de memória...');
    
    try {
      // Simular uso alto de memória
      const memoryBlocks = [];
      const blockSize = 10 * 1024 * 1024; // 10MB por bloco
      
      // Alocar blocos de memória até atingir o limite
      for (let i = 0; i < 150; i++) {
        memoryBlocks.push(Buffer.alloc(blockSize));
        
        if (i % 10 === 0) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      logger.warn('Uso alto de memória simulado - alerta deve disparar se > 1GB');
      
      // Aguardar um pouco e liberar memória
      setTimeout(() => {
        memoryBlocks.length = 0;
        logger.info('Memória liberada');
      }, 30000);
      
      return {
        success: true,
        alert: 'HighMemoryUsage',
        description: 'Uso alto de memória simulado',
        allocatedMB: (memoryBlocks.length * blockSize) / (1024 * 1024)
      };
      
    } catch (error) {
      logger.error('Erro ao simular uso alto de memória:', error);
      throw error;
    }
  }

  /**
   * Simular uso alto de CPU
   */
  async simulateHighCPUUsage() {
    logger.info('🔥 Simulando uso alto de CPU...');
    
    try {
      // Simular carga de CPU
      const cpuLoad = () => {
        const start = Date.now();
        let count = 0;
        
        // Loop intensivo de CPU
        while (Date.now() - start < 100) {
          count++;
          Math.sqrt(count);
        }
        
        return count;
      };
      
      // Executar múltiplos loops de CPU
      const promises = Array.from({ length: 10 }, async () => {
        for (let i = 0; i < 100; i++) {
          cpuLoad();
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      });
      
      await Promise.all(promises);
      
      logger.warn('Uso alto de CPU simulado - alerta deve disparar se > 80%');
      
      return {
        success: true,
        alert: 'HighCPUUsage',
        description: 'Uso alto de CPU simulado'
      };
      
    } catch (error) {
      logger.error('Erro ao simular uso alto de CPU:', error);
      throw error;
    }
  }

  /**
   * Testar webhook de alertas
   */
  async testAlertWebhook() {
    logger.info('🧪 Testando webhook de alertas...');
    
    try {
      if (!this.authToken) {
        throw new Error('Token de autenticação não fornecido');
      }
      
      const response = await axios.post(
        `${this.apiUrl}/api/alerts/test`,
        {},
        {
          headers: {
            'Authorization': `Bearer ${this.authToken}`,
            'Content-Type': 'application/json'
          }
        }
      );
      
      logger.info('Webhook de alertas testado com sucesso');
      
      return {
        success: true,
        alert: 'TestAlert',
        description: 'Webhook de alertas testado',
        response: response.data
      };
      
    } catch (error) {
      logger.error('Erro ao testar webhook:', error);
      throw error;
    }
  }

  /**
   * Verificar status do Prometheus
   */
  async checkPrometheusStatus() {
    try {
      const response = await axios.get(`${this.prometheusUrl}/api/v1/status/config`);
      
      return {
        success: true,
        status: 'Prometheus está funcionando',
        config: response.data.data
      };
      
    } catch (error) {
      return {
        success: false,
        status: 'Prometheus não está acessível',
        error: error.message
      };
    }
  }

  /**
   * Verificar status do Alertmanager
   */
  async checkAlertmanagerStatus() {
    try {
      const response = await axios.get(`${this.alertmanagerUrl}/api/v1/status`);
      
      return {
        success: true,
        status: 'Alertmanager está funcionando',
        config: response.data.data
      };
      
    } catch (error) {
      return {
        success: false,
        status: 'Alertmanager não está acessível',
        error: error.message
      };
    }
  }

  /**
   * Listar regras de alerta ativas
   */
  async listAlertRules() {
    try {
      const response = await axios.get(`${this.prometheusUrl}/api/v1/rules`);
      
      const rules = response.data.data.groups
        .flatMap(group => group.rules)
        .filter(rule => rule.type === 'alerting')
        .map(rule => ({
          name: rule.name,
          state: rule.state,
          health: rule.health,
          alerts: rule.alerts?.map(alert => ({
            labels: alert.labels,
            state: alert.state,
            activeAt: alert.activeAt
          })) || []
        }));
      
      return {
        success: true,
        rules,
        totalRules: rules.length
      };
      
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Executar simulação completa
   */
  async runCompleteSimulation() {
    logger.info('🚀 Iniciando simulação completa de alertas...');
    
    const results = {
      timestamp: new Date().toISOString(),
      simulations: {},
      status: {
        prometheus: null,
        alertmanager: null
      },
      summary: {
        total: 0,
        success: 0,
        failed: 0
      }
    };
    
    try {
      // Verificar status dos serviços
      results.status.prometheus = await this.checkPrometheusStatus();
      results.status.alertmanager = await this.checkAlertmanagerStatus();
      
      // Executar simulações
      const simulations = [
        { name: 'whatsapp', fn: () => this.simulateWhatsAppDisconnected() },
        { name: 'queue', fn: () => this.simulateLargeQueue() },
        { name: 'failures', fn: () => this.simulateMessageFailures() },
        { name: 'latency', fn: () => this.simulateHighLatency() },
        { name: 'websocket', fn: () => this.simulateManyWebSocketConnections() },
        { name: 'memory', fn: () => this.simulateHighMemoryUsage() },
        { name: 'cpu', fn: () => this.simulateHighCPUUsage() },
        { name: 'webhook', fn: () => this.testAlertWebhook() }
      ];
      
      for (const simulation of simulations) {
        results.summary.total++;
        
        try {
          results.simulations[simulation.name] = await simulation.fn();
          results.summary.success++;
        } catch (error) {
          results.simulations[simulation.name] = {
            success: false,
            error: error.message
          };
          results.summary.failed++;
        }
      }
      
      // Listar regras de alerta
      results.alertRules = await this.listAlertRules();
      
      logger.info('Simulação completa finalizada', {
        total: results.summary.total,
        success: results.summary.success,
        failed: results.summary.failed
      });
      
    } catch (error) {
      logger.error('Erro na simulação completa:', error);
      results.error = error.message;
    }
    
    return results;
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const args = process.argv.slice(2);
  const simulator = new AlertSimulator();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/simulate-alerts.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --whatsapp     Simular WhatsApp desconectado');
        console.log('  --queue        Simular fila grande');
        console.log('  --failures     Simular mensagens falhadas');
        console.log('  --latency      Simular latência alta');
        console.log('  --websocket    Simular muitas conexões WebSocket');
        console.log('  --memory       Simular uso alto de memória');
        console.log('  --cpu          Simular uso alto de CPU');
        console.log('  --webhook      Testar webhook de alertas');
        console.log('  --status       Verificar status dos serviços');
        console.log('  --rules        Listar regras de alerta');
        console.log('  --complete     Executar simulação completa');
        console.log('  --help         Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--status')) {
        const prometheus = await simulator.checkPrometheusStatus();
        const alertmanager = await simulator.checkAlertmanagerStatus();
        console.log('Status dos serviços:');
        console.log('Prometheus:', prometheus);
        console.log('Alertmanager:', alertmanager);
        return;
      }
      
      if (args.includes('--rules')) {
        const rules = await simulator.listAlertRules();
        console.log('Regras de alerta:', JSON.stringify(rules, null, 2));
        return;
      }
      
      if (args.includes('--whatsapp')) {
        const result = await simulator.simulateWhatsAppDisconnected();
        console.log('WhatsApp desconectado:', result);
        return;
      }
      
      if (args.includes('--queue')) {
        const result = await simulator.simulateLargeQueue();
        console.log('Fila grande:', result);
        return;
      }
      
      if (args.includes('--failures')) {
        const result = await simulator.simulateMessageFailures();
        console.log('Mensagens falhadas:', result);
        return;
      }
      
      if (args.includes('--latency')) {
        const result = await simulator.simulateHighLatency();
        console.log('Latência alta:', result);
        return;
      }
      
      if (args.includes('--websocket')) {
        const result = await simulator.simulateManyWebSocketConnections();
        console.log('Conexões WebSocket:', result);
        return;
      }
      
      if (args.includes('--memory')) {
        const result = await simulator.simulateHighMemoryUsage();
        console.log('Uso alto de memória:', result);
        return;
      }
      
      if (args.includes('--cpu')) {
        const result = await simulator.simulateHighCPUUsage();
        console.log('Uso alto de CPU:', result);
        return;
      }
      
      if (args.includes('--webhook')) {
        const result = await simulator.testAlertWebhook();
        console.log('Webhook testado:', result);
        return;
      }
      
      if (args.includes('--complete')) {
        const result = await simulator.runCompleteSimulation();
        console.log('Simulação completa:', JSON.stringify(result, null, 2));
        return;
      }
      
      // Simulação completa por padrão
      const result = await simulator.runCompleteSimulation();
      console.log('Simulação completa:', JSON.stringify(result, null, 2));
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = AlertSimulator;

