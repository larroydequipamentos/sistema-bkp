const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const { resolveWebVersionCache } = require('./wa-version');
const { isSessionClosedError, isFatalError, sleep } = require('./retry');
const { dbUtils } = require('../database/database');
const { logger } = require('../utils/logger');

/**
 * Worker Process para instância WhatsApp isolada
 * Roda em processo separado para melhor estabilidade
 */
class WAProcessWorker {
  constructor(config) {
    this.config = config;
    this.instanceId = config.instanceId;
    this.sessionDir = config.sessionDir;
    this.client = null;
    this.isReady = false;
    this.isConnected = false;
    this.phoneNumber = null;
    this.qrCode = null;
    this.status = 'initializing';
    this.messageCount = 0;
    this.errorCount = 0;
    this.startTime = Date.now();
    
    // Configurar logging com correlação
    this.logger = logger.child({ 
      instanceId: this.instanceId,
      worker: true 
    });
  }

  /**
   * Inicializar worker
   */
  async initialize() {
    try {
      this.logger.info({
        event: 'wa_worker_starting',
        instanceId: this.instanceId,
        sessionDir: this.sessionDir
      }, `Iniciando worker WhatsApp ${this.instanceId}`);

      // Configurar handlers de processo
      this.setupProcessHandlers();

      // Inicializar cliente WhatsApp
      await this.initializeClient();

      // Aguardar processo pai
      process.on('message', (data) => {
        this.handleParentMessage(data);
      });

      this.logger.info({
        event: 'wa_worker_ready',
        instanceId: this.instanceId
      }, `Worker ${this.instanceId} inicializado com sucesso`);

    } catch (error) {
      this.logger.error({
        event: 'wa_worker_init_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao inicializar worker ${this.instanceId}: ${error.message}`);
      
      process.send({
        type: 'error',
        error: error.message
      });
      
      process.exit(1);
    }
  }

  /**
   * Inicializar cliente WhatsApp
   */
  async initializeClient() {
    try {
      // Resolver versão do WhatsApp Web
      const webVersionCache = await resolveWebVersionCache();
      this.logger.info({
        event: 'wa_version_resolved',
        instanceId: this.instanceId,
        hasCache: !!webVersionCache
      }, `Versão WhatsApp resolvida para instância ${this.instanceId}`);

      // Configurar cliente com flags otimizadas
      this.client = new Client({
        authStrategy: new LocalAuth({ 
          dataPath: this.sessionDir,
          clientId: this.instanceId 
        }),
        puppeteer: {
          executablePath: process.env.PUPPETEER_EXECUTABLE || undefined,
          headless: true,
          args: this.config.chromiumFlags || this.getDefaultChromiumFlags()
        },
        ...(webVersionCache ? { webVersionCache } : {})
      });

      // Configurar event handlers
      this.setupClientHandlers();

      // Inicializar cliente
      await this.client.initialize();

      this.logger.info({
        event: 'wa_client_initialized',
        instanceId: this.instanceId
      }, `Cliente WhatsApp inicializado para instância ${this.instanceId}`);

    } catch (error) {
      this.logger.error({
        event: 'wa_client_init_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao inicializar cliente ${this.instanceId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Configurar event handlers do cliente
   */
  setupClientHandlers() {
    this.client.on('qr', async (qr) => {
      this.logger.info({
        event: 'wa_qr_generated',
        instanceId: this.instanceId
      }, `QR Code gerado para instância ${this.instanceId}`);

      this.qrCode = qr;
      this.status = 'qr_needed';

      // Gerar QR no terminal
      try {
        console.log(`\n${'='.repeat(50)}`);
        console.log(`📱 QR CODE INSTÂNCIA ${this.instanceId}:`);
        console.log('='.repeat(50));
        qrcode.generate(qr, { small: true });
        console.log('='.repeat(50));
        console.log(`📱 Escaneie o QR code acima com seu WhatsApp (${this.instanceId})`);
        console.log('='.repeat(50) + '\n');
      } catch (error) {
        this.logger.warn({
          event: 'wa_qr_terminal_failed',
          instanceId: this.instanceId,
          error: error.message
        }, `Falha ao gerar QR no terminal: ${error.message}`);
      }

      // Notificar processo pai
      process.send({
        type: 'qr_needed',
        qr: qr,
        instanceId: this.instanceId
      });
    });

    this.client.on('authenticated', () => {
      this.logger.info({
        event: 'wa_authenticated',
        instanceId: this.instanceId
      }, `WhatsApp autenticado para instância ${this.instanceId}`);
      
      this.status = 'authenticated';
      process.send({
        type: 'status_update',
        status: 'authenticated',
        instanceId: this.instanceId
      });
    });

    this.client.on('ready', async () => {
      this.logger.info({
        event: 'wa_ready',
        instanceId: this.instanceId,
        phoneNumber: this.client.info?.wid?.user
      }, `WhatsApp pronto para instância ${this.instanceId}`);

      this.isReady = true;
      this.isConnected = true;
      this.phoneNumber = this.client.info?.wid?.user;
      this.status = 'ready';

      // Atualizar banco de dados
      await this.updateInstanceStatus();

      // Notificar processo pai
      process.send({
        type: 'ready',
        instanceId: this.instanceId,
        phoneNumber: this.phoneNumber
      });

      // Emitir via WebSocket se disponível
      if (global.io) {
        global.io.emit('whatsapp-status', {
          instanceId: this.instanceId,
          connected: true,
          ready: true,
          phoneNumber: this.phoneNumber
        });
      }
    });

    this.client.on('disconnected', (reason) => {
      this.logger.warn({
        event: 'wa_disconnected',
        instanceId: this.instanceId,
        reason: reason
      }, `WhatsApp desconectado para instância ${this.instanceId}: ${reason}`);

      this.isReady = false;
      this.isConnected = false;
      this.status = 'disconnected';

      process.send({
        type: 'status_update',
        status: 'disconnected',
        instanceId: this.instanceId,
        reason: reason
      });
    });

    this.client.on('auth_failure', (msg) => {
      this.logger.error({
        event: 'wa_auth_failure',
        instanceId: this.instanceId,
        message: msg
      }, `Falha de autenticação para instância ${this.instanceId}: ${msg}`);

      this.status = 'auth_failure';
      this.errorCount++;

      process.send({
        type: 'error',
        error: `Auth failure: ${msg}`,
        instanceId: this.instanceId
      });
    });

    this.client.on('message', async (message) => {
      await this.handleIncomingMessage(message);
    });

    this.client.on('message_ack', async (message, ack) => {
      await this.handleMessageAck(message, ack);
    });

    this.client.on('message_revoke_everyone', async (message) => {
      await this.handleMessageRevoke(message);
    });
  }

  /**
   * Configurar handlers do processo
   */
  setupProcessHandlers() {
    process.on('SIGINT', () => this.shutdown());
    process.on('SIGTERM', () => this.shutdown());
    process.on('uncaughtException', (error) => {
      this.logger.error({
        event: 'wa_worker_uncaught_exception',
        instanceId: this.instanceId,
        error: error.message,
        stack: error.stack
      }, `Exceção não capturada no worker ${this.instanceId}: ${error.message}`);
      
      this.shutdown();
    });

    process.on('unhandledRejection', (reason, promise) => {
      this.logger.error({
        event: 'wa_worker_unhandled_rejection',
        instanceId: this.instanceId,
        reason: reason?.message || reason,
        promise: promise
      }, `Promise rejeitada não tratada no worker ${this.instanceId}: ${reason}`);
    });
  }

  /**
   * Processar mensagem do processo pai
   */
  handleParentMessage(data) {
    switch (data.type) {
      case 'sendMessage':
        this.handleSendMessage(data);
        break;
        
      case 'health_check':
        this.handleHealthCheck();
        break;
        
      case 'shutdown':
        this.shutdown();
        break;
        
      default:
        this.logger.warn({
          event: 'wa_unknown_message_type',
          instanceId: this.instanceId,
          messageType: data.type
        }, `Tipo de mensagem desconhecido: ${data.type}`);
    }
  }

  /**
   * Processar envio de mensagem
   */
  async handleSendMessage(data) {
    const { messageId, data: messageData } = data;
    
    try {
      if (!this.isReady || !this.client) {
        throw new Error('Cliente não está pronto');
      }

      // Verificar se o cliente ainda está saudável
      const state = await this.client.getState();
      if (state !== 'CONNECTED') {
        throw new Error(`Cliente não está conectado (estado: ${state})`);
      }

      // Enviar mensagem
      let result;
      if (messageData.media) {
        const media = MessageMedia.fromFilePath(messageData.media);
        result = await this.client.sendMessage(messageData.jid, media, {
          caption: messageData.caption,
          quotedMessageId: messageData.replyTo
        });
      } else {
        result = await this.client.sendMessage(messageData.jid, messageData.content, {
          quotedMessageId: messageData.replyTo
        });
      }

      this.messageCount++;

      // Notificar sucesso
      process.send({
        type: 'message_sent',
        messageId: messageId,
        result: {
          success: true,
          waMsgId: result.id._serialized,
          ack: result.ack
        },
        instanceId: this.instanceId
      });

    } catch (error) {
      this.errorCount++;
      
      this.logger.error({
        event: 'wa_send_message_failed',
        instanceId: this.instanceId,
        messageId: messageId,
        error: error.message
      }, `Falha ao enviar mensagem ${messageId}: ${error.message}`);

      // Notificar erro
      process.send({
        type: 'message_sent',
        messageId: messageId,
        result: {
          success: false,
          error: error.message
        },
        instanceId: this.instanceId
      });
    }
  }

  /**
   * Processar health check
   */
  handleHealthCheck() {
    process.send({
      type: 'status_update',
      status: this.status,
      instanceId: this.instanceId,
      isReady: this.isReady,
      isConnected: this.isConnected,
      messageCount: this.messageCount,
      errorCount: this.errorCount,
      uptime: Date.now() - this.startTime
    });
  }

  /**
   * Processar mensagem recebida
   */
  async handleIncomingMessage(message) {
    try {
      const chat = await message.getChat();
      const isGroup = chat.isGroup;
      
      let jid, contactNumber, contactName;
      
      if (isGroup) {
        jid = chat.id._serialized;
        contactNumber = null;
        contactName = chat.name || `Grupo ${jid}`;
      } else {
        const contact = await message.getContact();
        contactNumber = String(contact.number).replace(/\D/g, '');
        contactName = contact.name || contact.pushname || contactNumber;
        jid = `${contactNumber}@c.us`;
      }

      // Salvar mensagem no banco
      const messageData = {
        instance_id: this.instanceId,
        conversation_id: null, // Será preenchido pelo sistema principal
        user_id: 1, // Usuário padrão
        jid: jid,
        direction: 'in',
        content: message.body || '',
        wa_msg_id: message.id._serialized,
        status: 'received',
        created_at: new Date()
      };

      // Processar mídia se houver
      if (message.hasMedia) {
        try {
          const media = await message.downloadMedia();
          if (media) {
            messageData.media_url = await this.saveMedia(media, message.id._serialized);
            messageData.media_mime_type = media.mimetype;
            messageData.media_filename = media.filename;
            messageData.media_size = media.filesize;
          }
        } catch (mediaError) {
          this.logger.warn({
            event: 'wa_media_download_failed',
            instanceId: this.instanceId,
            messageId: message.id._serialized,
            error: mediaError.message
          }, `Falha ao baixar mídia: ${mediaError.message}`);
        }
      }

      // Inserir mensagem no banco
      await dbUtils.run(`
        INSERT INTO messages (instance_id, conversation_id, user_id, jid, direction, content, media_url, media_mime_type, media_filename, media_size, wa_msg_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        messageData.instance_id, messageData.conversation_id, messageData.user_id, messageData.jid,
        messageData.direction, messageData.content, messageData.media_url,
        messageData.media_mime_type, messageData.media_filename, messageData.media_size,
        messageData.wa_msg_id, messageData.status, messageData.created_at
      ]);

      // Notificar processo pai
      process.send({
        type: 'message_received',
        instanceId: this.instanceId,
        message: messageData
      });

      this.logger.info({
        event: 'wa_message_received',
        instanceId: this.instanceId,
        from: contactName,
        content: message.body?.substring(0, 50) || '[Mídia]'
      }, `Mensagem recebida de ${contactName}: ${message.body?.substring(0, 50)}...`);

    } catch (error) {
      this.logger.error({
        event: 'wa_handle_message_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao processar mensagem recebida: ${error.message}`);
    }
  }

  /**
   * Processar ACK de mensagem
   */
  async handleMessageAck(message, ack) {
    try {
      const waMsgId = message.id._serialized;
      
      const statusMap = {
        1: 'sent',
        2: 'delivered', 
        3: 'read'
      };
      
      const status = statusMap[ack] || 'sent';
      
      await dbUtils.run(
        'UPDATE messages SET status = ?, ack = ? WHERE wa_msg_id = ? AND instance_id = ?',
        [status, ack, waMsgId, this.instanceId]
      );

      this.logger.info({
        event: 'wa_message_ack',
        instanceId: this.instanceId,
        waMsgId: waMsgId,
        status: status,
        ack: ack
      }, `ACK recebido: ${waMsgId} -> ${status} (${ack})`);

    } catch (error) {
      this.logger.error({
        event: 'wa_handle_ack_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao processar ACK: ${error.message}`);
    }
  }

  /**
   * Processar mensagem revogada
   */
  async handleMessageRevoke(message) {
    try {
      const waMsgId = message.id._serialized;
      
      await dbUtils.run(
        'UPDATE messages SET status = ? WHERE wa_msg_id = ? AND instance_id = ?',
        ['revoked', waMsgId, this.instanceId]
      );

      this.logger.info({
        event: 'wa_message_revoked',
        instanceId: this.instanceId,
        waMsgId: waMsgId
      }, `Mensagem revogada: ${waMsgId}`);

    } catch (error) {
      this.logger.error({
        event: 'wa_handle_revoke_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao processar revogação: ${error.message}`);
    }
  }

  /**
   * Salvar mídia
   */
  async saveMedia(media, messageId) {
    try {
      const filename = `${messageId}_${Date.now()}.${media.mimetype.split('/')[1]}`;
      const mediaDir = path.join(process.cwd(), 'public', 'media');
      
      if (!fs.existsSync(mediaDir)) {
        fs.mkdirSync(mediaDir, { recursive: true });
      }
      
      const filePath = path.join(mediaDir, filename);
      fs.writeFileSync(filePath, media.data, 'base64');
      
      return `/media/${filename}`;
    } catch (error) {
      this.logger.error({
        event: 'wa_save_media_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao salvar mídia: ${error.message}`);
      return null;
    }
  }

  /**
   * Atualizar status da instância no banco
   */
  async updateInstanceStatus() {
    try {
      await dbUtils.run(`
        INSERT OR REPLACE INTO instances (id, phone, status, ready_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [
        this.instanceId,
        this.phoneNumber,
        this.status,
        this.isReady ? new Date() : null,
        new Date(),
        new Date()
      ]);
    } catch (error) {
      this.logger.error({
        event: 'wa_update_status_failed',
        instanceId: this.instanceId,
        error: error.message
      }, `Falha ao atualizar status: ${error.message}`);
    }
  }

  /**
   * Obter flags padrão do Chromium
   */
  getDefaultChromiumFlags() {
    return [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--no-zygote',
      '--disable-accelerated-2d-canvas',
      '--window-size=1280,720'
    ];
  }

  /**
   * Shutdown graceful
   */
  async shutdown() {
    this.logger.info({
      event: 'wa_worker_shutdown',
      instanceId: this.instanceId
    }, `Parando worker ${this.instanceId}...`);

    try {
      if (this.client) {
        await this.client.destroy();
      }

      // Atualizar status no banco
      await dbUtils.run(
        'UPDATE instances SET status = ?, updated_at = ? WHERE id = ?',
        ['stopped', new Date(), this.instanceId]
      );

      this.logger.info({
        event: 'wa_worker_shutdown_complete',
        instanceId: this.instanceId
      }, `Worker ${this.instanceId} parado com sucesso`);

    } catch (error) {
      this.logger.error({
        event: 'wa_worker_shutdown_error',
        instanceId: this.instanceId,
        error: error.message
      }, `Erro ao parar worker ${this.instanceId}: ${error.message}`);
    } finally {
      process.exit(0);
    }
  }
}

// Inicializar worker se executado diretamente
if (require.main === module) {
  const config = JSON.parse(process.argv[2]);
  const worker = new WAProcessWorker(config);
  worker.initialize().catch(error => {
    console.error('Falha ao inicializar worker:', error);
    process.exit(1);
  });
}

module.exports = WAProcessWorker;

