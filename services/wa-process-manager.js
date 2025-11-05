const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { dbUtils } = require('../database/database');
// Usar console.log temporariamente para evitar erro
const logger = console;

/**
 * Gerenciador de processos WhatsApp - Isola cada instância em processo próprio
 * Reduz "Session closed" e melhora estabilidade
 */
class WAProcessManager {
  constructor() {
    this.processes = new Map(); // instanceId -> process info
    this.maxInstances = parseInt(process.env.MAX_WHATSAPP_INSTANCES) || 3;
    this.processTimeout = parseInt(process.env.WA_PROCESS_TIMEOUT) || 300000; // 5 min
    this.healthCheckInterval = parseInt(process.env.WA_HEALTH_CHECK_INTERVAL) || 30000; // 30s
    this.isShuttingDown = false;
    
    // Iniciar monitoramento de saúde
    this.startHealthMonitoring();
    
    // Cleanup ao sair
    process.on('SIGINT', () => this.shutdown());
    process.on('SIGTERM', () => this.shutdown());
  }

  /**
   * Iniciar instância WhatsApp em processo isolado
   */
  async startInstance(instanceId, config = {}) {
    if (this.processes.has(instanceId)) {
      throw new Error(`Instância ${instanceId} já está rodando`);
    }

    if (this.processes.size >= this.maxInstances) {
      throw new Error(`Máximo de ${this.maxInstances} instâncias atingido`);
    }

    try {
      // Criar diretório de sessão isolado
      const sessionDir = path.join(process.cwd(), 'sessions', instanceId);
      if (!fs.existsSync(sessionDir)) {
        fs.mkdirSync(sessionDir, { recursive: true });
      }

      // Configuração do processo
      const processConfig = {
        instanceId,
        sessionDir,
        chromiumFlags: this.getOptimizedChromiumFlags(),
        webVersion: process.env.WHATSAPP_PINNED_VERSION || null,
        ...config
      };

      // Criar processo filho
      const childProcess = spawn('node', [
        path.join(__dirname, 'wa-process-worker.js'),
        JSON.stringify(processConfig)
      ], {
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: process.env.NODE_ENV || 'development',
          WA_INSTANCE_ID: instanceId,
          WA_SESSION_DIR: sessionDir
        }
      });

      // Configurar comunicação IPC
      const processInfo = {
        id: instanceId,
        process: childProcess,
        config: processConfig,
        status: 'starting',
        startedAt: new Date(),
        lastHealthCheck: new Date(),
        messageCount: 0,
        errorCount: 0,
        restartCount: 0
      };

      this.processes.set(instanceId, processInfo);

      // Configurar listeners
      this.setupProcessListeners(processInfo);

      // Aguardar inicialização
      await this.waitForInstanceReady(instanceId, 30000);

      console.log(`✅ Instância WhatsApp ${instanceId} iniciada (PID: ${childProcess.pid})`);

      return processInfo;

    } catch (error) {
      console.error(`❌ Falha ao iniciar instância ${instanceId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Parar instância específica
   */
  async stopInstance(instanceId) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) {
      throw new Error(`Instância ${instanceId} não encontrada`);
    }

    try {
      // Enviar comando de parada via IPC
      processInfo.process.send({ type: 'shutdown' });

      // Aguardar parada graceful
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          processInfo.process.kill('SIGKILL');
          reject(new Error('Timeout ao parar instância'));
        }, 10000);

        processInfo.process.on('exit', (code) => {
          clearTimeout(timeout);
          resolve(code);
        });
      });

      this.processes.delete(instanceId);

      console.log(`✅ Instância WhatsApp ${instanceId} parada`);

    } catch (error) {
      console.error(`❌ Falha ao parar instância ${instanceId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Obter status de todas as instâncias
   */
  getInstancesStatus() {
    const instances = [];
    
    for (const [instanceId, processInfo] of this.processes) {
      instances.push({
        id: instanceId,
        status: processInfo.status,
        connected: processInfo.status === 'ready',
        qrPending: processInfo.status === 'qr_needed',
        errors: processInfo.errorCount,
        messageCount: processInfo.messageCount,
        uptime: Date.now() - processInfo.startedAt.getTime(),
        lastHealthCheck: processInfo.lastHealthCheck,
        pid: processInfo.process.pid,
        restartCount: processInfo.restartCount
      });
    }

    return instances;
  }

  /**
   * Obter status de instância específica
   */
  getInstanceStatus(instanceId) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) {
      return null;
    }

    return {
      id: instanceId,
      status: processInfo.status,
      connected: processInfo.status === 'ready',
      qrPending: processInfo.status === 'qr_needed',
      errors: processInfo.errorCount,
      messageCount: processInfo.messageCount,
      uptime: Date.now() - processInfo.startedAt.getTime(),
      lastHealthCheck: processInfo.lastHealthCheck,
      pid: processInfo.process.pid,
      restartCount: processInfo.restartCount
    };
  }

  /**
   * Enviar mensagem via instância específica
   */
  async sendMessage(instanceId, messageData) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) {
      throw new Error(`Instância ${instanceId} não encontrada`);
    }

    if (processInfo.status !== 'ready') {
      throw new Error(`Instância ${instanceId} não está pronta (status: ${processInfo.status})`);
    }

    return new Promise((resolve, reject) => {
      const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const timeout = setTimeout(() => {
        reject(new Error('Timeout ao enviar mensagem'));
      }, 30000);

      const onResponse = (data) => {
        if (data.messageId === messageId) {
          clearTimeout(timeout);
          processInfo.process.removeListener('message', onResponse);
          
          if (data.success) {
            processInfo.messageCount++;
            resolve(data.result);
          } else {
            processInfo.errorCount++;
            reject(new Error(data.error));
          }
        }
      };

      processInfo.process.on('message', onResponse);
      processInfo.process.send({
        type: 'sendMessage',
        messageId,
        data: messageData
      });
    });
  }

  /**
   * Configurar listeners do processo
   */
  setupProcessListeners(processInfo) {
    const { process: childProcess, id: instanceId } = processInfo;

    childProcess.on('message', (data) => {
      this.handleProcessMessage(instanceId, data);
    });

    childProcess.on('exit', (code, signal) => {
      logger.warn({
        event: 'wa_process_exit',
        instanceId,
        code,
        signal,
        pid: childProcess.pid
      }, `Processo ${instanceId} terminou (código: ${code}, signal: ${signal})`);

      // Remover da lista
      this.processes.delete(instanceId);

      // Auto-restart se não foi shutdown intencional
      if (!this.isShuttingDown && code !== 0) {
        this.scheduleRestart(instanceId);
      }
    });

    childProcess.on('error', (error) => {
      logger.error({
        event: 'wa_process_error',
        instanceId,
        error: error.message,
        pid: childProcess.pid
      }, `Erro no processo ${instanceId}: ${error.message}`);

      processInfo.errorCount++;
    });

    // Capturar logs do processo
    childProcess.stdout.on('data', (data) => {
      const logData = data.toString().trim();
      if (logData) {
        logger.info({
          event: 'wa_process_log',
          instanceId,
          pid: childProcess.pid,
          log: logData
        }, `[${instanceId}] ${logData}`);
      }
    });

    childProcess.stderr.on('data', (data) => {
      const logData = data.toString().trim();
      if (logData) {
        console.error(`[${instanceId}] ERROR: ${logData}`);
      }
    });
  }

  /**
   * Processar mensagens do processo filho
   */
  handleProcessMessage(instanceId, data) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) return;

    switch (data.type) {
      case 'status_update':
        processInfo.status = data.status;
        processInfo.lastHealthCheck = new Date();
        break;

      case 'message_sent':
        processInfo.messageCount++;
        break;

      case 'error':
        processInfo.errorCount++;
        break;

      case 'ready':
        processInfo.status = 'ready';
        processInfo.lastHealthCheck = new Date();
        logger.info({
          event: 'wa_instance_ready',
          instanceId,
          pid: processInfo.process.pid
        }, `Instância ${instanceId} está pronta`);
        break;

      case 'qr_needed':
        processInfo.status = 'qr_needed';
        // Emitir QR via WebSocket se disponível
        if (global.io) {
          global.io.emit('whatsapp-qr', {
            qr: data.qr,
            instanceId: instanceId
          });
        }
        break;
    }
  }

  /**
   * Aguardar instância ficar pronta
   */
  async waitForInstanceReady(instanceId, timeoutMs = 30000) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) {
      throw new Error(`Instância ${instanceId} não encontrada`);
    }

    const startTime = Date.now();
    
    while (Date.now() - startTime < timeoutMs) {
      if (processInfo.status === 'ready') {
        return true;
      }
      
      if (processInfo.status === 'error') {
        throw new Error(`Instância ${instanceId} falhou na inicialização`);
      }
      
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    throw new Error(`Timeout aguardando instância ${instanceId} ficar pronta`);
  }

  /**
   * Agendar restart de instância
   */
  scheduleRestart(instanceId) {
    const processInfo = this.processes.get(instanceId);
    if (!processInfo) return;

    if (processInfo.restartCount >= 3) {
      logger.error({
        event: 'wa_instance_max_restarts',
        instanceId
      }, `Instância ${instanceId} atingiu máximo de restarts`);
      return;
    }

    setTimeout(async () => {
      try {
        logger.info({
          event: 'wa_instance_restarting',
          instanceId,
          restartCount: processInfo.restartCount + 1
        }, `Reiniciando instância ${instanceId}...`);

        processInfo.restartCount++;
        await this.startInstance(instanceId, processInfo.config);
      } catch (error) {
        logger.error({
          event: 'wa_instance_restart_failed',
          instanceId,
          error: error.message
        }, `Falha ao reiniciar instância ${instanceId}: ${error.message}`);
      }
    }, 5000); // Aguardar 5s antes de reiniciar
  }

  /**
   * Monitoramento de saúde das instâncias
   */
  startHealthMonitoring() {
    setInterval(async () => {
      if (this.isShuttingDown) return;

      for (const [instanceId, processInfo] of this.processes) {
        try {
          // Verificar se processo ainda está vivo
          if (processInfo.process.killed) {
            logger.warn({
              event: 'wa_process_dead',
              instanceId
            }, `Processo ${instanceId} está morto, removendo...`);
            
            this.processes.delete(instanceId);
            continue;
          }

          // Verificar última atividade
          const timeSinceLastCheck = Date.now() - processInfo.lastHealthCheck.getTime();
          if (timeSinceLastCheck > this.processTimeout) {
            logger.warn({
              event: 'wa_process_timeout',
              instanceId,
              timeSinceLastCheck
            }, `Processo ${instanceId} inativo há ${timeSinceLastCheck}ms, reiniciando...`);
            
            await this.stopInstance(instanceId);
            this.scheduleRestart(instanceId);
          }

          // Enviar ping de saúde
          processInfo.process.send({ type: 'health_check' });

        } catch (error) {
          logger.error({
            event: 'wa_health_check_failed',
            instanceId,
            error: error.message
          }, `Falha no health check da instância ${instanceId}: ${error.message}`);
        }
      }
    }, this.healthCheckInterval);
  }

  /**
   * Obter flags otimizadas do Chromium
   */
  getOptimizedChromiumFlags() {
    const baseFlags = [
      '--no-sandbox', // Apenas se necessário pelo ambiente
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage', // Preferir aumentar /dev/shm no container
      '--disable-gpu',
      '--no-first-run',
      '--no-zygote',
      '--disable-accelerated-2d-canvas',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-features=TranslateUI',
      '--disable-ipc-flooding-protection',
      '--window-size=1280,720'
    ];

    // Adicionar flags condicionais baseadas no ambiente
    if (process.env.NODE_ENV === 'production') {
      baseFlags.push('--disable-extensions');
      baseFlags.push('--disable-plugins');
      baseFlags.push('--disable-images'); // Para economizar memória
    }

    // Remover --no-sandbox em produção se possível
    if (process.env.NODE_ENV === 'production' && process.env.DISABLE_SANDBOX !== 'true') {
      const sandboxIndex = baseFlags.indexOf('--no-sandbox');
      if (sandboxIndex > -1) {
        baseFlags.splice(sandboxIndex, 1);
      }
    }

    return baseFlags;
  }

  /**
   * Shutdown graceful de todas as instâncias
   */
  async shutdown() {
    this.isShuttingDown = true;
    
    logger.info({
      event: 'wa_manager_shutdown',
      instanceCount: this.processes.size
    }, `Parando ${this.processes.size} instâncias WhatsApp...`);

    const shutdownPromises = [];
    
    for (const [instanceId] of this.processes) {
      shutdownPromises.push(
        this.stopInstance(instanceId).catch(error => {
          logger.error({
            event: 'wa_shutdown_error',
            instanceId,
            error: error.message
          }, `Erro ao parar instância ${instanceId}: ${error.message}`);
        })
      );
    }

    await Promise.allSettled(shutdownPromises);
    
    logger.info({
      event: 'wa_manager_shutdown_complete'
    }, 'Todas as instâncias WhatsApp foram paradas');
  }
}

module.exports = WAProcessManager;

