const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const { resolveWebVersionCache } = require('./wa-version');
const { SendQueue } = require('./send-queue');
const { isSessionClosedError, isTimeoutError, is429, isFatalError, isTransient, backoffMs, sleep } = require('./retry');
const { dbUtils } = require('../database/database');
const qrcode = require('qrcode-terminal');

class WABroker {
  constructor(instanceId = 'main') {
    this.instanceId = instanceId;
    this.phone = null;
    this.client = null;
    this.isReady = false;
    this.readyAt = null;
    this.status = 'disconnected';
    this.sendQueue = new SendQueue({ label: `wa-broker-${instanceId}` });
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.isReconnecting = false;
    this.messageHandlers = new Map();
    
    // Singleton lock
    this.lockKey = `wa:${instanceId}`;
    this.isLocked = false;
  }

  async initialize() {
    console.log(`🚀 Inicializando WA Broker para instância: ${this.instanceId}`);
    
    // Verificar lock singleton
    if (!await this.acquireLock()) {
      throw new Error(`Instância ${this.instanceId} já está sendo gerenciada por outro processo`);
    }

    try {
      await this.createInstance();
      await this.setupClient();
      await this.waitForReady();
      
      console.log(`✅ WA Broker inicializado com sucesso para ${this.phone}`);
      return true;
    } catch (error) {
      console.error(`❌ Erro ao inicializar WA Broker:`, error);
      await this.releaseLock();
      throw error;
    }
  }

  async acquireLock() {
    try {
      // Para SQLite, usar uma abordagem simples com tabela de locks
      const existing = await dbUtils.get(
        'SELECT * FROM wa_locks WHERE instance_id = ? AND expires_at > ?',
        [this.instanceId, new Date()]
      );
      
      if (existing) {
        console.log(`⚠️ Instância ${this.instanceId} já está bloqueada por outro processo`);
        return false;
      }

      // Criar lock
      await dbUtils.run(`
        INSERT OR REPLACE INTO wa_locks (instance_id, locked_at, expires_at) 
        VALUES (?, ?, ?)
      `, [this.instanceId, new Date(), new Date(Date.now() + 30000)]); // 30s de lock

      this.isLocked = true;
      console.log(`🔒 Lock adquirido para instância ${this.instanceId}`);
      return true;
    } catch (error) {
      console.error('❌ Erro ao adquirir lock:', error);
      return false;
    }
  }

  async releaseLock() {
    if (!this.isLocked) return;
    
    try {
      await dbUtils.run('DELETE FROM wa_locks WHERE instance_id = ?', [this.instanceId]);
      this.isLocked = false;
      console.log(`🔓 Lock liberado para instância ${this.instanceId}`);
    } catch (error) {
      console.error('❌ Erro ao liberar lock:', error);
    }
  }

  async createInstance() {
    // Buscar ou criar instância no BD
    let instance = await dbUtils.get('SELECT * FROM instances WHERE id = ?', [this.instanceId]);
    
    if (!instance) {
      const result = await dbUtils.run(
        'INSERT INTO instances (id, phone, status) VALUES (?, ?, ?)',
        [this.instanceId, 'main', 'disconnected']
      );
      instance = { id: this.instanceId, phone: 'main', status: 'disconnected' };
    }

    this.phone = instance.phone;
    console.log(`📱 Instância criada/encontrada: ${this.phone}`);
  }

  async setupClient() {
    console.log('🔧 Configurando cliente WhatsApp...');
    
    const webVersionCache = await resolveWebVersionCache();
    console.log('🔧 WebVersionCache:', webVersionCache ? 'configurado' : 'desabilitado');

    this.client = new Client({
      authStrategy: new LocalAuth({ 
        dataPath: '.wwebjs_auth', 
        clientId: this.instanceId 
      }),
      puppeteer: {
        executablePath: process.env.PUPPETEER_EXECUTABLE || undefined,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu'
        ]
      },
      ...(webVersionCache ? { webVersionCache } : {})
    });

    this.setupEventHandlers();
    await this.client.initialize();
  }

  setupEventHandlers() {
    this.client.on('qr', async (qr) => {
      console.log('📱 QR Code gerado');
      qrcode.generate(qr, { small: true });
      
      // Emitir via WebSocket se disponível
      if (global.io) {
        global.io.emit('whatsapp-qr', { qr, instanceId: this.instanceId });
      }
    });

    this.client.on('authenticated', () => {
      console.log('✅ WhatsApp autenticado');
      this.updateStatus('connected');
    });

    this.client.on('ready', async () => {
      console.log('🎉 WhatsApp READY!');
      this.isReady = true;
      this.readyAt = new Date();
      this.updateStatus('ready');
      
      // Atualizar BD
      await dbUtils.run(
        'UPDATE instances SET status = ?, ready_at = ?, phone = ? WHERE id = ?',
        ['ready', this.readyAt, this.client.info?.wid?.user || this.phone, this.instanceId]
      );

      // Emitir via WebSocket
      if (global.io) {
        global.io.emit('whatsapp-status', {
          instanceId: this.instanceId,
          connected: true,
          ready: true,
          phoneNumber: this.client.info?.wid?.user || 'N/A'
        });
      }

      // Iniciar processamento de jobs
      this.startJobProcessor();
    });

    this.client.on('disconnected', (reason) => {
      console.log('❌ WhatsApp desconectado:', reason);
      this.isReady = false;
      this.readyAt = null;
      this.updateStatus('disconnected');
      
      // Tentar reconectar
      this.scheduleReconnect();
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

  async waitForReady(timeoutMs = 30000) {
    const startTime = Date.now();
    
    while (!this.isReady && (Date.now() - startTime) < timeoutMs) {
      await sleep(100);
    }
    
    if (!this.isReady) {
      throw new Error('Timeout aguardando WhatsApp ficar pronto');
    }
    
    return true;
  }

  async ensureReady() {
    if (!this.isReady || !this.client) {
      throw new Error('WhatsApp não está pronto');
    }
    
    // Verificar se o cliente ainda está saudável
    try {
      const state = await this.client.getState();
      if (state !== 'CONNECTED') {
        throw new Error(`WhatsApp não está conectado (estado: ${state})`);
      }
    } catch (error) {
      throw new Error(`WhatsApp não está saudável: ${error.message}`);
    }
    
    return true;
  }

  async sendMessage(jid, content, options = {}) {
    return this.sendQueue.enqueue(async () => {
      await this.ensureReady();
      
      const clientMsgId = options.clientMsgId || `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      try {
        // Normalizar JID
        const normalizedJid = this.normalizeJid(jid);
        
        // Verificar rate limit
        await this.checkRateLimit(normalizedJid);
        
        // Enviar mensagem
        let message;
        if (options.media) {
          const media = MessageMedia.fromFilePath(options.media);
          message = await this.client.sendMessage(normalizedJid, media, {
            caption: options.caption,
            quotedMessageId: options.replyTo
          });
        } else {
          message = await this.client.sendMessage(normalizedJid, content, {
            quotedMessageId: options.replyTo
          });
        }
        
        // Atualizar BD
        await this.updateMessageStatus(clientMsgId, {
          waMsgId: message.id._serialized,
          status: 'sent',
          ack: message.ack || 1
        });
        
        console.log(`✅ Mensagem enviada: ${clientMsgId} -> ${message.id._serialized}`);
        return { success: true, waMsgId: message.id._serialized, clientMsgId };
        
      } catch (error) {
        console.error(`❌ Erro ao enviar mensagem ${clientMsgId}:`, error);
        
        // Classificar erro e decidir se deve tentar novamente
        if (isFatalError(error)) {
          await this.updateMessageStatus(clientMsgId, {
            status: 'failed',
            error: error.message
          });
          throw error;
        } else if (isTransient(error)) {
          // Reagendar para retry
          await this.scheduleRetry(clientMsgId, error);
          throw error;
        } else {
          await this.updateMessageStatus(clientMsgId, {
            status: 'failed',
            error: error.message
          });
          throw error;
        }
      }
    });
  }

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
      
      // Buscar ou criar conversa
      let conversation = await this.findOrCreateConversation(jid, contactNumber, contactName, isGroup);
      
      // Salvar mensagem
      const messageData = {
        instance_id: this.instanceId,
        conversation_id: conversation.id,
        user_id: 1, // Usuário padrão
        jid: jid,
        direction: 'in',
        content: message.body,
        wa_msg_id: message.id._serialized,
        status: 'received',
        created_at: new Date()
      };
      
      // Processar mídia se houver
      if (message.hasMedia) {
        const media = await message.downloadMedia();
        if (media) {
          messageData.media_url = await this.saveMedia(media, message.id._serialized);
          messageData.media_mime_type = media.mimetype;
          messageData.media_filename = media.filename;
          messageData.media_size = media.filesize;
        }
      }
      
      await dbUtils.run(`
        INSERT INTO messages (instance_id, conversation_id, user_id, jid, direction, content, media_url, media_mime_type, media_filename, media_size, wa_msg_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        messageData.instance_id, messageData.conversation_id, messageData.user_id, messageData.jid,
        messageData.direction, messageData.content, messageData.media_url,
        messageData.media_mime_type, messageData.media_filename, messageData.media_size,
        messageData.wa_msg_id, messageData.status, messageData.created_at
      ]);
      
      // Atualizar conversa
      await this.updateConversation(conversation.id, {
        last_message_at: new Date(),
        last_message_preview: message.body?.substring(0, 100) || '[Mídia]',
        unread_count: 1
      });
      
      // Emitir via WebSocket
      if (global.io) {
        global.io.emit('new-message', {
          instanceId: this.instanceId,
          conversationId: conversation.id,
          message: messageData
        });
      }
      
      console.log(`📨 Mensagem recebida de ${contactName}: ${message.body?.substring(0, 50)}...`);
      
    } catch (error) {
      console.error('❌ Erro ao processar mensagem recebida:', error);
    }
  }

  async handleMessageAck(message, ack) {
    try {
      const waMsgId = message.id._serialized;
      
      // Atualizar status da mensagem
      const statusMap = {
        1: 'sent',
        2: 'delivered', 
        3: 'read'
      };
      
      const status = statusMap[ack] || 'sent';
      
      await dbUtils.run(
        'UPDATE messages SET status = ?, ack = ? WHERE wa_msg_id = ?',
        [status, ack, waMsgId]
      );
      
      // Emitir via WebSocket
      if (global.io) {
        global.io.emit('message-status-update', {
          instanceId: this.instanceId,
          waMsgId: waMsgId,
          status: status,
          ack: ack
        });
      }
      
      console.log(`📊 ACK recebido: ${waMsgId} -> ${status} (${ack})`);
      
    } catch (error) {
      console.error('❌ Erro ao processar ACK:', error);
    }
  }

  async handleMessageRevoke(message) {
    try {
      const waMsgId = message.id._serialized;
      
      await dbUtils.run(
        'UPDATE messages SET status = ? WHERE wa_msg_id = ?',
        ['revoked', waMsgId]
      );
      
      console.log(`🗑️ Mensagem revogada: ${waMsgId}`);
      
    } catch (error) {
      console.error('❌ Erro ao processar revogação:', error);
    }
  }

  async findOrCreateConversation(jid, contactNumber, contactName, isGroup) {
    // Buscar conversa existente
    let conversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE instance_id = ? AND jid = ?',
      [this.instanceId, jid]
    );
    
    if (!conversation) {
      // Criar nova conversa
      const result = await dbUtils.run(`
        INSERT INTO conversations (instance_id, jid, contact_number, contact_name, conversation_type, group_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [
        this.instanceId, jid, contactNumber, contactName,
        isGroup ? 'group' : 'individual', isGroup ? jid : null
      ]);
      
      conversation = await dbUtils.get(
        'SELECT * FROM conversations WHERE id = ?',
        [result.lastID]
      );
    } else {
      // Atualizar nome se necessário
      if (conversation.contact_name !== contactName) {
        await dbUtils.run(
          'UPDATE conversations SET contact_name = ? WHERE id = ?',
          [contactName, conversation.id]
        );
        conversation.contact_name = contactName;
      }
    }
    
    return conversation;
  }

  async updateConversation(conversationId, updates) {
    const setClause = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updates);
    
    await dbUtils.run(
      `UPDATE conversations SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [...values, conversationId]
    );
  }

  async updateMessageStatus(clientMsgId, updates) {
    const setClause = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updates);
    
    await dbUtils.run(
      `UPDATE messages SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE client_msg_id = ?`,
      [...values, clientMsgId]
    );
  }

  async checkRateLimit(jid) {
    const now = new Date();
    const windowStart = new Date(now.getTime() - 60000); // 1 minuto atrás
    
    const current = await dbUtils.get(
      'SELECT message_count FROM rate_limits WHERE instance_id = ? AND jid = ? AND window_start = ?',
      [this.instanceId, jid, windowStart]
    );
    
    if (current && current.message_count >= 1) { // Max 1 msg/min por JID
      throw new Error('Rate limit excedido para este contato');
    }
    
    // Incrementar contador
    await dbUtils.run(`
      INSERT INTO rate_limits (instance_id, jid, window_start, message_count)
      VALUES (?, ?, ?, 1)
      ON CONFLICT(instance_id, jid, window_start) DO UPDATE SET
      message_count = message_count + 1
    `, [this.instanceId, jid, windowStart]);
  }

  normalizeJid(jid) {
    if (jid.includes('@')) return jid;
    if (jid.includes('g.us')) return `${jid}@g.us`;
    return `${String(jid).replace(/\D/g, '')}@c.us`;
  }

  async scheduleRetry(clientMsgId, error) {
    // Implementar lógica de retry com backoff
    console.log(`🔄 Agendando retry para ${clientMsgId}: ${error.message}`);
  }

  async saveMedia(media, messageId) {
    // Implementar salvamento de mídia
    const filename = `${messageId}_${Date.now()}.${media.mimetype.split('/')[1]}`;
    const path = `public/media/${filename}`;
    
    // Salvar arquivo (implementar)
    return `/media/${filename}`;
  }

  startJobProcessor() {
    // Implementar processamento de jobs da fila
    console.log('🔄 Iniciando processador de jobs...');
  }

  scheduleReconnect() {
    if (this.isReconnecting) return;
    
    this.isReconnecting = true;
    this.reconnectAttempts++;
    
    if (this.reconnectAttempts > this.maxReconnectAttempts) {
      console.log('❌ Máximo de tentativas de reconexão atingido');
      this.isReconnecting = false;
      return;
    }
    
    const delay = backoffMs(this.reconnectAttempts - 1);
    console.log(`🔄 Agendando reconexão em ${delay}ms (tentativa ${this.reconnectAttempts})`);
    
    setTimeout(async () => {
      try {
        await this.reconnect();
      } catch (error) {
        console.error('❌ Erro na reconexão:', error);
        this.scheduleReconnect();
      }
    }, delay);
  }

  async reconnect() {
    console.log('🔄 Reconectando WhatsApp...');
    
    try {
      if (this.client) {
        await this.client.destroy();
      }
      
      this.isReady = false;
      this.readyAt = null;
      this.updateStatus('connecting');
      
      await this.setupClient();
      await this.waitForReady();
      
      this.isReconnecting = false;
      this.reconnectAttempts = 0;
      
      console.log('✅ Reconexão bem-sucedida');
      
    } catch (error) {
      console.error('❌ Erro na reconexão:', error);
      this.isReconnecting = false;
      throw error;
    }
  }

  updateStatus(status) {
    this.status = status;
    console.log(`📊 Status atualizado: ${status}`);
  }

  async destroy() {
    console.log('🔄 Destruindo WA Broker...');
    
    if (this.client) {
      await this.client.destroy();
    }
    
    await this.releaseLock();
    
    console.log('✅ WA Broker destruído');
  }
}

module.exports = { WABroker };
