const { dbUtils } = require('../database/database');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const fs = require('fs');
const path = require('path');

class RealtimeMessageSync {
  constructor(whatsappClient) {
    this.client = whatsappClient;
    this.isActive = false;
    this.syncInterval = null;
    this.lastSyncTime = new Date();
    this.processedMessages = new Set(); // Cache de mensagens já processadas
    this.syncStats = {
      totalMessages: 0,
      newMessages: 0,
      errors: 0,
      lastSync: null
    };
  }

  // Iniciar sincronização em tempo real
  start() {
    if (this.isActive) {
      console.log('⚠️ Sincronização em tempo real já está ativa');
      return;
    }

    console.log('🚀 Iniciando sincronização em tempo real...');
    this.isActive = true;
    this.lastSyncTime = new Date();

    // Executar sincronização imediatamente
    this.performRealtimeSync();

    // Configurar intervalo para verificar mensagens a cada 2 segundos
    this.syncInterval = setInterval(() => {
      this.performRealtimeSync();
    }, 2000);

    console.log('✅ Sincronização em tempo real ativada (verifica a cada 2 segundos)');
  }

  // Parar sincronização
  stop() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.isActive = false;
    console.log('⏹️ Sincronização em tempo real parada');
  }

  // Executar sincronização em tempo real
  async performRealtimeSync() {
    if (!this.isActive) return;

    try {
      // Verificar se o cliente está conectado
      if (!this.client || !this.client.info) {
        console.log('⚠️ Cliente WhatsApp não conectado, pulando sincronização');
        return;
      }

      // Obter chats ativos (últimas 24 horas)
      const chats = await this.getActiveChats();
      
      let newMessagesCount = 0;
      let updatedConversations = 0;

      // Processar cada chat
      for (const chat of chats) {
        try {
          const result = await this.syncChatRealtime(chat);
          if (result.newMessages > 0) {
            newMessagesCount += result.newMessages;
            updatedConversations++;
          }
        } catch (error) {
          console.error(`❌ Erro ao sincronizar chat ${chat.name || chat.id._serialized}:`, error.message);
          this.syncStats.errors++;
        }
      }

      // Atualizar estatísticas
      this.syncStats.totalMessages += newMessagesCount;
      this.syncStats.newMessages = newMessagesCount;
      this.syncStats.lastSync = new Date();

      if (newMessagesCount > 0) {
        console.log(`📨 ${newMessagesCount} mensagens novas em ${updatedConversations} conversas`);
        
        // Emitir evento para atualizar frontend
        if (global.io) {
          global.io.emit('realtime-sync', {
            newMessages: newMessagesCount,
            updatedConversations: updatedConversations,
            timestamp: new Date().toISOString()
          });
        }
      }

    } catch (error) {
      console.error('❌ Erro na sincronização em tempo real:', error);
      this.syncStats.errors++;
    }
  }

  // Obter chats ativos (com mensagens recentes)
  async getActiveChats() {
    try {
      const allChats = await this.client.getChats();
      
      // Filtrar apenas chats com mensagens recentes (últimas 24 horas)
      const activeChats = [];
      const cutoffTime = Date.now() - (24 * 60 * 60 * 1000); // 24 horas atrás

      for (const chat of allChats) {
        try {
          // Verificar se o chat tem mensagens recentes
          const messages = await chat.fetchMessages({ limit: 1 });
          if (messages.length > 0) {
            const lastMessageTime = messages[0].timestamp * 1000;
            if (lastMessageTime > cutoffTime) {
              activeChats.push(chat);
            }
          }
        } catch (error) {
          // Se não conseguir obter mensagens, incluir o chat mesmo assim
          activeChats.push(chat);
        }
      }

      return activeChats.slice(0, 50); // Limitar a 50 chats para performance
    } catch (error) {
      console.error('❌ Erro ao obter chats ativos:', error);
      return [];
    }
  }

  // Sincronizar chat em tempo real
  async syncChatRealtime(chat) {
    try {
      const isGroup = chat.isGroup;
      let contactNumber = null;
      let contactName = null;
      let groupId = null;
      let conversationType = 'individual';

      if (isGroup) {
        groupId = chat.id._serialized;
        contactName = chat.name || `Grupo ${groupId}`;
        conversationType = 'group';
      } else {
        try {
          const contact = await chat.getContact();
          contactNumber = contact.number;
          contactName = contact.name || contact.pushname || contactNumber;
        } catch (contactError) {
          // Se não conseguir obter contato, tratar como grupo
          groupId = chat.id._serialized;
          contactName = chat.name || `Grupo ${groupId}`;
          conversationType = 'group';
        }
      }

      // Buscar apenas as últimas 10 mensagens (otimização)
      const messages = await chat.fetchMessages({ limit: 10 });
      
      // Obter conversa existente
      let conversation = await this.getOrCreateConversation(
        contactNumber, 
        contactName, 
        groupId, 
        conversationType
      );

      // Processar mensagens recentes
      let newMessagesCount = 0;
      for (const message of messages) {
        try {
          // Verificar se já processamos esta mensagem
          if (this.processedMessages.has(message.id._serialized)) {
            continue;
          }

          // Verificar se a mensagem é recente (últimas 2 horas)
          const messageTime = message.timestamp * 1000;
          const twoHoursAgo = Date.now() - (2 * 60 * 60 * 1000);
          if (messageTime < twoHoursAgo) {
            continue;
          }

          // Sincronizar mensagem
          await this.syncMessageRealtime(message, conversation);
          this.processedMessages.add(message.id._serialized);
          newMessagesCount++;

          // Limitar cache de mensagens processadas
          if (this.processedMessages.size > 1000) {
            const messagesArray = Array.from(this.processedMessages);
            this.processedMessages.clear();
            // Manter apenas as últimas 500
            messagesArray.slice(-500).forEach(id => this.processedMessages.add(id));
          }

        } catch (error) {
          console.error(`❌ Erro ao sincronizar mensagem:`, error.message);
        }
      }

      // Atualizar estatísticas da conversa se houver mensagens novas
      if (newMessagesCount > 0) {
        await this.updateConversationStats(conversation.id);
        
        // Atualizar updated_at da conversa para aparecer no topo
        await dbUtils.run(
          'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [conversation.id]
        );
      }

      return { newMessages: newMessagesCount };

    } catch (error) {
      console.error(`❌ Erro ao sincronizar chat em tempo real:`, error);
      return { newMessages: 0 };
    }
  }

  // Obter ou criar conversa
  async getOrCreateConversation(contactNumber, contactName, groupId, conversationType) {
    try {
      let conversation;

      if (conversationType === 'group') {
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE group_id = ? LIMIT 1', [groupId], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new Conversation(row) : null);
          });
        });
      } else {
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE contact_number = ? LIMIT 1', [contactNumber], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new Conversation(row) : null);
          });
        });
      }

      if (!conversation) {
        // Criar nova conversa
        conversation = await Conversation.create({
          user_id: 1, // Sempre para o usuário principal
          contact_number: contactNumber,
          contact_name: contactName,
          conversation_type: conversationType,
          group_id: groupId
        });
        console.log(`✅ Nova conversa criada: ${contactName} (ID: ${conversation.id})`);
      }

      return conversation;
    } catch (error) {
      console.error('❌ Erro ao obter/criar conversa:', error);
      throw error;
    }
  }

  // Sincronizar mensagem em tempo real
  async syncMessageRealtime(message, conversation) {
    try {
      // Verificar se a mensagem já existe no banco
      const existingMessage = await Message.findByMessageId(message.id._serialized);
      if (existingMessage) {
        return existingMessage;
      }

      // Determinar se a mensagem é do usuário ou do contato
      const isFromUser = message.fromMe;
      
      // Obter conteúdo da mensagem
      let content = message.body || '';
      let messageType = message.type || 'text';
      let mediaUrl = null;

      // Processar mídia se existir
      if (message.hasMedia) {
        try {
          mediaUrl = await this.downloadAndSaveMedia(message);
          // MANTER o tipo original da mensagem (image, video, audio, ptt, document)
          // NÃO sobrescrever com 'media' genérico!
          // messageType já foi definido como message.type na linha 287
          if (!content || content === '') {
            // Definir texto baseado no tipo
            if (messageType === 'image') {
              content = '[Imagem]';
            } else if (messageType === 'video') {
              content = '[Vídeo]';
            } else if (messageType === 'audio' || messageType === 'ptt') {
              content = '[Áudio]';
            } else if (messageType === 'document') {
              content = '[Documento]';
            } else {
              content = '[Mídia]';
            }
          }
        } catch (error) {
          console.error(`❌ Erro ao processar mídia:`, error.message);
          console.error(`Tipo de mensagem:`, message.type);
          console.error(`hasMedia:`, message.hasMedia);
          content = '[ERRO AO CARREGAR MÍDIA]';
        }
      }

      // Obter informações do remetente
      let senderName = null;
      let senderNumber = null;
      
      if (conversation.conversation_type === 'group') {
        try {
          const contact = await message.getContact();
          senderNumber = contact.number;
          senderName = contact.name || contact.pushname || senderNumber;
        } catch (error) {
          senderName = 'Usuário';
          senderNumber = 'Desconhecido';
        }
      } else {
        senderName = conversation.contact_name;
        senderNumber = conversation.contact_number;
      }

      // Criar mensagem no banco
      const messageData = {
        conversation_id: conversation.id,
        user_id: 1, // Sempre para o usuário principal
        message_id: message.id._serialized,
        content: content,
        message_type: messageType,
        is_from_user: isFromUser,
        sender_name: senderName,
        sender_number: senderNumber,
        timestamp: new Date(message.timestamp * 1000),
        status: isFromUser ? 'sent' : 'received',
        media_url: mediaUrl
      };

      const dbMessage = await Message.create(messageData);
      
      // Atualizar última mensagem da conversa
      await this.updateLastMessage(conversation, content, new Date(message.timestamp * 1000), isFromUser);

      // Emitir mensagem via WebSocket IMEDIATAMENTE
      if (global.io) {
        const messagePayload = {
          conversation_id: conversation.id,
          conversation: conversation.toJSON(),
          message: dbMessage.toJSON(),
          user_id: 1,
          timestamp: new Date().toISOString()
        };
        
        // Emitir para todos os usuários conectados
        global.io.emit('new-message', messagePayload);
        global.io.emit('message-received', messagePayload);
        global.io.emit('instant-message', messagePayload);
        
        console.log(`⚡ MENSAGEM EMITIDA EM TEMPO REAL: ${content.substring(0, 50)}`);
      }

      return dbMessage;

    } catch (error) {
      console.error(`❌ Erro ao sincronizar mensagem em tempo real:`, error);
      throw error;
    }
  }

  // Baixar e salvar mídia - Padronizar para public/media
  async downloadAndSaveMedia(message) {
    try {
      console.log(`📥 [REALTIME] Iniciando download de mídia para mensagem ${message.id._serialized}`);
      console.log(`📥 [REALTIME] Tipo: ${message.type}, hasMedia: ${message.hasMedia}`);
      
      const media = await message.downloadMedia();
      
      if (!media) {
        console.error(`❌ [REALTIME] Media é null para mensagem ${message.id._serialized}`);
        return null;
      }
      
      if (!media.mimetype) {
        console.error(`❌ [REALTIME] Media sem mimetype para mensagem ${message.id._serialized}`);
        return null;
      }
      
      if (!media.data) {
        console.error(`❌ [REALTIME] Media sem data para mensagem ${message.id._serialized}`);
        return null;
      }
      
      console.log(`✅ [REALTIME] Media recebida: mimetype=${media.mimetype}, data length=${media.data.length}`);
      
      // Padronizar para public/media (pasta canônica)
      // 🔥 CRÍTICO DOCKER: Usar caminho absoluto se UPLOAD_PATH estiver definido
      let uploadPath = process.env.UPLOAD_PATH;
      if (!uploadPath) {
        uploadPath = path.join(__dirname, '..', 'public', 'media');
        if (!fs.existsSync(uploadPath)) {
          uploadPath = '/app/public/media';
        }
      }
      
      console.log(`📁 [REALTIME] Caminho de upload: ${uploadPath}`);
      console.log(`📁 [REALTIME] UPLOAD_PATH env: ${process.env.UPLOAD_PATH || 'NÃO DEFINIDO'}`);
      
      if (!fs.existsSync(uploadPath)) {
        console.log(`📁 [REALTIME] Criando pasta: ${uploadPath}`);
        fs.mkdirSync(uploadPath, { recursive: true });
      }
      
      // Extrair extensão limpa (remover codecs, parâmetros, etc.)
      let fileExtension = (media.mimetype || 'application/octet-stream').split('/')[1] || 'bin';
      // Remover tudo após ponto-e-vírgula ou espaço (ex: "ogg; codecs=opus" -> "ogg")
      fileExtension = fileExtension.split(';')[0].trim();
      fileExtension = fileExtension.split(' ')[0].trim();
      const fileName = `realtime_${Date.now()}_${message.id._serialized.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
      const filePath = path.join(uploadPath, fileName);
      
      console.log(`💾 [REALTIME] Salvando arquivo: ${filePath}`);
      
      // Converter base64 para buffer e salvar
      const buffer = Buffer.from(media.data, 'base64');
      fs.writeFileSync(filePath, buffer);
      
      const stats = fs.statSync(filePath);
      console.log(`✅ [REALTIME] Arquivo salvo com sucesso! Tamanho: ${stats.size} bytes`);
      
      const mediaUrl = `/media/${fileName}`;
      console.log(`✅ [REALTIME] URL gerada: ${mediaUrl}`);
      
      return mediaUrl;
    } catch (error) {
      console.error(`❌ [REALTIME] Erro ao baixar mídia para mensagem ${message.id._serialized}:`, error);
      console.error(`❌ [REALTIME] Stack:`, error.stack);
      return null;
    }
  }

  // Atualizar última mensagem da conversa
  async updateLastMessage(conversation, content, timestamp, isFromUser) {
    try {
      const currentLastMessage = await dbUtils.get(
        'SELECT last_message_time FROM conversations WHERE id = ?',
        [conversation.id]
      );

      if (!currentLastMessage || !currentLastMessage.last_message_time || 
          new Date(timestamp) > new Date(currentLastMessage.last_message_time)) {
        
        await conversation.updateLastMessage(content, timestamp, isFromUser);
      }
    } catch (error) {
      console.error('❌ Erro ao atualizar última mensagem:', error);
    }
  }

  // Atualizar estatísticas da conversa
  async updateConversationStats(conversationId) {
    try {
      // Contar mensagens não lidas
      const unreadMessages = await dbUtils.get(
        `SELECT COUNT(*) as count FROM messages 
         WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0`,
        [conversationId]
      );

      // Atualizar conversa
      await dbUtils.run(
        `UPDATE conversations 
         SET unread_count = ?, updated_at = CURRENT_TIMESTAMP 
         WHERE id = ?`,
        [unreadMessages.count, conversationId]
      );

    } catch (error) {
      console.error('❌ Erro ao atualizar estatísticas da conversa:', error);
    }
  }

  // Obter estatísticas de sincronização
  getStats() {
    return {
      isActive: this.isActive,
      stats: this.syncStats,
      processedMessages: this.processedMessages.size
    };
  }

  // Limpar cache de mensagens processadas
  clearCache() {
    this.processedMessages.clear();
    console.log('🧹 Cache de mensagens processadas limpo');
  }
}

module.exports = RealtimeMessageSync;
