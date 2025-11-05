const express = require('express');
const path = require('path');
const http = require('http');
const socketIo = require('socket.io');
const multer = require('multer');
// const { dbUtils } = require('./database/database');
// const { logger, requestIdMiddleware } = require('./utils/logger');
const logger = console;
const requestIdMiddleware = (req, res, next) => next();
const { cors, socketCors } = require('./middleware/cors');
const { metricsMiddleware } = require('./middleware/metrics');
const { getSecurityMiddleware, securityHeadersLogger, validateSecurityHeaders } = require('./middleware/security');
const { setupAPIDocumentation } = require('./middleware/swagger');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: socketCors,
  transports: ['websocket', 'polling']
});

// Middlewares de segurança (devem vir primeiro)
app.use(getSecurityMiddleware());
app.use(validateSecurityHeaders);
app.use(securityHeadersLogger);

// Middlewares básicos
app.use(requestIdMiddleware);
app.use(cors);
app.use(express.json());
app.use(express.static('public'));
// Servir arquivos de mídia da pasta canônica public/media
const mediaPath = path.join(__dirname, 'public', 'media');
console.log('📁 [MEDIA] Caminho de mídia configurado:', mediaPath);
app.use('/media', express.static(mediaPath, {
  setHeaders: (res, filePath) => {
    console.log('📤 [MEDIA] Servindo arquivo:', filePath);
  }
}));
// Compatibilidade: /uploads também aponta para public/media (para links antigos)
app.use('/uploads', express.static(mediaPath));

// Middleware de métricas (deve vir antes das rotas)
app.use(metricsMiddleware);

// Middleware de logging de requisições
app.use((req, res, next) => {
  const startTime = Date.now();
  console.log(`${req.method} ${req.url}`);
  
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    console.log(`${req.method} ${req.url} - ${res.statusCode} - ${duration}ms`);
  });
  
  next();
});

// Configuração do multer para upload de arquivos
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'public/media/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'upload_' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB
  }
});

// Importar rotas
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const messageRoutes = require('./routes/messages-postgresql');
const whatsappRoutes = require('./routes/whatsapp');
const fluxoRoutes = require('./routes/fluxo');
const automationRoutes = require('./routes/automation');
const mediaRoutes = require('./routes/media');
const adminDlqRoutes = require('./routes/admin-dlq');
const databaseRoutes = require('./routes/database');
const systemRoutes = require('./routes/system');

// Importar serviços
const automationService = require('./services/automationService');

// Importar middleware de autenticação
const { authenticateToken, requireAgentOrAdmin } = require('./middleware/auth');

// Usar rotas
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/fluxo', fluxoRoutes);
app.use('/api/automation', automationRoutes); // Sistema de automação (sem autenticação)
app.use('/api/admin/dlq', adminDlqRoutes); // Rotas admin para DLQ
app.use('/api/database', databaseRoutes); // Rotas de banco de dados
app.use('/api/system', systemRoutes); // Rotas de sistema

// Rotas de fluxos de mensagens
const flowsRoutes = require('./routes/flows');
app.use('/api/flows', flowsRoutes);

// Rotas de sequências
const sequencesRoutes = require('./routes/sequences');
app.use('/api/sequences', sequencesRoutes);

// Rotas de sequências de automação
const automationSequencesRoutes = require('./routes/automation-sequences');
app.use('/api/automation-sequences', automationSequencesRoutes);

// Rotas de status do sistema
const statusRoutes = require('./routes/status');
app.use('/api/status', statusRoutes);

// Rotas de leads
const leadsRoutes = require('./routes/leads');
app.use('/api/leads', leadsRoutes);

// Rotas de mídia (S3)
app.use('/api/media', mediaRoutes);

// Rotas de health check
const healthRoutes = require('./routes/health');
app.use('/api/health', healthRoutes);

// Rotas de métricas Prometheus
const metricsRoutes = require('./routes/metrics');
app.use('/metrics', metricsRoutes);

// Rotas de instâncias WhatsApp
const waInstancesRoutes = require('./routes/wa-instances');
app.use('/api/wa-instances', waInstancesRoutes);

// Rotas de segurança
const securityRoutes = require('./routes/security');
app.use('/api/security', securityRoutes);

// Rotas de backup temporariamente desabilitadas para estabilização
// const backupRoutes = require('./routes/backups');
// app.use('/api/backups', backupRoutes);

// Rotas de alertas
const alertRoutes = require('./routes/alerts');
app.use('/api/alerts', alertRoutes);

// Configurar documentação da API (Swagger UI e ReDoc)
setupAPIDocumentation(app);

// Rota de versão do sistema
app.get('/api/version', (req, res) => {
  try {
    const packageJson = require('./package.json');
    const whatsappVersion = require('whatsapp-web.js/package.json');
    
    res.json({
      app: {
        version: packageJson.version,
        name: packageJson.name,
        env: process.env.NODE_ENV || 'development',
        nodeVersion: process.version,
        uptime: process.uptime()
      },
      wa: {
        version: whatsappVersion.version,
        pinnedVersion: process.env.WHATSAPP_PINNED_VERSION || null
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.logError(error, { context: 'version_route' });
    res.status(500).json({ 
      error: 'Erro ao obter informações de versão',
      timestamp: new Date().toISOString()
    });
  }
});

// Servir arquivos estáticos
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/flows.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'flows.html'));
});

app.get('/sequences.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sequences.html'));
});

app.get('/status.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'status.html'));
});

app.get('/leads.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'leads.html'));
});

app.get('/admin.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Silenciar warning do Chrome DevTools em ambientes locais
app.get('/.well-known/appspecific/com.chrome.devtools.json', (req, res) => {
  res.status(204).end();
});

// Servir componentes
app.get('/components/:filename', (req, res) => {
  const filename = req.params.filename;
  const componentPath = path.join(__dirname, 'public', 'components', filename);
  
  if (fs.existsSync(componentPath)) {
    res.sendFile(componentPath);
  } else {
    res.status(404).send('Componente não encontrado');
  }
});

// Servir scripts JS
app.get('/js/:filename', (req, res) => {
  const filename = req.params.filename;
  const jsPath = path.join(__dirname, 'public', 'js', filename);
  
  if (fs.existsSync(jsPath)) {
    res.sendFile(jsPath);
  } else {
    res.status(404).send('Script não encontrado');
  }
});

// Rota para página de conversas
app.get('/conversations', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'conversations.html'));
});

// Rota de teste para admin
app.get('/api/test/admin-conversations', authenticateToken, async (req, res) => {
  try {
    const { db } = require('./database/database');
    const isAdmin = isUserAdmin(req.user);
    
    console.log(`🧪 TESTE: Usuário ${req.user.username} é admin: ${isAdmin}`);
    
    const conversations = await db.all('SELECT * FROM conversations ORDER BY id');
    console.log(`🧪 TESTE: Query retornou ${conversations.length} conversas`);
    
    res.json({
      success: true,
      isAdmin: isAdmin,
      total: conversations.length,
      data: conversations
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Rota removida - usando a rota em routes/messages.js

// Rota de fallback para servir arquivos de mídia (caso express.static não funcione)
app.get('/media/:filename', (req, res) => {
  const filename = req.params.filename;
  const mediaPath = path.join(__dirname, 'public', 'media', filename);
  const fs = require('fs');
  
  console.log('📥 [MEDIA] Requisição para:', filename);
  console.log('📁 [MEDIA] Caminho completo:', mediaPath);
  console.log('✅ [MEDIA] Arquivo existe:', fs.existsSync(mediaPath));
  
  if (fs.existsSync(mediaPath)) {
    const stats = fs.statSync(mediaPath);
    console.log('📊 [MEDIA] Tamanho:', stats.size, 'bytes');
    res.sendFile(mediaPath);
  } else {
    console.error('❌ [MEDIA] Arquivo não encontrado:', mediaPath);
    res.status(404).json({ error: 'Arquivo de mídia não encontrado', path: mediaPath });
  }
});

// Rota para servir arquivos da pasta /arquivos (com subpastas)
app.get('/arquivos/:folder/:filename', (req, res) => {
  const { folder, filename } = req.params;
  const filePath = path.join(__dirname, 'public', 'arquivos', folder, filename);
  
  console.log('📁 Servindo arquivo:', `${folder}/${filename}`);
  
  const fs = require('fs');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    console.log('❌ Arquivo não encontrado:', filePath);
    res.status(404).json({ error: 'Arquivo não encontrado' });
  }
});

// Rota para servir arquivos da raiz da pasta /arquivos
app.get('/arquivos/:filename', (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(__dirname, 'public', 'arquivos', filename);
  
  console.log('📁 Servindo arquivo da raiz:', filename);
  
  const fs = require('fs');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    console.log('❌ Arquivo não encontrado:', filePath);
    res.status(404).json({ error: 'Arquivo não encontrado' });
  }
});

// Rota para buscar mídias já enviadas
app.get('/api/media/gallery', async (req, res) => {
  try {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    const fs = require('fs');
    
    const { limit = 50, offset = 0, type = 'all' } = req.query;
    
    let whereClause = {
      mediaUrl: {
        not: null
      }
    };
    
    if (type !== 'all') {
      whereClause.messageType = type;
    }
    
    const media = await prisma.message.findMany({
      where: whereClause,
      select: {
        id: true,
        mediaUrl: true,
        mediaFilename: true,
        messageType: true,
        mediaSize: true,
        mediaWidth: true,
        mediaHeight: true,
        mediaDurationSec: true,
        createdAt: true,
        content: true
      },
      orderBy: {
        createdAt: 'desc'
      },
      take: parseInt(limit),
      skip: parseInt(offset)
    });
    
    // 🔥 CRÍTICO: Verificar se arquivos existem e atualizar tamanho real
    const mediaDir = path.join(__dirname, 'public', 'media');
    const validMedia = [];
    
    for (const item of media) {
      if (!item.mediaUrl) continue;
      
      // Limpar URL (remover ; codecs=opus se houver)
      let cleanUrl = item.mediaUrl.replace(/; codecs=[^/]*/g, '').trim();
      
      // Extrair nome do arquivo
      let fileName = item.mediaFilename || path.basename(cleanUrl);
      fileName = fileName.replace(/; codecs=[^.]*/g, '').trim();
      
      const filePath = path.join(mediaDir, fileName);
      
      // Verificar se arquivo existe
      let fileSize = item.mediaSize || 0;
      let fileExists = false;
      
      if (fs.existsSync(filePath)) {
        try {
          const stats = fs.statSync(filePath);
          fileSize = stats.size;
          fileExists = true;
        } catch (err) {
          console.error(`⚠️ Erro ao ler arquivo ${fileName}:`, err.message);
        }
      }
      
      // Só incluir mídia se arquivo existir E tiver tamanho > 0
      if (fileExists && fileSize > 0) {
        validMedia.push({
          ...item,
          mediaUrl: cleanUrl,
          mediaFilename: fileName,
          mediaSize: fileSize, // Usar tamanho real do arquivo
          fileExists: true
        });
      } else {
        console.log(`⚠️ Mídia ignorada (arquivo não existe ou está vazio): ${fileName}`);
      }
    }
    
    // Contar total de mídias válidas (apenas com arquivos existentes)
    const totalCount = await prisma.message.count({
      where: {
        ...whereClause,
        // Filtrar apenas mensagens com mediaSize > 0 (pode não ser perfeito, mas ajuda)
        mediaSize: {
          gt: 0
        }
      }
    });
    
    await prisma.$disconnect();
    
    res.json({
      success: true,
      media: validMedia,
      total: totalCount,
      hasMore: (parseInt(offset) + validMedia.length) < totalCount
    });
    
  } catch (error) {
    console.error('❌ Erro ao buscar galeria de mídias:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao buscar galeria de mídias'
    });
  }
});

// Rota para enviar arquivos
app.post('/api/messages/send-file', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    }

    const { conversationId, messageType } = req.body;
    
    if (!conversationId) {
      return res.status(400).json({ error: 'ID da conversa é obrigatório' });
    }

    // Mover arquivo para diretório de mídia
    const fs = require('fs');
    const path = require('path');
    const mediaDir = path.join(__dirname, 'public', 'media');
    
    // Criar diretório se não existir
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    
    // Gerar nome único para o arquivo
    const timestamp = Date.now();
    const randomId = Math.floor(Math.random() * 1000000000);
    const extension = path.extname(req.file.originalname);
    const fileName = `upload_${timestamp}-${randomId}${extension}`;
    const finalPath = path.join(mediaDir, fileName);
    
    // Mover arquivo do diretório temporário para o diretório final
    fs.renameSync(req.file.path, finalPath);
    
    // Processar arquivo com MediaService
    const mediaService = require('./services/mediaService');
    console.log('🔍 [DEBUG] Iniciando processamento de mídia...');
    console.log('🔍 [DEBUG] finalPath:', finalPath);
    console.log('🔍 [DEBUG] fileName:', fileName);
    console.log('🔍 [DEBUG] messageType:', messageType || getFileType(req.file.mimetype));
    
    let mediaInfo;
    try {
      mediaInfo = await mediaService.processMedia(
        finalPath,
        fileName,
        messageType || getFileType(req.file.mimetype),
        `upload_${timestamp}`
      );
      console.log('🔍 [DEBUG] MediaInfo processado:', mediaInfo);
    } catch (mediaError) {
      console.error('❌ Erro ao processar mídia:', mediaError);
      return res.status(500).json({
        success: false,
        message: 'Erro ao processar mídia: ' + mediaError.message
      });
    }

    // Salvar mensagem no banco
    const Message = require('./models/Message');
    const { caption } = req.body;
    
    console.log('🔍 [DEBUG] Caption recebida (raw):', JSON.stringify(caption));
    console.log('🔍 [DEBUG] Caption type:', typeof caption);
    console.log('🔍 [DEBUG] Caption length:', caption ? caption.length : 0);
    console.log('🔍 [DEBUG] MediaInfo:', mediaInfo);
    
    const messageData = {
      conversation_id: conversationId,
      user_id: 1, // Sistema
      message_id: `upload_${Date.now()}`,
      content: caption || '', // Salvar legenda como conteúdo
      message_type: messageType || getFileType(req.file.mimetype),
      is_from_user: true,
      timestamp: new Date(),
      status: 'sent',
      // Novos campos para status
      ack: 1, // ACK_SERVER (1 tracinho)
      wa_message_id: null, // Será preenchido após envio
      media_url: mediaInfo.url,
      media_filename: mediaInfo.fileName,
      media_size: mediaInfo.size,
      media_mime_type: mediaInfo.mimeType,
      media_width: mediaInfo.width,
      media_height: mediaInfo.height,
      media_duration_sec: mediaInfo.durationSec,
      media_thumbnail_url: mediaInfo.thumbnailUrl,
      media_poster_url: mediaInfo.posterUrl
    };
    
    console.log('🔍 [DEBUG] MessageData antes de salvar:', messageData);

    const message = await Message.create(messageData);

    // Enviar via WhatsApp
    try {
      const whatsappService = require('./services/whatsapp');
      const { contactNumber, groupId } = req.body;
    
    console.log('🔍 [DEBUG] req.body completo:', req.body);
    console.log('🔍 [DEBUG] caption extraída:', caption);
      
      // Determinar se é grupo ou contato individual
      const isGroup = groupId && groupId.trim() !== '';
      const targetNumber = isGroup ? groupId : contactNumber;
      
      console.log(`📎 Enviando mídia via WhatsApp: ${mediaInfo.fileName}`);
      console.log(`📝 Legenda: ${caption || 'Sem legenda'}`);
      console.log(`🎯 Destino: ${targetNumber} (${isGroup ? 'grupo' : 'contato'})`);
      
      // Aguardar WhatsApp estar pronto
      await whatsappService.waitForReady(30000);
      
      // Enviar mídia diretamente via WhatsApp (sem criar mensagem duplicada)
      const { MessageMedia } = require('whatsapp-web.js');
      console.log('🔍 [DEBUG] Caminho do arquivo para MessageMedia:', mediaInfo.filePath);
      
      let sentMessage = null;
      
      // Enviar via WhatsAppService.sendMessage (usa fila automaticamente)
      console.log('📤 Enviando mídia via WhatsAppService...');
      
      try {
        const result = await whatsappService.sendMessage({
          userId: 1,
          targetId: targetNumber,
          isGroup: isGroup,
          content: caption || '',
          messageType: 'image', // ou video/document conforme o tipo
          caption: caption,
          filePath: mediaInfo.filePath,
          skipDatabaseSave: true // já salvamos no banco acima
        });
        
        console.log('✅ Mídia enviada com sucesso via fila:', result);
        sentMessage = result;
        
        // Atualizar wa_message_id se disponível
        if (result && result.message && result.message.wa_message_id) {
          const { PrismaClient } = require('@prisma/client');
          const prisma = new PrismaClient();
          
          await prisma.message.update({
            where: { id: message.id },
            data: {
              waMessageId: result.message.wa_message_id,
              ack: result.message.ack || 1
            }
          });
        }
      } catch (sendError) {
        console.error('❌ Erro ao enviar mídia:', sendError);
        sentMessage = { id: { _serialized: 'failed_' + Date.now() } };
        
        // Marcar como erro no banco
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        
        await prisma.message.update({
          where: { id: message.id },
          data: {
            status: 'error',
            errorMessage: sendError.message
          }
        });
      }
      
      // Sempre considerar sucesso se chegou até aqui
      if (!sentMessage) {
        console.log('⚠️ Criando mensagem de fallback para garantir que foi salva');
        sentMessage = { id: { _serialized: 'fallback_' + Date.now() } };
      }
      
    } catch (whatsappError) {
      console.error('❌ Erro ao enviar mídia via WhatsApp:', whatsappError);
      // Continuar mesmo se falhar o envio via WhatsApp
    }

    // Emitir via Socket.IO
    if (global.io) {
      // Buscar a conversa para incluir no payload
      const Conversation = require('./models/Conversation');
      const conversation = await Conversation.findById(conversationId);
      if (conversation) {
        const messagePayload = {
          conversation_id: conversation.id,
          conversation: conversation.toJSON(),
          message: message.toJSON(),
          user_id: 1, // Sistema
          timestamp: new Date().toISOString()
        };
        
        global.io.emit('new-message', messagePayload);
        global.io.emit('message-sent', messagePayload);
      } else {
        // Fallback: emitir apenas a mensagem se não encontrar a conversa
        global.io.emit('new-message', message.toJSON());
      }
    }

    res.json({
      success: true,
      messageId: message.id,
      messageType: message.message_type,
      content: message.content,
      mediaUrl: message.media_url,
      thumbnailUrl: message.media_thumbnail_url,
      posterUrl: message.media_poster_url,
      durationSec: message.media_duration_sec
    });

  } catch (error) {
    console.error('❌ Erro ao processar arquivo:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// Função auxiliar para determinar tipo de arquivo
function getFileType(mimeType) {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'document';
}

// Função para marcar mensagens como não lidas
async function markMessagesAsUnread(db, conversationId) {
  try {
    console.log(`🔧 Marcando mensagens como não lidas para conversa ${conversationId}...`);
    
    // Primeiro, verificar quantas mensagens recebidas existem
    const beforeCount = await new Promise((resolve, reject) => {
      db.get('SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND is_from_user = 0', [conversationId], (err, result) => {
        if (err) reject(err);
        else resolve(result ? result.count : 0);
      });
    });
    
    console.log(`📊 Mensagens recebidas antes: ${beforeCount}`);
    
    // Marcar como não lidas
    const result = await new Promise((resolve, reject) => {
      db.run('UPDATE messages SET is_read = 0 WHERE conversation_id = ? AND is_from_user = 0', [conversationId], function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log('✅ Mensagens marcadas como não lidas - Resultado:', result);
    
    // Verificar quantas mensagens foram afetadas
    const afterCount = await new Promise((resolve, reject) => {
      db.get('SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0', [conversationId], (err, result) => {
        if (err) reject(err);
        else resolve(result ? result.count : 0);
      });
    });
    
    console.log(`📊 Mensagens não lidas após atualização: ${afterCount}`);
    
    if (afterCount > 0) {
      console.log('🎉 SUCESSO! Mensagens marcadas como não lidas!');
    } else {
      console.log('⚠️ Nenhuma mensagem foi marcada como não lida');
    }
    
  } catch (error) {
    console.log('❌ Erro ao marcar mensagens como não lidas:', error.message);
  }
}

// Função para marcar mensagens como lidas
async function markMessagesAsRead(db, conversationId) {
  try {
    await db.run('UPDATE messages SET is_read = 1 WHERE conversation_id = ?', [conversationId]);
    console.log('✅ Mensagens marcadas como lidas');
  } catch (error) {
    console.log('ℹ️ Erro ao marcar mensagens como lidas:', error.message);
  }
}

// Função auxiliar para verificar se usuário é admin
function isUserAdmin(user) {
  return user.username === 'diego@larroyd.ind.br' || 
         user.username === 'Admin' || 
         user.username === 'Diego' ||
         user.role === 'admin';
}

// Rota para marcar conversa como lida
app.post('/api/messages/conversations/:id/mark-read', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    console.log('✅ Marcando conversa como lida - ID:', id);
    
    const { db } = require('./database/database');
    
    // Verificar se o usuário é admin ou se a conversa pertence ao usuário
    const isAdmin = isUserAdmin(req.user);
    
    let conversation;
    if (isAdmin) {
      // Admin pode acessar qualquer conversa
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ?', [parseInt(id)], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    } else {
      // Usuário comum só pode acessar suas próprias conversas
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [parseInt(id), req.user.id], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    }
    
    if (!conversation) {
      return res.status(404).json({ error: 'Conversa não encontrada' });
    }

    // 1. Marcar todas as mensagens da conversa como lidas
    await new Promise((resolve, reject) => {
      db.run('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND is_from_user = 0', [parseInt(id)], function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log('✅ Mensagens individuais marcadas como lidas');
    
    // 2. Calcular contador real de mensagens não lidas
    const actualUnreadCount = await new Promise((resolve, reject) => {
      db.get('SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0', [parseInt(id)], (err, result) => {
        if (err) reject(err);
        else resolve(result ? result.count : 0);
      });
    });
    
    console.log(`📊 Mensagens não lidas reais: ${actualUnreadCount}`);
    
    // 3. Atualizar contador de não lidas e flag marked_unread na conversa
    await new Promise((resolve, reject) => {
      const query = isAdmin ? 
        'UPDATE conversations SET unread_count = ?, marked_unread = 0 WHERE id = ?' :
        'UPDATE conversations SET unread_count = ?, marked_unread = 0 WHERE id = ? AND user_id = ?';
      const params = isAdmin ? [actualUnreadCount, parseInt(id)] : [actualUnreadCount, parseInt(id), req.user.id];
      
      db.run(query, params, function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log(`✅ Conversa marcada como lida (unread_count = ${actualUnreadCount}, marked_unread = 0)`);
    
    // Notificar via WebSocket sobre a mudança de status
    if (global.io) {
      global.io.emit('conversation_read_status', {
        conversationId: parseInt(id),
        isRead: true,
        unread_count: 0
      });
      console.log('📡 Status de leitura enviado via WebSocket');
    }
    
    res.json({ success: true, message: 'Conversa marcada como lida' });
  } catch (error) {
    console.error('❌ Erro ao marcar como lida:', error);
    res.status(500).json({ error: 'Erro interno do servidor', details: error.message });
  }
});

// Rota para marcar mensagem individual como lida
app.post('/api/messages/:messageId/mark-read', authenticateToken, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { db } = require('./database/database');
    
    console.log('👁️ Marcando mensagem individual como lida:', messageId);
    
    // Marcar mensagem como lida
    const result = await new Promise((resolve, reject) => {
      db.run('UPDATE messages SET is_read = 1 WHERE id = ?', [parseInt(messageId)], function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    if (result.changes > 0) {
      console.log('✅ Mensagem individual marcada como lida:', messageId);
      
      // Buscar conversa da mensagem para atualizar contador
      const message = await new Promise((resolve, reject) => {
        db.get('SELECT conversation_id FROM messages WHERE id = ?', [parseInt(messageId)], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
      
      if (message) {
        // Recalcular contador de não lidas da conversa
        const unreadCount = await new Promise((resolve, reject) => {
          db.get('SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0', [message.conversation_id], (err, result) => {
            if (err) reject(err);
            else resolve(result ? result.count : 0);
          });
        });
        
        // Atualizar contador na conversa
        await new Promise((resolve, reject) => {
          db.run('UPDATE conversations SET unread_count = ? WHERE id = ?', [unreadCount, message.conversation_id], (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        
        console.log(`📊 Contador atualizado para conversa ${message.conversation_id}: ${unreadCount} não lidas`);
        
        // Emitir WebSocket para atualizar frontend
        if (global.io) {
          global.io.emit('message-read-updated', {
            messageId: parseInt(messageId),
            conversationId: message.conversation_id,
            unreadCount: unreadCount
          });
        }
      }
      
      res.json({ success: true, message: 'Mensagem marcada como lida' });
    } else {
      res.json({ success: false, message: 'Mensagem não encontrada ou já lida' });
    }
  } catch (error) {
    console.error('❌ Erro ao marcar mensagem como lida:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// Rota para marcar conversa como não lida
app.post('/api/messages/conversations/:id/mark-unread', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    console.log('🔴 Marcando conversa como não lida - ID:', id);
    
    const { db } = require('./database/database');
    
    // Verificar se o usuário é admin ou se a conversa pertence ao usuário
    const isAdmin = isUserAdmin(req.user);
    
    let conversation;
    if (isAdmin) {
      conversation = await db.get('SELECT * FROM conversations WHERE id = ?', [parseInt(id)]);
    } else {
      conversation = await db.get('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [parseInt(id), req.user.id]);
    }
    
    if (!conversation) {
      console.log('❌ Conversa não encontrada:', id);
      return res.status(404).json({ error: 'Conversa não encontrada' });
    }
    
    console.log('✅ Conversa encontrada:', conversation);
    
    // 1. Calcular contador real de mensagens não lidas
    const actualUnreadCount = await new Promise((resolve, reject) => {
      db.get('SELECT COUNT(*) as count FROM messages WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0', [parseInt(id)], (err, result) => {
        if (err) reject(err);
        else resolve(result ? result.count : 0);
      });
    });
    
    // 2. Se não há mensagens não lidas, forçar pelo menos 1 para mostrar como "não lida"
    const unreadCount = Math.max(actualUnreadCount, 1);
    
    console.log(`📊 Mensagens não lidas reais: ${actualUnreadCount}, forçando: ${unreadCount}`);
    
    // 3. Marcar conversa como não lida
    await new Promise((resolve, reject) => {
      const query = isAdmin ? 
        'UPDATE conversations SET unread_count = ?, marked_unread = 1 WHERE id = ?' :
        'UPDATE conversations SET unread_count = ?, marked_unread = 1 WHERE id = ? AND user_id = ?';
      const params = isAdmin ? [unreadCount, parseInt(id)] : [unreadCount, parseInt(id), req.user.id];
      
      db.run(query, params, function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log(`🔴 Conversa marcada como não lida (unread_count = ${unreadCount}, marked_unread = 1)`);
    
    res.json({ success: true, message: 'Conversa marcada como não lida' });
  } catch (error) {
    console.error('❌ Erro ao marcar como não lida:', error);
    res.status(500).json({ error: 'Erro interno do servidor', details: error.message });
  }
});

// Rota para fixar conversa
app.post('/api/messages/conversations/:id/pin', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { db } = require('./database/database');
    
    console.log('📌 Fixando conversa - ID:', id);
    
    // Verificar se o usuário é admin ou se a conversa pertence ao usuário
    const isAdmin = isUserAdmin(req.user);
    console.log(`🔍 PIN: Usuário ${req.user.username} (ID: ${req.user.id}, role: ${req.user.role}) é admin: ${isAdmin}`);
    
    let conversation;
    if (isAdmin) {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ?', [parseInt(id)], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    } else {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [parseInt(id), req.user.id], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    }
    
    if (!conversation) {
      return res.status(404).json({ error: 'Conversa não encontrada' });
    }
    
    // Fixar conversa
    await new Promise((resolve, reject) => {
      const query = isAdmin ? 
        'UPDATE conversations SET pinned = 1 WHERE id = ?' :
        'UPDATE conversations SET pinned = 1 WHERE id = ? AND user_id = ?';
      const params = isAdmin ? [parseInt(id)] : [parseInt(id), req.user.id];
      
      db.run(query, params, function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log('📌 Conversa fixada (pinned = 1)');
    
    res.json({ success: true, message: 'Conversa fixada com sucesso' });
  } catch (error) {
    console.error('❌ Erro ao fixar conversa:', error);
    res.status(500).json({ error: 'Erro interno do servidor', details: error.message });
  }
});

// Rota para desfixar conversa
app.post('/api/messages/conversations/:id/unpin', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { db } = require('./database/database');
    
    console.log('📌 Desfixando conversa - ID:', id);
    
    // Verificar se o usuário é admin ou se a conversa pertence ao usuário
    const isAdmin = isUserAdmin(req.user);
    console.log(`🔍 UNPIN: Usuário ${req.user.username} (ID: ${req.user.id}, role: ${req.user.role}) é admin: ${isAdmin}`);
    
    let conversation;
    if (isAdmin) {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ?', [parseInt(id)], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    } else {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [parseInt(id), req.user.id], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    }
    
    if (!conversation) {
      return res.status(404).json({ error: 'Conversa não encontrada' });
    }
    
    // Desfixar conversa
    await new Promise((resolve, reject) => {
      const query = isAdmin ? 
        'UPDATE conversations SET pinned = 0 WHERE id = ?' :
        'UPDATE conversations SET pinned = 0 WHERE id = ? AND user_id = ?';
      const params = isAdmin ? [parseInt(id)] : [parseInt(id), req.user.id];
      
      db.run(query, params, function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes });
      });
    });
    
    console.log('📌 Conversa desfixada (pinned = 0)');
    
    res.json({ success: true, message: 'Conversa desfixada com sucesso' });
  } catch (error) {
    console.error('❌ Erro ao desfixar conversa:', error);
    res.status(500).json({ error: 'Erro interno do servidor', details: error.message });
  }
});

// Rota de teste para simular mensagem recebida
app.post('/api/test/simulate-message', (req, res) => {
  try {
    const { conversationId, content, senderName, senderNumber } = req.body;
    
    if (!conversationId || !content) {
      return res.status(400).json({
        success: false,
        message: 'conversationId e content são obrigatórios'
      });
    }
    
    // Simular dados de mensagem
    const messageData = {
      id: Date.now(),
      conversation_id: parseInt(conversationId),
      content: content,
      message_type: 'text',
      is_from_user: false,
      sender_name: senderName || 'Teste',
      sender_number: senderNumber || '5511999999999',
      timestamp: new Date(),
      status: 'received'
    };
    
    // Simular dados de conversa
    const conversationData = {
      id: parseInt(conversationId),
      contact_name: senderName || 'Teste',
      contact_number: senderNumber || '5511999999999',
      last_message: content,
      last_message_time: new Date(),
      unread_count: 1,
      updated_at: new Date()
    };
    
    // Emitir via WebSocket
    if (global.io) {
      const messagePayload = {
        conversation_id: parseInt(conversationId),
        conversation: conversationData,
        message: messageData,
        user_id: 1,
        timestamp: new Date().toISOString()
      };
      
      // Emitir IMEDIATAMENTE para todos os usuários conectados
      global.io.emit('new-message', messagePayload);
      global.io.emit('message-received', messagePayload);
      global.io.emit('instant-message', messagePayload);
      
      // Emitir evento para atualizar lista de conversas
      global.io.emit('conversation-updated', {
        conversation: conversationData,
        message: messageData,
        timestamp: new Date().toISOString()
      });
      
      console.log(`⚡ MENSAGEM SIMULADA EMITIDA: ${content}`);
    }
    
    res.json({
      success: true,
      message: 'Mensagem simulada enviada via WebSocket',
      data: messageData
    });
    
  } catch (error) {
    console.error('❌ Erro ao simular mensagem:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// Rota para definir etiquetas da conversa (múltiplas)
app.post('/api/messages/conversations/:id/set-labels', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { labels } = req.body; // Array de etiquetas
    const { db } = require('./database/database');
    
    // Converter array para JSON string
    const labelsJson = labels && labels.length > 0 ? JSON.stringify(labels) : null;
    
    // Verificar se o usuário é admin ou se a conversa pertence ao usuário
    const isAdmin = isUserAdmin(req.user);
    
    let conversation;
    if (isAdmin) {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ?', [parseInt(id)], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    } else {
      conversation = await new Promise((resolve, reject) => {
        db.get('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [parseInt(id), req.user.id], (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      });
    }
    
    if (!conversation) {
      return res.status(404).json({ error: 'Conversa não encontrada' });
    }

    if (isAdmin) {
      await db.run('UPDATE conversations SET labels = ? WHERE id = ?', [labelsJson, id]);
    } else {
      await db.run('UPDATE conversations SET labels = ? WHERE id = ? AND user_id = ?', [labelsJson, id, req.user.id]);
    }
    
    console.log(`🏷️ Etiquetas aplicadas na conversa ${id}:`, labels);
    
    // Notificar via WebSocket sobre a atualização das etiquetas
    if (global.io) {
      global.io.emit('conversation-labels-updated', {
        conversationId: parseInt(id),
        labels: labels || []
      });
      console.log('📡 Etiquetas atualizadas enviadas via WebSocket');
    }
    
    res.json({ success: true, message: 'Etiquetas aplicadas com sucesso' });
  } catch (error) {
    console.error('Erro ao aplicar etiquetas:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
});

// Socket.io para comunicação em tempo real
io.on('connection', (socket) => {
  console.log(`Usuário conectado: ${socket.id}`, {
    socketId: socket.id,
    clientIp: socket.handshake.address,
  });
  
  // Registrar métricas de WebSocket
  const { recordWebSocketConnection, updateWebSocketActiveConnections } = require('./services/metricsService');
  recordWebSocketConnection('connect');
  updateWebSocketActiveConnections(io.engine.clientsCount);
  
  socket.on('join-user', (userId) => {
    socket.join(`user-${userId}`);
    console.log(`Usuário ${userId} entrou na sala`, {
      socketId: socket.id,
      userId,
      room: `user-${userId}`,
    });
  });
  
  socket.on('disconnect', (reason) => {
    console.log(`Usuário desconectado: ${socket.id} - ${reason}`, {
      socketId: socket.id,
      reason,
    });
    
    // Registrar métricas de WebSocket
    recordWebSocketConnection('disconnect');
    updateWebSocketActiveConnections(io.engine.clientsCount);
  });
});

// Tornar io disponível globalmente
global.io = io;

// Inicializar Redis
const redisClient = require('./lib/redis');

// Inicializar Serviço de Métricas
const metricsService = require('./services/metricsService');

// Inicializar WhatsApp Service
const whatsappService = require('./services/whatsapp');
const { forceSyncNow } = require('./services/whatsapp');
const whatsappMonitor = require('./services/whatsapp-monitor');

// Inicializar Gerenciador de Processos WhatsApp
const WAProcessManager = require('./services/wa-process-manager');

// Inicializar Sincronização Automática
const { ScheduledSync } = require('./scripts/scheduled-sync');

// Monitor desabilitado para máxima velocidade
// whatsappMonitor.start();

// Endpoint para forçar sincronização manual
app.post('/api/whatsapp/sync', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('🔄 Endpoint de sincronização manual chamado por:', req.user.username);
    const result = await forceSyncNow();
    res.json({
      success: true,
      message: 'Sincronização iniciada',
      ...result
    });
  } catch (error) {
    console.error('❌ Erro ao forçar sincronização:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao executar sincronização',
      error: error.message
    });
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, async () => {
  console.log(`🚀 Servidor iniciado na porta ${PORT} (${process.env.NODE_ENV || 'development'})`);
  
  // Inicializar Serviço de Métricas
  try {
    metricsService.initialize();
    console.log('✅ Serviço de métricas inicializado');
  } catch (error) {
    console.error('❌ Erro ao inicializar métricas:', error);
  }
  
  // Inicializar Redis
  try {
    const redisConnected = await redisClient.connect();
    if (redisConnected) {
      console.log('✅ Redis conectado com sucesso');
    } else {
      console.warn('⚠️ Redis não conectado - usando fallback local');
    }
  } catch (error) {
    console.error('❌ Erro ao conectar Redis:', error);
  }
  
  // Inicializar WhatsApp Service (modo antigo por enquanto)
  try {
    await whatsappService.initialize();
    console.log('✅ WhatsApp inicializado com sucesso');
  } catch (error) {
    console.error('❌ Erro ao inicializar WhatsApp:', error.message);
  }
  
  // Desabilitado temporariamente para evitar erros de logger
  /*
  // Inicializar Gerenciador de Processos WhatsApp
  try {
    global.waProcessManager = new WAProcessManager();
    logger.info('✅ Gerenciador de processos WhatsApp inicializado');
    
    // Iniciar instância principal se habilitado
    if (process.env.ENABLE_MAIN_INSTANCE !== 'false') {
      await global.waProcessManager.startInstance('main');
      logger.info('✅ Instância principal WhatsApp iniciada');
    }
  } catch (error) {
    logger.error('❌ Erro ao inicializar gerenciador de processos:', error);
    
    // Fallback para sistema antigo
    try {
      await whatsappService.initialize();
      logger.logWhatsAppInit('inicializado com sucesso (modo fallback)');
    } catch (fallbackError) {
      logger.logError(fallbackError, { context: 'whatsapp_fallback_init' });
    }
  }
  */

  // Inicializar Agendador de Backups
  try {
    const BackupScheduler = require('./services/backupScheduler');
    global.backupScheduler = new BackupScheduler();
    
    // Iniciar agendador de backups se habilitado
    if (process.env.ENABLE_BACKUP_SCHEDULER !== 'false') {
      global.backupScheduler.start();
      console.log('✅ Agendador de backups inicializado');
    } else {
      console.log('ℹ️ Agendador de backups desabilitado');
    }
  } catch (error) {
    console.error('❌ Erro ao inicializar agendador de backups:', error);
  }
  
  // Sincronização automática desabilitada para evitar erros de protocolo
  console.log('⚠️ Sincronização automática desabilitada para estabilidade');
});

