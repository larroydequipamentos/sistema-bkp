const { dbUtils } = require('../database/database');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const fs = require('fs');
const path = require('path');

class MessageSyncService {
  constructor(whatsappClient) {
    this.client = whatsappClient;
    this.isSyncing = false;
    this.isConstantSyncActive = false;
    this.constantSyncInterval = null;
    this.syncProgress = {
      total: 0,
      processed: 0,
      errors: 0
    };
  }

  // Iniciar sincronização completa de mensagens
  async startFullSync() {
    if (this.isSyncing) {
      console.log('⚠️ Sincronização já está em andamento');
      return;
    }

    try {
      this.isSyncing = true;
      console.log('🔄 Iniciando sincronização completa de mensagens...');

      // Obter todos os chats
      const chats = await this.client.getChats();
      console.log(`📱 Encontrados ${chats.length} chats total, sincronizando todos`);

      this.syncProgress.total = chats.length;
      this.syncProgress.processed = 0;
      this.syncProgress.errors = 0;

      // Processar cada chat
      for (const chat of chats) {
        try {
          await this.syncChatMessages(chat);
          this.syncProgress.processed++;
          
          // Emitir progresso via Socket.IO
          if (global.io) {
            global.io.emit('sync-progress', {
              total: this.syncProgress.total,
              processed: this.syncProgress.processed,
              errors: this.syncProgress.errors,
              percentage: Math.round((this.syncProgress.processed / this.syncProgress.total) * 100)
            });
          }

          console.log(`✅ Chat sincronizado: ${chat.name || chat.id._serialized} (${this.syncProgress.processed}/${this.syncProgress.total})`);
          
          // Pequena pausa para não sobrecarregar
          await this.sleep(100);
          
        } catch (error) {
          console.error(`❌ Erro ao sincronizar chat ${chat.name || chat.id._serialized}:`, error.message);
          this.syncProgress.errors++;
        }
      }

      console.log('✅ Sincronização completa finalizada!');
      console.log(`📊 Estatísticas: ${this.syncProgress.processed} chats processados, ${this.syncProgress.errors} erros`);

      // Emitir conclusão
      if (global.io) {
        global.io.emit('sync-complete', {
          total: this.syncProgress.total,
          processed: this.syncProgress.processed,
          errors: this.syncProgress.errors
        });
      }

    } catch (error) {
      console.error('❌ Erro na sincronização completa:', error);
    } finally {
      this.isSyncing = false;
    }
  }

  // Sincronizar mensagens de um chat específico
  async syncChatMessages(chat) {
    try {
      // Verificar se é grupo ou conversa individual
      const isGroup = chat.isGroup;
      let contactNumber = null;
      let contactName = null;
      let groupId = null;
      let conversationType = 'individual';

      console.log(`🔍 Debug chat: ${chat.name || 'Sem nome'} - isGroup: ${isGroup} - id: ${chat.id._serialized}`);

      if (isGroup) {
        // É um grupo
        groupId = chat.id._serialized;
        contactName = chat.name || `Grupo ${groupId}`;
        conversationType = 'group';
        console.log(`📱 Sincronizando GRUPO: ${contactName} (${groupId})`);
      } else {
        // É conversa individual
        try {
          const contact = await chat.getContact();
          contactNumber = contact.number;
          contactName = contact.name || contact.pushname || contactNumber;
          console.log(`📱 Sincronizando chat: ${contactName} (${contactNumber})`);
        } catch (contactError) {
          console.log(`⚠️ Erro ao obter contato, tratando como grupo: ${contactError.message}`);
          // Se não conseguir obter o contato, tratar como grupo
          groupId = chat.id._serialized;
          contactName = chat.name || `Grupo ${groupId}`;
          conversationType = 'group';
          console.log(`📱 Tratando como GRUPO: ${contactName} (${groupId})`);
        }
      }

      // Obter mensagens do chat (limite aumentado para 100)
      const messages = await chat.fetchMessages({ limit: 100 });
      console.log(`📨 Encontradas ${messages.length} mensagens no chat`);

      // Obter todos os usuários ativos
      const users = await dbUtils.all('SELECT id FROM users WHERE is_active = 1');
      
      // Criar apenas UMA conversa global (não para cada usuário)
      let conversation;
      
      if (isGroup) {
        // Para grupos, buscar por group_id globalmente
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE group_id = ? LIMIT 1', [groupId], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new (require('../models/Conversation'))(row) : null);
          });
        });
      } else {
        // Para contatos individuais, buscar por contact_number globalmente
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE contact_number = ? LIMIT 1', [contactNumber], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new (require('../models/Conversation'))(row) : null);
          });
        });
      }
      
      if (!conversation) {
        // Criar apenas UMA conversa global (sempre para user_id = 1)
        conversation = await Conversation.create({
          user_id: 1, // SEMPRE usuário principal
          contact_number: contactNumber,
          contact_name: contactName,
          conversation_type: conversationType,
          group_id: groupId
        });
        console.log(`✅ Nova conversa GLOBAL criada: ${contactName} (ID: ${conversation.id})`);
      }
      
      // Processar mensagens apenas uma vez (não para cada usuário)
      for (const user of users) {

        // Processar cada mensagem
        for (const message of messages) {
          try {
            await this.syncMessage(message, conversation, user.id);
          } catch (error) {
            console.error(`❌ Erro ao sincronizar mensagem ${message.id._serialized}:`, error.message);
          }
        }

        // Atualizar estatísticas da conversa
        await this.updateConversationStats(conversation.id);
      }

    } catch (error) {
      console.error(`❌ Erro ao sincronizar chat:`, error);
      throw error;
    }
  }

  // Sincronizar uma mensagem específica
  async syncMessage(message, conversation, userId) {
    try {
      // Verificar se a mensagem já existe no banco
      const existingMessage = await Message.findByMessageId(message.id._serialized);
      
      if (existingMessage) {
        // Mensagem já existe, apenas atualizar se necessário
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
          messageType = 'media';
          if (!content) {
            content = '';
          }
        } catch (error) {
          console.error(`❌ Erro ao processar mídia da mensagem ${message.id._serialized}:`, error.message);
          content = '[ERRO AO CARREGAR MÍDIA]';
        }
      }

      // Criar mensagem no banco
      const messageData = {
        conversation_id: conversation.id,
        user_id: userId,
        message_id: message.id._serialized,
        content: content,
        message_type: messageType,
        is_from_user: isFromUser,
        timestamp: new Date(message.timestamp * 1000),
        status: isFromUser ? 'sent' : 'received',
        media_url: mediaUrl
      };

      const dbMessage = await Message.create(messageData);
      
      // Atualizar última mensagem da conversa se for a mais recente
      await this.updateLastMessageIfNewer(conversation, content, new Date(message.timestamp * 1000), isFromUser);

      return dbMessage;

    } catch (error) {
      console.error(`❌ Erro ao sincronizar mensagem:`, error);
      throw error;
    }
  }

  // Baixar e salvar mídia
  async downloadAndSaveMedia(message) {
    try {
      const media = await message.downloadMedia();
      // Padronizar para public/media (pasta canônica)
      // 🔥 CRÍTICO DOCKER: Usar caminho absoluto se UPLOAD_PATH estiver definido
      let uploadPath = process.env.UPLOAD_PATH;
      if (!uploadPath) {
        uploadPath = path.join(__dirname, '..', 'public', 'media');
        if (!fs.existsSync(uploadPath)) {
          uploadPath = '/app/public/media';
        }
      }
      
      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
      }
      
      // Extrair extensão limpa (remover codecs, parâmetros, etc.)
      let fileExtension = (media.mimetype || 'application/octet-stream').split('/')[1] || 'bin';
      // Remover tudo após ponto-e-vírgula ou espaço (ex: "ogg; codecs=opus" -> "ogg")
      fileExtension = fileExtension.split(';')[0].trim();
      fileExtension = fileExtension.split(' ')[0].trim();
      const fileName = `sync_${Date.now()}_${message.id._serialized.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
      const filePath = path.join(uploadPath, fileName);
      
      // Converter base64 para buffer e salvar (mais confiável que string direta)
      const buffer = Buffer.from(media.data, 'base64');
      fs.writeFileSync(filePath, buffer);
      
      return `/media/${fileName}`;
    } catch (error) {
      console.error('❌ Erro ao baixar mídia:', error);
      return null;
    }
  }

  // Atualizar última mensagem se for mais recente
  async updateLastMessageIfNewer(conversation, content, timestamp, isFromUser) {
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
         WHERE conversation_id = ? AND is_from_user = 0 AND status = 'received'`,
        [conversationId]
      );

      // Atualizar conversa (removendo total_messages que não existe)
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

  // Sincronizar mensagens de um período específico
  async syncMessagesByDateRange(startDate, endDate) {
    try {
      console.log(`🔄 Sincronizando mensagens de ${startDate} até ${endDate}...`);

      const chats = await this.client.getChats();
      let totalProcessed = 0;

      for (const chat of chats) {
        try {
          const messages = await chat.fetchMessages({ 
            limit: 100, // Aumentado para 100
            fromMe: undefined // Buscar todas as mensagens
          });

          // Filtrar mensagens pelo período
          const filteredMessages = messages.filter(msg => {
            const msgDate = new Date(msg.timestamp * 1000);
            return msgDate >= new Date(startDate) && msgDate <= new Date(endDate);
          });

          if (filteredMessages.length > 0) {
            await this.syncChatMessages(chat);
            totalProcessed += filteredMessages.length;
          }

        } catch (error) {
          console.error(`❌ Erro ao sincronizar chat por período:`, error.message);
        }
      }

      console.log(`✅ Sincronização por período concluída: ${totalProcessed} mensagens processadas`);
      return totalProcessed;

    } catch (error) {
      console.error('❌ Erro na sincronização por período:', error);
      throw error;
    }
  }

  // Obter estatísticas de sincronização
  getSyncStats() {
    return {
      isSyncing: this.isSyncing,
      progress: this.syncProgress
    };
  }

  // Verificar se há mensagens não sincronizadas
  async checkUnsyncedMessages() {
    try {
      // Verificar se o cliente está conectado
      if (!this.client || !this.client.info) {
        console.log('⚠️ Cliente WhatsApp não está conectado, pulando verificação de mensagens não sincronizadas');
        return { totalChats: 0, unsyncedChats: 0, needsSync: false };
      }

      const chats = await this.client.getChats();
      let unsyncedCount = 0;

      for (const chat of chats) {
        try {
          const contact = await chat.getContact();
          const contactNumber = contact.number;
        
        // Verificar se há conversas para este contato
        const conversations = await dbUtils.all(
          'SELECT id FROM conversations WHERE contact_number = ?',
          [contactNumber]
        );

        if (conversations.length === 0) {
          unsyncedCount++;
        }
        } catch (chatError) {
          console.log('⚠️ Erro ao processar chat individual:', chatError.message);
          // Continuar com o próximo chat
        }
      }

      return {
        totalChats: chats.length,
        unsyncedChats: unsyncedCount,
        needsSync: unsyncedCount > 0
      };

    } catch (error) {
      console.error('❌ Erro ao verificar mensagens não sincronizadas:', error);
      return { totalChats: 0, unsyncedChats: 0, needsSync: false };
    }
  }

  // Iniciar sincronização constante (verifica mensagens a cada 10 segundos)
  startConstantSync() {
    if (this.isConstantSyncActive) {
      console.log('⚠️ Sincronização constante já está ativa');
      return;
    }

    console.log('🔄 Iniciando sincronização constante de mensagens...');
    this.isConstantSyncActive = true;

    // Executar imediatamente uma vez
    this.performConstantSync();

    // Configurar intervalo para executar a cada 10 segundos (menos agressivo)
    this.constantSyncInterval = setInterval(() => {
      this.performConstantSync();
    }, 10000);

    console.log('✅ Sincronização constante ativada (verifica a cada 10 segundos)');
  }

  // Parar sincronização constante
  stopConstantSync() {
    if (this.constantSyncInterval) {
      clearInterval(this.constantSyncInterval);
      this.constantSyncInterval = null;
    }
    this.isConstantSyncActive = false;
    console.log('⏹️ Sincronização constante parada');
  }

  // Executar sincronização constante (versão otimizada)
  async performConstantSync() {
    if (this.isSyncing) {
      console.log('⚠️ Sincronização em andamento, pulando verificação constante');
      return;
    }

    try {
      // Verificar se o cliente está conectado
      if (!this.client || !this.client.info) {
        console.log('⚠️ Cliente WhatsApp não conectado, pulando sincronização');
        return;
      }

      console.log('🔍 Verificando mensagens novas...');
      
      // Obter apenas chats com mensagens recentes (últimas 24 horas)
      let chats;
      try {
        chats = await this.client.getChats();
      } catch (error) {
        if (error.message.includes('Session closed') || error.message.includes('Protocol error')) {
          console.log('⚠️ Sessão WhatsApp fechada, tentando reconectar...');
          // Tentar reconectar
          if (this.client && typeof this.client.initialize === 'function') {
            try {
              await this.client.initialize();
              console.log('✅ Cliente WhatsApp reconectado');
              return;
            } catch (reconnectError) {
              console.log('❌ Falha na reconexão:', reconnectError.message);
              return;
            }
          }
          return;
        }
        throw error;
      }

      let newMessagesCount = 0;
      let updatedConversations = 0;

      // Processar apenas os primeiros 20 chats para otimizar performance
      const chatsToCheck = chats.slice(0, 20);

      for (const chat of chatsToCheck) {
        try {
          const result = await this.syncRecentMessages(chat);
          if (result.newMessages > 0) {
            newMessagesCount += result.newMessages;
            updatedConversations++;
            console.log(`📨 ${result.newMessages} mensagens novas em ${chat.name || chat.id._serialized}`);
          }
        } catch (error) {
          if (error.message.includes('Session closed') || error.message.includes('Protocol error')) {
            console.log('⚠️ Sessão fechada durante sincronização, parando verificação...');
            return; // Parar a sincronização se a sessão fechar
          }
          console.error(`❌ Erro ao verificar chat ${chat.name || chat.id._serialized}:`, error.message);
        }
      }

      if (newMessagesCount > 0) {
        console.log(`✅ Sincronização constante: ${newMessagesCount} mensagens novas em ${updatedConversations} conversas`);
        
        // Emitir evento para atualizar frontend
        if (global.io) {
          global.io.emit('messages-synced', {
            newMessages: newMessagesCount,
            updatedConversations: updatedConversations,
            timestamp: new Date().toISOString()
          });
        }
      } else {
        console.log('📭 Nenhuma mensagem nova encontrada');
      }

    } catch (error) {
      if (error.message.includes('Session closed') || error.message.includes('Protocol error')) {
        console.log('⚠️ Sessão fechada durante sincronização constante');
        // Parar sincronização constante temporariamente
        this.stopConstantSync();
        
        // Tentar reiniciar em 30 segundos
        setTimeout(() => {
          console.log('🔄 Tentando reiniciar sincronização constante...');
          this.startConstantSync();
        }, 30000);
      } else {
        console.error('❌ Erro na sincronização constante:', error);
      }
    }
  }

  // Sincronizar apenas mensagens recentes de um chat
  async syncRecentMessages(chat) {
    try {
      // Verificar se é grupo ou conversa individual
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
          groupId = chat.id._serialized;
          contactName = chat.name || `Grupo ${groupId}`;
          conversationType = 'group';
        }
      }

      // Buscar apenas as últimas 5 mensagens (otimização)
      const messages = await chat.fetchMessages({ limit: 5 });
      
      // Obter conversa existente
      let conversation;
      if (isGroup) {
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE group_id = ? LIMIT 1', [groupId], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new (require('../models/Conversation'))(row) : null);
          });
        });
      } else {
        conversation = await new Promise((resolve, reject) => {
          const { db } = require('../database/database');
          db.get('SELECT * FROM conversations WHERE contact_number = ? LIMIT 1', [contactNumber], (err, row) => {
            if (err) reject(err);
            else resolve(row ? new (require('../models/Conversation'))(row) : null);
          });
        });
      }

      if (!conversation) {
        // Criar nova conversa se não existir
        conversation = await Conversation.create({
          user_id: 1,
          contact_number: contactNumber,
          contact_name: contactName,
          conversation_type: conversationType,
          group_id: groupId
        });
        console.log(`✅ Nova conversa criada: ${contactName} (ID: ${conversation.id})`);
      }

      // Processar mensagens recentes
      let newMessagesCount = 0;
      for (const message of messages) {
        try {
          const existingMessage = await Message.findByMessageId(message.id._serialized);
          if (!existingMessage) {
            await this.syncMessage(message, conversation, 1); // Sempre para user_id = 1
            newMessagesCount++;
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
      console.error(`❌ Erro ao sincronizar mensagens recentes:`, error);
      return { newMessages: 0 };
    }
  }

  // Função auxiliar para pausa
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = MessageSyncService;
