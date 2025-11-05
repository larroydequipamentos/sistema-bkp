const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const whatsappService = require('../services/whatsapp');
const { PrismaClient } = require('@prisma/client');
const MessageStateService = require('../services/messageStateService');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const { dbUtils } = require('../database/database');

// Inicializar Prisma Client
const prisma = new PrismaClient();

// Configurar multer para upload de arquivos - Padronizar para public/media
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    // 🔥 CRÍTICO DOCKER: Usar caminho absoluto se UPLOAD_PATH estiver definido
    let uploadDir = process.env.UPLOAD_PATH;
    if (!uploadDir) {
      uploadDir = path.join(__dirname, '../public/media');
      if (!fs.existsSync(uploadDir)) {
        uploadDir = '/app/public/media';
      }
    }
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB limite
  },
  fileFilter: function (req, file, cb) {
    // Aceitar apenas arquivos de áudio
    if (file.fieldname === 'audioFile' && file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Apenas arquivos de áudio são permitidos'), false);
    }
  }
});

// Instanciar serviço de estados
const messageStateService = new MessageStateService();

// Listar conversas do usuário
router.get('/conversations', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const userId = req.user.id;
    const userRole = req.user.role;
    
    console.log(`🔍 Buscando conversas para usuário ${userId} (${req.user.username}) com role: ${userRole}`);
    
    let conversations;
    
    if (userRole === 'admin') {
      // Admin vê todas as conversas
      console.log('👑 Admin acessando - buscando todas as conversas');
      conversations = await prisma.conversation.findMany({
        include: {
          messages: {
            where: {
              isFromUser: false,
              isRead: false
            }
          }
        },
        orderBy: {
          updatedAt: 'desc'
        },
        take: parseInt(limit),
        skip: parseInt(offset)
      });
      
      // Calcular unread_count baseado nas mensagens
      conversations = conversations.map(conv => ({
        ...conv,
        unread_count: conv.messages.length
      }));
    } else {
      // Agente vê apenas suas conversas
      console.log('👤 Agente acessando - buscando conversas do usuário');
      conversations = await prisma.conversation.findMany({
        where: {
          userId: userId
        },
        include: {
          messages: {
            where: {
              isFromUser: false,
              isRead: false
            }
          }
        },
        orderBy: {
          updatedAt: 'desc'
        },
        take: parseInt(limit),
        skip: parseInt(offset)
      });
      
      // Calcular unread_count baseado nas mensagens
      conversations = conversations.map(conv => ({
        ...conv,
        unread_count: conv.messages.length
      }));
    }
    
    console.log(`📋 Encontradas ${conversations.length} conversas para ${userRole === 'admin' ? 'todos os usuários' : 'usuário ' + userId}`);
    
    // Debug: verificar se há conversas com unread_count > 0 ANTES do processamento
    const unreadBeforeProcessing = conversations.filter(c => c.unread_count > 0);
    console.log(`🔔 ANTES do processamento - Conversas com unread_count > 0: ${unreadBeforeProcessing.length}`);
    unreadBeforeProcessing.slice(0, 3).forEach(c => {
        console.log(`  📊 ${c.contactName}: ${c.unread_count} (${typeof c.unread_count})`);
    });
    
    // Log das conversas encontradas
    conversations.forEach(conv => {
        console.log(`📝 Conversa: ID ${conv.id}, Nome: ${conv.contactName || conv.contactNumber}, User: ${conv.userId}, Unread: ${conv.unread_count}`);
    });
    
    // Processar dados
    const processedData = conversations.map(conv => {
      let labels = [];
      try {
        if (conv.labels && typeof conv.labels === 'string') {
          labels = JSON.parse(conv.labels);
        } else if (Array.isArray(conv.labels)) {
          labels = conv.labels;
        }
      } catch (e) {
        console.log('Erro ao parsear labels:', e);
      }
      
      return {
        id: conv.id,
        user_id: conv.userId,
        contact_name: conv.contactName,
        contact_number: conv.contactNumber,
        conversation_type: conv.conversationType,
        group_id: conv.groupId,
        last_message: conv.lastMessage,
        last_message_time: conv.lastMessageTime,
        unread_count: conv.unread_count,
        marked_unread: conv.markedUnread,
        pinned: conv.pinned,
        labels: labels,
        created_at: conv.createdAt,
        updated_at: conv.updatedAt
      };
    });
    
    console.log(`🔔 Conversas com unread_count > 0: ${processedData.filter(c => c.unread_count > 0).length}`);
    
    res.json({
      success: true,
      data: processedData
    });
  } catch (error) {
    console.error('❌ Erro ao buscar conversas:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter conversa específica
router.get('/conversations/:conversationId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const conversation = await Conversation.findById(req.params.conversationId);
    
    if (!conversation || conversation.user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    res.json({
      success: true,
      data: conversation.toJSON()
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Listar mensagens de uma conversa
router.get('/conversations/:conversationId/messages', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📨 API: Carregando mensagens para conversa:', req.params.conversationId);
    console.log('📨 API: Usuário autenticado:', req.user);
    
    const { limit = 30, offset = 0 } = req.query;
    
    console.log(`📨 API: Carregando mensagens - limit: ${limit}, offset: ${offset}`);
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(req.params.conversationId);
    console.log('📨 API: Conversa encontrada:', conversation ? 'Sim' : 'Não');
    
    if (!conversation) {
      console.log('❌ API: Conversa não encontrada');
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    const messages = await Message.findByConversationId(
      req.params.conversationId, 
      parseInt(limit), 
      parseInt(offset)
    );

    console.log('📨 API: Mensagens encontradas:', messages.length);

    // Verificar se há mais mensagens
    const totalMessages = await prisma.message.count({
      where: {
        conversationId: parseInt(req.params.conversationId)
      }
    });

    const hasMore = (parseInt(offset) + parseInt(limit)) < totalMessages;

    console.log(`📊 Total de mensagens: ${totalMessages}, Carregadas: ${messages.length}, Tem mais: ${hasMore}`);

    const response = {
      success: true,
      data: messages.map(msg => msg.toJSON()),
      hasMore,
      total: totalMessages.total,
      loaded: messages.length,
      offset: parseInt(offset)
    };
    
    console.log('📨 API: Resposta enviada:', response);
    res.json(response);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Enviar mensagem
router.post('/send', authenticateToken, requireAgentOrAdmin, upload.single('audioFile'), async (req, res) => {
  try {
    const { 
      contactNumber, 
      groupId, 
      content, 
      messageType = 'text', 
      replyToMessageId,
      idempotencyKey 
    } = req.body;
    
    console.log('➡️ [ROUTE] Recebido replyToMessageId:', replyToMessageId);
    console.log('🎵 [ROUTE] Tipo de mensagem:', messageType);
    console.log('📁 [ROUTE] Arquivo de áudio:', req.file ? req.file.filename : 'Nenhum');
    console.log('🔑 [ROUTE] Idempotency Key:', idempotencyKey);

    if ((!contactNumber && !groupId)) {
      return res.status(400).json({
        success: false,
        message: 'Número do contato (ou ID do grupo) é obrigatório'
      });
    }

    // Para mensagens de áudio, verificar se há arquivo
    if (messageType === 'audio' && !req.file) {
      return res.status(400).json({
        success: false,
        message: 'Arquivo de áudio é obrigatório para mensagens de áudio'
      });
    }

    // Para mensagens de texto, verificar se há conteúdo
    if (messageType === 'text' && !content) {
      return res.status(400).json({
        success: false,
        message: 'Conteúdo é obrigatório para mensagens de texto'
      });
    }

    let targetId;
    let isGroup = false;
    
    if (groupId) {
      // Enviar para grupo
      targetId = groupId;
      isGroup = true;
    } else {
      // Enviar para contato individual
      targetId = contactNumber.replace(/\D/g, '');
      isGroup = false;
    }

    // Normalizar chatId
    if (!isGroup) {
      // garante @c.us
      targetId = `${targetId.replace(/\D/g, '')}@c.us`;
    }

    // Verificar idempotência se chave fornecida
    if (idempotencyKey) {
      const existingMessage = await messageStateService.checkIdempotency(idempotencyKey);
      if (existingMessage) {
        console.log('🔄 Mensagem idempotente encontrada, retornando estado anterior');
        return res.json({
          success: true,
          message: 'Mensagem já processada (idempotência)',
          data: {
            messageId: existingMessage.id,
            state: existingMessage.state,
            isIdempotent: true,
            idempotencyKey
          }
        });
      }
    }

    // Verificar se o WhatsApp está pronto antes de tentar enviar
    const { ensureReady } = require('../services/whatsapp');
    const ok = await ensureReady({ timeoutMs: 20000 });
    if (!ok) {
      return res.status(503).json({
        success: false,
        message: 'WhatsApp iniciando. Tente novamente em alguns segundos.'
      });
    }

    // Buscar ou criar conversa
    let conversation = await Conversation.findByJid(req.user.id, targetId);
    if (!conversation) {
      // Criar nova conversa
      conversation = await Conversation.create({
        userId: req.user.id,
        jid: targetId,
        contactNumber: isGroup ? null : targetId.replace('@c.us', ''),
        contactName: isGroup ? groupId : null,
        conversationType: isGroup ? 'group' : 'individual',
        groupId: isGroup ? groupId : null
      });
    }

    // Criar mensagem com idempotência
    const messageData = {
      conversationId: conversation.id,
      userId: req.user.id,
      instanceId: 1, // Instância principal
      jid: targetId,
      direction: 'OUT',
      body: content,
      content: content,
      messageType: messageType.toUpperCase(),
      isFromUser: true,
      isRead: true,
      timestamp: new Date(),
      status: 'queued',
      messageId: require('uuid').v4(),
      clientMessageId: require('uuid').v4(),
      ack: 0,
      attempts: 0
    };

    const { message, isIdempotent, idempotencyKey: finalKey } = await messageStateService.createMessageWithIdempotency(
      messageData,
      idempotencyKey
    );

    if (isIdempotent) {
      console.log('🔄 Mensagem idempotente criada, retornando estado anterior');
      return res.json({
        success: true,
        message: 'Mensagem já processada (idempotência)',
        data: {
          messageId: message.id,
          state: message.state,
          isIdempotent: true,
          idempotencyKey: finalKey
        }
      });
    }

    // Atualizar estado para sending
    await messageStateService.updateMessageState(message.id, MessageStateService.STATES.SENDING, {
      incrementAttempts: true
    });

    let result;
    let success = false;
    let lastError = null;

    try {
      console.log(`🔄 Enviando mensagem ${message.id}...`);
      
      if (messageType === 'audio' && req.file) {
        // Enviar áudio - arquivo está em public/media
        // 🔥 CRÍTICO DOCKER: Usar caminho absoluto se UPLOAD_PATH estiver definido
        let uploadDir = process.env.UPLOAD_PATH;
        if (!uploadDir) {
          uploadDir = path.join(__dirname, '../public/media');
          if (!fs.existsSync(uploadDir)) {
            uploadDir = '/app/public/media';
          }
        }
        const audioPath = path.join(uploadDir, req.file.filename);
        result = await whatsappService.sendMessage(
          req.user.id,
          targetId,
          isGroup,
          audioPath,
          'audio',
          null, // caption
          replyToMessageId
        );
      } else {
        // Enviar texto normal
        result = await whatsappService.sendMessage(
          req.user.id,
          targetId,
          isGroup,
          content,
          messageType,
          null, // caption
          replyToMessageId
        );
      }
      
      console.log('✅ Mensagem enviada com sucesso!');
      success = true;
      
      // Atualizar estado para sent
      await messageStateService.updateMessageState(message.id, MessageStateService.STATES.SENT, {
        waMessageId: result.waMessageId,
        ack: result.ack
      });
      
    } catch (error) {
      lastError = error;
      console.log(`❌ Erro no envio: ${error.message}`);
      
      // Verificar se é erro fatal
      if (messageStateService.isFatalError(error)) {
        const reason = messageStateService.getDLQReason(error);
        const payload = {
          id: message.id,
          conversation_id: conversation.id,
          jid: targetId,
          body: content,
          message_type: messageType,
          direction: 'OUT'
        };

        await messageStateService.moveToDLQ(message.id, reason, payload, error.message);
        
        return res.status(500).json({
          success: false,
          message: `Erro fatal no envio: ${error.message}`,
          data: {
            messageId: message.id,
            state: 'failed',
            dlqReason: reason,
            idempotencyKey: finalKey
          }
        });
      }

      // Erro não fatal - manter em queued para retry
      await messageStateService.updateMessageState(message.id, MessageStateService.STATES.QUEUED, {
        error
      });
    }

    if (success) {
      res.json({
        success: true,
        message: 'Mensagem enviada com sucesso',
        data: {
          ...result,
          messageId: message.id,
          state: MessageStateService.STATES.SENT,
          idempotencyKey: finalKey
        }
      });
    } else {
      res.json({
        success: false,
        message: `Mensagem enfileirada para retry: ${lastError.message}`,
        data: {
          messageId: message.id,
          state: MessageStateService.STATES.QUEUED,
          error: lastError.message,
          idempotencyKey: finalKey
        }
      });
    }

  } catch (error) {
    console.error('❌ Erro ao enviar mensagem:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Buscar conversas
router.get('/search', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { q } = req.query;
    
    if (!q) {
      return res.status(400).json({
        success: false,
        message: 'Termo de busca é obrigatório'
      });
    }

    const conversations = await Conversation.searchByContactName(req.user.id, q);
    
    res.json({
      success: true,
      data: conversations.map(conv => conv.toJSON())
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Buscar mensagens por conteúdo
router.get('/search-messages', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { q, limit = 50 } = req.query;
    
    if (!q) {
      return res.status(400).json({
        success: false,
        message: 'Termo de busca é obrigatório'
      });
    }

    const messages = await Message.searchByContent(req.user.id, q, parseInt(limit));
    
    res.json({
      success: true,
      data: messages.map(msg => msg.toJSON())
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Buscar conversas por termo (nome, telefone, mensagens)
router.get('/search-conversations', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { q, limit = 100 } = req.query;
    
    console.log('🔍 API search-conversations chamada com:', { q, limit, userId: req.user.id });
    
    if (!q || q.length < 2) {
      console.log('❌ Termo muito curto:', q);
      return res.status(400).json({
        success: false,
        message: 'Termo de busca deve ter pelo menos 2 caracteres'
      });
    }

    const searchTerm = `%${q}%`;
    const userId = req.user.id;
    
    console.log('🔍 Buscando com termo:', searchTerm, 'para usuário:', userId);
    
    // Buscar conversas que correspondem ao termo em nome, telefone ou mensagens
    const conversations = await prisma.conversation.findMany({
      where: {
        userId: userId,
        OR: [
          { contactName: { contains: q, mode: 'insensitive' } },
          { contactNumber: { contains: q, mode: 'insensitive' } },
          { lastMessage: { contains: q, mode: 'insensitive' } },
          {
            messages: {
              some: {
                content: { contains: q, mode: 'insensitive' }
              }
            }
          }
        ]
      },
      include: {
        messages: {
          where: {
            isFromUser: false,
            isRead: false
          }
        }
      },
      orderBy: [
        { pinned: 'desc' },
        { lastMessageTime: 'desc' }
      ],
      take: parseInt(limit)
    });
    
    console.log('📋 Resultados encontrados no banco:', conversations.length);
    
    // Processar as conversas para incluir etiquetas como array
    const processedConversations = conversations.map(conv => {
      let labels = [];
      try {
        if (conv.labels && typeof conv.labels === 'string') {
          labels = JSON.parse(conv.labels);
        } else if (Array.isArray(conv.labels)) {
          labels = conv.labels;
        }
      } catch (e) {
        console.log('Erro ao parsear labels:', e);
      }
      
      return {
        ...conv,
        labels: labels,
        pinned: Boolean(conv.pinned),
        unread_count: conv.messages.length,
        marked_unread: Boolean(conv.markedUnread)
      };
    });
    
    console.log('✅ Retornando', processedConversations.length, 'conversas processadas');
    
    res.json({
      success: true,
      data: processedConversations
    });
  } catch (error) {
    console.error('❌ Erro na busca de conversas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Rota para salvar etiquetas de uma conversa
router.put('/conversations/:conversationId/labels', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { labels } = req.body;
        const userId = req.user.id;

        console.log('🏷️ Salvando etiquetas para conversa:', conversationId, 'Labels:', labels);

        // Verificar se a conversa existe e pertence ao usuário
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: parseInt(conversationId),
                userId: userId
            }
        });
        
        if (!conversation) {
            return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
        }

        // Verificar se o usuário tem acesso à conversa
        if (conversation.user_id !== userId && req.user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Acesso negado' });
        }

        // Converter array de labels para JSON string
        const labelsJson = JSON.stringify(labels || []);

        // Atualizar as etiquetas no banco de dados
        await prisma.conversation.update({
            where: { id: parseInt(conversationId) },
            data: { labels: labelsJson }
        });

        console.log('✅ Etiquetas salvas com sucesso:', labels);

        res.json({ 
            success: true, 
            message: 'Etiquetas salvas com sucesso',
            labels: labels 
        });

    } catch (error) {
        console.error('❌ Erro ao salvar etiquetas:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro interno do servidor' 
        });
    }
});

// Marcar conversa como lida
router.put('/conversations/:conversationId/read', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const conversation = await Conversation.findById(req.params.conversationId);
    
    if (!conversation || conversation.user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    await conversation.markAsRead();

    res.json({
      success: true,
      message: 'Conversa marcada como lida'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter estatísticas do usuário
router.get('/stats', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const [totalConversations, totalMessages, unreadMessages] = await Promise.all([
      Conversation.countByUserId(req.user.id),
      Message.countByUserId(req.user.id),
      Message.findUnreadByUserId(req.user.id)
    ]);

    res.json({
      success: true,
      data: {
        totalConversations,
        totalMessages,
        unreadMessages: unreadMessages.length
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Buscar mensagens por período
router.get('/by-date', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { start_date, end_date } = req.query;

    if (!start_date || !end_date) {
      return res.status(400).json({
        success: false,
        message: 'Data inicial e final são obrigatórias'
      });
    }

    const messages = await Message.findByDateRange(req.user.id, start_date, end_date);

    res.json({
      success: true,
      data: messages.map(msg => msg.toJSON())
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Forçar sincronização de mensagens
router.post('/sync', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { start_date, end_date } = req.body;

    if (start_date && end_date) {
      // Sincronizar período específico
      const result = await whatsappService.syncMessagesByDateRange(start_date, end_date);
      res.json({
        success: true,
        message: `Sincronização por período concluída: ${result} mensagens processadas`,
        data: { processed: result }
      });
    } else {
      // Sincronização completa
      await whatsappService.forceFullSync();
      res.json({
        success: true,
        message: 'Sincronização completa iniciada'
      });
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter status da sincronização
router.get('/sync/status', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const syncStats = whatsappService.getSyncStats();

    res.json({
      success: true,
      data: syncStats
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter mensagens não lidas
router.get('/unread', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const unreadMessages = await Message.findUnreadByUserId(req.user.id);

    res.json({
      success: true,
      data: unreadMessages.map(msg => msg.toJSON())
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Marcar todas as mensagens como lidas
router.put('/mark-all-read', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    // Marcar todas as mensagens não lidas como lidas
    await dbUtils.run(
      `UPDATE messages 
       SET status = 'read' 
       WHERE user_id = ? AND is_from_user = 0 AND status = 'received'`,
      [req.user.id]
    );

    // Atualizar contadores de conversas
    await dbUtils.run(
      `UPDATE conversations 
       SET unread_count = 0 
       WHERE user_id = ?`,
      [req.user.id]
    );

    res.json({
      success: true,
      message: 'Todas as mensagens foram marcadas como lidas'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter estatísticas detalhadas de mensagens
router.get('/stats/detailed', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const userId = req.user.id;

    // Mensagens por tipo
    const messagesByType = await dbUtils.all(
      `SELECT message_type, COUNT(*) as count 
       FROM messages 
       WHERE user_id = ? 
       GROUP BY message_type`,
      [userId]
    );

    // Mensagens por período (últimos 30 dias)
    const messagesByPeriod = await dbUtils.all(
      `SELECT DATE(timestamp) as date, COUNT(*) as count 
       FROM messages 
       WHERE user_id = ? AND timestamp >= datetime('now', '-30 days')
       GROUP BY DATE(timestamp)
       ORDER BY date DESC`,
      [userId]
    );

    // Conversas mais ativas
    const mostActiveConversations = await dbUtils.all(
      `SELECT c.contact_name, c.contact_number, COUNT(m.id) as message_count
       FROM conversations c
       LEFT JOIN messages m ON c.id = m.conversation_id
       WHERE c.user_id = ?
       GROUP BY c.id
       ORDER BY message_count DESC
       LIMIT 10`,
      [userId]
    );

    res.json({
      success: true,
      data: {
        messagesByType,
        messagesByPeriod,
        mostActiveConversations
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter notas do cliente
router.get('/conversations/:conversationId/notes', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    // Buscar mensagens de notas
    const notes = await dbUtils.all(
      'SELECT * FROM client_note_messages WHERE conversation_id = ? ORDER BY created_at DESC',
      [conversationId]
    );

    // Buscar configurações do cliente
    const settings = await dbUtils.get(
      'SELECT * FROM client_settings WHERE conversation_id = ?',
      [conversationId]
    );

    res.json({
      success: true,
      notes: notes || [],
      tags: settings?.tags || '',
      next_contact: settings?.next_contact || ''
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Adicionar nova nota do cliente
router.post('/conversations/:conversationId/notes', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { content, tags, next_contact } = req.body;
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    // Adicionar nova mensagem de nota
    await dbUtils.run(
      'INSERT INTO client_note_messages (conversation_id, content, created_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
      [conversationId, content]
    );

    // Atualizar configurações se fornecidas
    if (tags !== undefined || next_contact !== undefined) {
      const existingSettings = await dbUtils.get(
        'SELECT id FROM client_settings WHERE conversation_id = ?',
        [conversationId]
      );

      if (existingSettings) {
        await dbUtils.run(
          'UPDATE client_settings SET tags = ?, next_contact = ?, updated_at = CURRENT_TIMESTAMP WHERE conversation_id = ?',
          [tags || '', next_contact || '', conversationId]
        );
      } else {
        await dbUtils.run(
          'INSERT INTO client_settings (conversation_id, tags, next_contact, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
          [conversationId, tags || '', next_contact || '']
        );
      }
    }

    res.json({
      success: true,
      message: 'Nota adicionada com sucesso'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Salvar configurações do cliente (tags e próximo contato)
router.post('/conversations/:conversationId/notes/settings', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { tags, next_contact } = req.body;
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }

    // Verificar se já existem configurações
    const existingSettings = await dbUtils.get(
      'SELECT id FROM client_settings WHERE conversation_id = ?',
      [conversationId]
    );

    if (existingSettings) {
      // Atualizar configurações existentes
      await dbUtils.run(
        'UPDATE client_settings SET tags = ?, next_contact = ?, updated_at = CURRENT_TIMESTAMP WHERE conversation_id = ?',
        [tags || '', next_contact || '', conversationId]
      );
    } else {
      // Criar novas configurações
      await dbUtils.run(
        'INSERT INTO client_settings (conversation_id, tags, next_contact, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
        [conversationId, tags || '', next_contact || '']
      );
    }

    res.json({
      success: true,
      message: 'Configurações salvas com sucesso'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Editar nota do cliente
router.put('/conversations/:conversationId/notes/:noteId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId, noteId } = req.params;
    const { content } = req.body;
    const userId = req.user.id;
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Verificar se a nota existe e não está deletada
    const note = await dbUtils.get(
      'SELECT * FROM client_note_messages WHERE id = ? AND conversation_id = ? AND is_deleted = 0',
      [noteId, conversationId]
    );
    
    if (!note) {
      return res.status(404).json({ success: false, message: 'Nota não encontrada ou foi deletada' });
    }

    // Atualizar nota
    await dbUtils.run(`
      UPDATE client_note_messages 
      SET content = ?, edited_by = ?, edited_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [content, userId, noteId]);

    res.json({ success: true, message: 'Nota editada com sucesso' });
  } catch (error) {
    console.error('Erro ao editar nota:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Deletar nota do cliente (soft delete)
router.delete('/conversations/:conversationId/notes/:noteId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId, noteId } = req.params;
    const userId = req.user.id;
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Verificar se a nota existe
    const note = await dbUtils.get(
      'SELECT * FROM client_note_messages WHERE id = ? AND conversation_id = ?',
      [noteId, conversationId]
    );
    
    if (!note) {
      return res.status(404).json({ success: false, message: 'Nota não encontrada' });
    }

    // Soft delete - marcar como deletada
    await dbUtils.run(`
      UPDATE client_note_messages 
      SET is_deleted = 1, deleted_by = ?, deleted_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [userId, noteId]);

    res.json({ success: true, message: 'Nota deletada com sucesso' });
  } catch (error) {
    console.error('Erro ao deletar nota:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Função para sincronizar unread_count baseado nas mensagens realmente não lidas
async function syncUnreadCount(conversationId) {
  try {
    console.log(`🔄 Sincronizando unread_count para conversa ${conversationId}`);
    
    // Contar mensagens realmente não lidas
    const unreadResult = await dbUtils.get(
      'SELECT COUNT(*) as unread_count FROM messages WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0',
      [conversationId]
    );
    
    const actualUnreadCount = unreadResult.unread_count || 0;
    console.log(`📊 Mensagens realmente não lidas: ${actualUnreadCount}`);
    
    // Atualizar unread_count na tabela conversations
    await dbUtils.run(
      'UPDATE conversations SET unread_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [actualUnreadCount, conversationId]
    );
    
    console.log(`✅ unread_count sincronizado: ${actualUnreadCount} para conversa ${conversationId}`);
    return actualUnreadCount;
  } catch (error) {
    console.error('❌ Erro ao sincronizar unread_count:', error);
    throw error;
  }
}

// Marcar conversa como lida
router.post('/conversations/:conversationId/mark-read', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`🔍 API mark-read chamada - Conversation ID: ${conversationId}, User ID: ${userId}`);
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      console.log(`❌ Conversa não encontrada - Conversation ID: ${conversationId}`);
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }
    
    // Para grupos, permitir que qualquer usuário marque como lida
    // Para conversas individuais, verificar se pertence ao usuário
    if (conversation.conversation_type === 'individual' && conversation.user_id !== userId) {
      console.log(`❌ Conversa individual não pertence ao usuário - Conversation ID: ${conversationId}, User ID: ${userId}, Conversation User ID: ${conversation.user_id}`);
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }
    
    console.log(`✅ Conversa encontrada - ID: ${conversationId}, Nome: ${conversation.contact_name || conversation.contact_number}, Tipo: ${conversation.conversation_type}`);

    // Marcar mensagens como lidas
    console.log(`🔄 Marcando mensagens como lidas para conversation ${conversationId}`);
    const messagesResult = await dbUtils.run(
      'UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND is_from_user = 0',
      [conversationId]
    );
    console.log(`📝 Mensagens atualizadas:`, messagesResult);

    // Sincronizar unread_count baseado nas mensagens realmente não lidas
    const actualUnreadCount = await syncUnreadCount(conversationId);

    // Atualizar marked_unread para false
    await dbUtils.run(
      'UPDATE conversations SET marked_unread = 0 WHERE id = ?',
      [conversationId]
    );

    console.log(`✅ Conversa ${conversationId} marcada como lida para usuário ${userId} - unread_count: ${actualUnreadCount}`);
    res.json({ 
      success: true, 
      message: 'Conversa marcada como lida',
      unread_count: actualUnreadCount
    });
  } catch (error) {
    console.error('Erro ao marcar conversa como lida:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Marcar conversa como não lida
router.post('/conversations/:conversationId/mark-unread', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`🔍 API mark-unread chamada - Conversation ID: ${conversationId}, User ID: ${userId}`);
    
    // Verificar se a conversa existe
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      console.log(`❌ Conversa não encontrada - Conversation ID: ${conversationId}`);
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }
    
    // Para grupos, permitir que qualquer usuário marque como não lida
    // Para conversas individuais, verificar se pertence ao usuário
    if (conversation.conversation_type === 'individual' && conversation.user_id !== userId) {
      console.log(`❌ Conversa individual não pertence ao usuário - Conversation ID: ${conversationId}, User ID: ${userId}, Conversation User ID: ${conversation.user_id}`);
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Marcar conversa como não lida
    console.log(`🔄 Marcando conversa ${conversationId} como não lida para usuário ${userId}`);
    const conversationResult = await dbUtils.run(
      'UPDATE conversations SET unread_count = 1, marked_unread = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [conversationId]
    );
    console.log(`📊 Conversa atualizada:`, conversationResult);

    console.log(`✅ Conversa ${conversationId} marcada como não lida para usuário ${userId}`);
    res.json({ success: true, message: 'Conversa marcada como não lida' });
  } catch (error) {
    console.error('Erro ao marcar conversa como não lida:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Fixar conversa
router.post('/conversations/:conversationId/pin', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    // Verificar se a conversa existe e pertence ao usuário
    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.user_id !== userId) {
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Fixar conversa
    await dbUtils.run(
      'UPDATE conversations SET pinned = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [conversationId]
    );

    console.log(`📌 Conversa ${conversationId} fixada para usuário ${userId}`);
    res.json({ success: true, message: 'Conversa fixada' });
  } catch (error) {
    console.error('Erro ao fixar conversa:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Desfixar conversa
router.post('/conversations/:conversationId/unpin', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    // Verificar se a conversa existe e pertence ao usuário
    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.user_id !== userId) {
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Desfixar conversa
    await dbUtils.run(
      'UPDATE conversations SET pinned = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [conversationId]
    );

    console.log(`📌 Conversa ${conversationId} desfixada para usuário ${userId}`);
    res.json({ success: true, message: 'Conversa desfixada' });
  } catch (error) {
    console.error('Erro ao desfixar conversa:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Definir etiquetas de uma conversa
router.post('/conversations/:conversationId/set-labels', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { labels } = req.body;
    const userId = req.user.id;
    
    console.log(`🏷️ Definindo etiquetas para conversa ${conversationId}:`, labels);
    
    // Verificar se a conversa existe e pertence ao usuário
    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.user_id !== userId) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }
    
    // Salvar etiquetas como JSON
    await dbUtils.run(
      'UPDATE conversations SET labels = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [JSON.stringify(labels), conversationId]
    );
    
    console.log(`✅ Etiquetas salvas para conversa ${conversationId}`);
    
    res.json({
      success: true,
      message: 'Etiquetas salvas com sucesso'
    });
    
  } catch (error) {
    console.error('Erro ao salvar etiquetas:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Rota para sincronizar unread_count de todas as conversas
router.post('/sync-unread-counts', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('🔄 Iniciando sincronização de unread_count para todas as conversas');
    
    // Buscar todas as conversas
    const conversations = await dbUtils.all('SELECT id FROM conversations');
    console.log(`📋 Encontradas ${conversations.length} conversas para sincronizar`);
    
    let syncedCount = 0;
    let errors = [];
    
    for (const conv of conversations) {
      try {
        await syncUnreadCount(conv.id);
        syncedCount++;
      } catch (error) {
        console.error(`❌ Erro ao sincronizar conversa ${conv.id}:`, error);
        errors.push({ conversationId: conv.id, error: error.message });
      }
    }
    
    console.log(`✅ Sincronização concluída: ${syncedCount}/${conversations.length} conversas sincronizadas`);
    
    res.json({
      success: true,
      message: `Sincronização concluída: ${syncedCount}/${conversations.length} conversas sincronizadas`,
      synced: syncedCount,
      total: conversations.length,
      errors: errors
    });
  } catch (error) {
    console.error('❌ Erro na sincronização global:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Alternar fixação da conversa
router.post('/conversations/:conversationId/toggle-pin', authenticateToken, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    // Verificar se a conversa existe e pertence ao usuário
    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.user_id !== userId) {
      return res.status(404).json({ success: false, message: 'Conversa não encontrada' });
    }

    // Alternar fixação da conversa
    const newPinnedValue = conversation.pinned ? 0 : 1;
    await dbUtils.run(
      'UPDATE conversations SET pinned = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [newPinnedValue, conversationId]
    );

    const action = newPinnedValue ? 'fixada' : 'desfixada';
    console.log(`📌 Conversa ${conversationId} ${action} para usuário ${userId}`);
    res.json({ 
      success: true, 
      message: `Conversa ${action}`, 
      pinned: newPinnedValue 
    });
  } catch (error) {
    console.error('Erro ao alternar fixação da conversa:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Rota para buscar todas as etiquetas únicas
router.get('/labels', authenticateToken, async (req, res) => {
  try {
    console.log('🏷️ Buscando etiquetas únicas...');
    
    // Buscar todas as conversas com etiquetas
    const conversationsWithLabels = await dbUtils.all(
      'SELECT labels FROM conversations WHERE labels IS NOT NULL AND labels != "[]"'
    );
    
    const uniqueLabels = new Set();
    
    conversationsWithLabels.forEach(conv => {
      try {
        const labels = JSON.parse(conv.labels);
        labels.forEach(label => uniqueLabels.add(label));
      } catch (e) {
        console.log('Erro ao parsear labels:', conv.labels);
      }
    });
    
    const labelsArray = Array.from(uniqueLabels).sort();
    
    console.log('✅ Etiquetas únicas encontradas:', labelsArray);
    
    res.json({
      success: true,
      labels: labelsArray
    });
    
  } catch (error) {
    console.error('❌ Erro ao buscar etiquetas:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

module.exports = router;
