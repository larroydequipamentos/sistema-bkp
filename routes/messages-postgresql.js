const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const whatsappService = require('../services/whatsapp');
const { PrismaClient } = require('@prisma/client');
const MessageStateService = require('../services/messageStateService');

// Inicializar Prisma Client
const prisma = new PrismaClient();

// Configurar multer para upload de arquivos
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = path.join(__dirname, '../uploads');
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
    // Aceitar arquivos de áudio (incluindo webm que pode ter mimetype vazio)
    if (file.fieldname === 'audioFile') {
      // Aceitar se tem mimetype de áudio ou se é arquivo .webm, .ogg, .mp3, etc.
      const audioMimeTypes = ['audio/', 'video/ogg', 'audio/webm'];
      const audioExtensions = ['.webm', '.ogg', '.mp3', '.wav', '.m4a', '.aac', '.opus'];
      const ext = path.extname(file.originalname).toLowerCase();
      
      if (file.mimetype && (audioMimeTypes.some(mt => file.mimetype.startsWith(mt) || file.mimetype === mt))) {
        cb(null, true);
      } else if (audioExtensions.includes(ext)) {
        // Aceitar mesmo sem mimetype se tiver extensão de áudio
        cb(null, true);
      } else {
        cb(new Error('Apenas arquivos de áudio são permitidos'), false);
      }
    } else {
      cb(null, true); // Aceitar outros campos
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
          lastMessageTime: 'desc'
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
          lastMessageTime: 'desc'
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
    
    // Processar as conversas para incluir etiquetas como array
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
        contact_name: conv.contactName,
        contact_number: conv.contactNumber,
        group_id: conv.groupId,
        last_message: conv.lastMessage,
        last_message_time: conv.lastMessageTime,
        unread_count: conv.unread_count,
        pinned: Boolean(conv.pinned),
        marked_unread: Boolean(conv.markedUnread),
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
    const { conversationId } = req.params;
    const { limit = 50, offset = 0 } = req.query;
    const userId = req.user.id;
    const userRole = req.user.role;
    
    console.log(`🔍 Buscando conversa ${conversationId} para usuário ${userId} (${userRole})`);
    
    // Verificar se a conversa existe e o usuário tem acesso
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: parseInt(conversationId),
        ...(userRole !== 'admin' ? { userId: userId } : {})
      }
    });
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }
    
    // Buscar mensagens da conversa
    const messages = await prisma.message.findMany({
      where: {
        conversationId: parseInt(conversationId)
      },
      orderBy: {
        timestamp: 'desc'
      },
      take: parseInt(limit),
      skip: parseInt(offset)
    });

    console.log('📨 API: Mensagens encontradas:', messages.length);
    
    // 🔥 CRÍTICO: Mapear campos do Prisma (camelCase) para snake_case para compatibilidade com frontend
    const mappedMessages = messages.map(msg => ({
      ...msg,
      // Garantir que ambos os formatos estão presentes
      media_url: msg.mediaUrl || msg.media_url || null,
      media_filename: msg.mediaFilename || msg.media_filename || null,
      message_type: msg.messageType || msg.message_type || 'text',
      message_id: msg.messageId || msg.message_id || null,
      conversation_id: msg.conversationId || msg.conversation_id || null,
      user_id: msg.userId || msg.user_id || null,
      is_from_user: msg.isFromUser !== undefined ? msg.isFromUser : msg.is_from_user,
      is_read: msg.isRead !== undefined ? msg.isRead : msg.is_read,
      reply_to_message_id: msg.replyToMessageId || msg.reply_to_message_id || null,
      sender_name: msg.senderName || msg.sender_name || null,
      sender_number: msg.senderNumber || msg.sender_number || null,
      created_at: msg.createdAt || msg.created_at || null
    }));
    
    console.log('📨 API: Mensagens com mídia:', mappedMessages.filter(m => m.media_url || m.mediaUrl).length);

    // Verificar se há mais mensagens
    const totalMessages = await prisma.message.count({
      where: {
        conversationId: parseInt(conversationId)
      }
    });

    const hasMore = (parseInt(offset) + parseInt(limit)) < totalMessages;

    console.log(`📊 Total de mensagens: ${totalMessages}, Carregadas: ${messages.length}, Tem mais: ${hasMore}`);

    const response = {
      success: true,
      data: mappedMessages, // Usar mensagens mapeadas com ambos os formatos
      hasMore,
      total: totalMessages
    };

    console.log('✅ Retornando resposta:', { 
      messagesCount: messages.length, 
      hasMore, 
      total: totalMessages 
    });

    res.json(response);
  } catch (error) {
    console.error('❌ Erro ao buscar conversa:', error);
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

    const userId = req.user.id;
    
    console.log('🔍 Buscando com termo:', q, 'para usuário:', userId);
    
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
    console.error('❌ Erro ao buscar conversas:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Salvar etiquetas da conversa
router.post('/conversations/:conversationId/labels', authenticateToken, requireAgentOrAdmin, async (req, res) => {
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
            return res.status(404).json({
                success: false,
                message: 'Conversa não encontrada'
            });
        }

        // Atualizar etiquetas (salvar como JSON string)
        const labelsJson = JSON.stringify(labels || []);
        await prisma.conversation.update({
            where: { id: parseInt(conversationId) },
            data: { labels: labelsJson }
        });

        console.log('✅ Etiquetas salvas com sucesso');

        res.json({
            success: true,
            message: 'Etiquetas atualizadas com sucesso',
            labels: labels
        });

    } catch (error) {
        console.error('❌ Erro ao salvar etiquetas:', error);
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Marcar conversa como lida
router.post('/conversations/:conversationId/mark-read', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`📖 Marcando conversa ${conversationId} como lida para usuário ${userId}`);
    
    // Atualizar todas as mensagens não lidas da conversa
    await prisma.message.updateMany({
      where: {
        conversationId: parseInt(conversationId),
        isFromUser: false,
        isRead: false
      },
      data: {
        isRead: true
      }
    });
    
    // Atualizar contador de não lidas na conversa
    await prisma.conversation.update({
      where: { id: parseInt(conversationId) },
      data: { unreadCount: 0 }
    });

    res.json({ 
      success: true, 
      message: 'Conversa marcada como lida'
    });
  } catch (error) {
    console.error('❌ Erro ao marcar conversa como lida:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Marcar conversa como não lida
router.post('/conversations/:conversationId/mark-unread', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`📬 Marcando conversa ${conversationId} como não lida para usuário ${userId}`);
    
    // Marcar como não lida
    await prisma.conversation.update({
      where: { id: parseInt(conversationId) },
      data: { markedUnread: true }
    });

    res.json({ 
      success: true, 
      message: 'Conversa marcada como não lida'
    });
  } catch (error) {
    console.error('❌ Erro ao marcar conversa como não lida:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Fixar conversa
router.post('/conversations/:conversationId/pin', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`📌 Fixando conversa ${conversationId} para usuário ${userId}`);
    
    // Verificar se a conversa existe e o usuário tem acesso
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: parseInt(conversationId),
        userId: userId
      }
    });
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }
    
    // Fixar conversa
    await prisma.conversation.update({
      where: { id: parseInt(conversationId) },
      data: { pinned: true }
    });

    res.json({ 
      success: true, 
      message: 'Conversa fixada'
    });
  } catch (error) {
    console.error('❌ Erro ao fixar conversa:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Desafixar conversa
router.post('/conversations/:conversationId/unpin', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    console.log(`📌 Desafixando conversa ${conversationId} para usuário ${userId}`);
    
    // Verificar se a conversa existe e o usuário tem acesso
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: parseInt(conversationId),
        userId: userId
      }
    });
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }
    
    // Desafixar conversa
    await prisma.conversation.update({
      where: { id: parseInt(conversationId) },
      data: { pinned: false }
    });

    res.json({ 
      success: true, 
      message: 'Conversa desafixada'
    });
  } catch (error) {
    console.error('❌ Erro ao desafixar conversa:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Alternar fixação de conversa
router.post('/conversations/:conversationId/toggle-pin', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    
    // Verificar se a conversa existe e o usuário tem acesso
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: parseInt(conversationId),
        userId: userId
      }
    });
    
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversa não encontrada'
      });
    }
    
    // Alternar fixação
    await prisma.conversation.update({
      where: { id: parseInt(conversationId) },
      data: { pinned: !conversation.pinned }
    });

    res.json({ 
      success: true, 
      message: conversation.pinned ? 'Conversa desafixada' : 'Conversa fixada',
      pinned: !conversation.pinned
    });
  } catch (error) {
    console.error('❌ Erro ao alternar fixação:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Buscar etiquetas únicas
router.get('/labels', authenticateToken, async (req, res) => {
  try {
    console.log('🏷️ Buscando etiquetas únicas...');
    
    // Buscar todas as conversas com etiquetas
    const conversationsWithLabels = await prisma.conversation.findMany({
      where: {
        labels: {
          not: null
        }
      },
      select: {
        labels: true
      }
    });
    
    const uniqueLabels = new Set();

    conversationsWithLabels.forEach(conv => {
      try {
        if (conv.labels && conv.labels !== '[]') {
          const labels = JSON.parse(conv.labels);
          if (Array.isArray(labels)) {
            labels.forEach(label => {
              if (label && label.trim()) {
                uniqueLabels.add(label.trim());
              }
            });
          }
        }
      } catch (e) {
        console.log('Erro ao parsear labels:', e);
      }
    });

    const labelsArray = Array.from(uniqueLabels).sort();
    console.log(`🏷️ Encontradas ${labelsArray.length} etiquetas únicas:`, labelsArray);

    res.json({
      success: true,
      labels: labelsArray
    });
  } catch (error) {
    console.error('❌ Erro ao buscar etiquetas:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Rota para enviar mensagens (texto ou áudio)
// DEVE VIR ANTES de outras rotas para garantir que não seja interceptada
router.post('/send', authenticateToken, requireAgentOrAdmin, upload.single('audioFile'), async (req, res) => {
  console.log('🔵🔵🔵 ROTA /send FOI CHAMADA!');
  try {
    const { 
      conversation_id, // ID da conversa (alternativa a contactNumber)
      contactNumber, 
      groupId, 
      content, 
      messageType = 'text', 
      replyToMessageId
    } = req.body;
    
    console.log('📤 [ROUTE] Enviando mensagem:', {
      conversation_id,
      contactNumber,
      groupId,
      messageType,
      hasFile: !!req.file,
      fileName: req.file?.filename
    });

    // Determinar targetId e isGroup
    let targetId;
    let isGroup = false;
    
    // Se conversation_id fornecido, buscar a conversa para obter contactNumber/groupId
    if (conversation_id) {
      const conversation = await prisma.conversation.findFirst({
        where: { id: parseInt(conversation_id) }
      });
      
      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: 'Conversa não encontrada'
        });
      }
      
      // Usar contactNumber ou groupId da conversa
      if (conversation.groupId) {
        targetId = conversation.groupId.includes('@g.us') ? conversation.groupId : `${conversation.groupId}@g.us`;
        isGroup = true;
      } else {
        targetId = conversation.contactNumber.includes('@c.us') 
          ? conversation.contactNumber 
          : `${conversation.contactNumber}@c.us`;
        isGroup = false;
      }
    } else if (groupId) {
      // Enviar para grupo
      targetId = groupId.includes('@g.us') ? groupId : `${groupId}@g.us`;
      isGroup = true;
    } else if (contactNumber) {
      // Enviar para contato individual
      const cleanNumber = contactNumber.replace(/\D/g, '');
      targetId = `${cleanNumber}@c.us`;
      isGroup = false;
    } else {
      return res.status(400).json({
        success: false,
        message: 'conversation_id, contactNumber ou groupId é obrigatório'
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

    // Verificar se o WhatsApp está pronto
    const { ensureReady } = require('../services/whatsapp');
    const ok = await ensureReady({ timeoutMs: 20000 });
    if (!ok) {
      return res.status(503).json({
        success: false,
        message: 'WhatsApp iniciando. Tente novamente em alguns segundos.'
      });
    }

    // Buscar ou criar conversa
    let conversation;
    if (conversation_id) {
      conversation = await prisma.conversation.findFirst({
        where: { id: parseInt(conversation_id) }
      });
    }
    
    if (!conversation) {
      // Criar nova conversa
      const contactName = contactNumber || 'Contato';
      conversation = await prisma.conversation.create({
        data: {
          userId: req.user.id,
          contactNumber: isGroup ? null : targetId.replace('@c.us', ''),
          contactName: isGroup ? groupId : contactName,
          groupId: isGroup ? targetId : null,
          lastMessage: messageType === 'audio' ? '[Áudio]' : (content || ''),
          lastMessageTime: new Date(),
          unreadCount: 0,
          conversationType: isGroup ? 'GROUP' : 'INDIVIDUAL'
        }
      });
    }

    // Preparar conteúdo para envio
    let result;
    try {
      console.log(`🔄 Enviando mensagem via WhatsApp...`);
      
      if (messageType === 'audio' && req.file) {
        // Enviar áudio
        const audioPath = path.join(__dirname, '../uploads', req.file.filename);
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
      
      // Atualizar última mensagem da conversa
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          lastMessage: messageType === 'audio' ? '[Áudio]' : (content || ''),
          lastMessageTime: new Date(),
          updatedAt: new Date()
        }
      });

      res.json({
        success: true,
        message: 'Mensagem enviada com sucesso',
        data: {
          ...result,
          conversation_id: conversation.id
        }
      });
      
    } catch (error) {
      console.error('❌ Erro ao enviar mensagem:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Erro ao enviar mensagem'
      });
    }

  } catch (error) {
    console.error('❌ Erro na rota /send:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erro interno do servidor'
    });
  }
});

// Rota para sincronizar e baixar mídias faltantes
router.post('/sync-missing-media', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { limit = 100, maxDays = 30 } = req.body;
    
    console.log('🔄 API: Iniciando sincronização de mídias faltantes...');
    console.log(`   Limite: ${limit}, Dias: ${maxDays}`);
    
    // Executar sincronização em background (não bloquear resposta)
    const syncPromise = whatsappService.syncAndDownloadMissingMedia(limit, maxDays);
    
    // Retornar resposta imediata
    res.json({
      success: true,
      message: 'Sincronização de mídias iniciada',
      params: { limit, maxDays }
    });
    
    // Aguardar conclusão e logar resultado
    syncPromise
      .then(result => {
        console.log('✅ Sincronização de mídias concluída:', result);
      })
      .catch(error => {
        console.error('❌ Erro na sincronização de mídias:', error);
      });
    
  } catch (error) {
    console.error('❌ Erro ao iniciar sincronização de mídias:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao iniciar sincronização de mídias',
      error: error.message
    });
  }
});

module.exports = router;
