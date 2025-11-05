const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const { SendQueue } = require('./send-queue');
const { isTransient, isFatalError, backoffMs, sleep, isSessionClosedError } = require('./retry');
const { resolveWebVersionCache } = require('./wa-version');
const { dbUtils } = require('../database/database');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const rateLimiter = require('./rate-limiter');
const MessageSyncService = require('./messageSync');
const MessageStatusService = require('./messageStatusService');
const mediaService = require('./mediaService');
const { 
  recordMessageSent, 
  recordMessageFailed, 
  recordRetry, 
  recordDLQ, 
  updateWhatsAppConnection,
  recordMessageRead 
} = require('./metricsService');

// ===== CONNECTION MANAGER DEFINITIVO =====
const MAX_RETRIES = 5;
const BASE_DELAY_MS = 1000;

let WA_STATE = 'initializing'; // 'ready' | 'reconnecting' | 'disconnected' | 'initializing'
let reconnecting = false;
let clientInitLock = Promise.resolve(); // para serializar init/destroy
let clientInstance = null;              // fonte da verdade

// Sistema de readiness robusto
let client = null;                 // ref de módulo usada por ensureReady()
let initInFlight = null;           // singleflight para initialize()
let readyWaiters = new Set();      // aguardando 'ready'
let activeOps = 0;                 // contador de operações ativas
let activeOpsMutex = false;        // mutex para operações

function signalReady(val) { 
  for (const r of readyWaiters) r(val); 
  readyWaiters.clear(); 
}

// Funções de mutex para operações ativas
function startOperation() {
  activeOps++;
  console.log(`🔒 Operação iniciada. Ativas: ${activeOps}`);
}

function endOperation() {
  activeOps = Math.max(0, activeOps - 1);
  console.log(`🔓 Operação finalizada. Ativas: ${activeOps}`);
}

async function waitForActiveOps() {
  while (activeOps > 0) {
    console.log(`⏳ Aguardando ${activeOps} operações ativas...`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

async function ensureReady({ timeoutMs = 30000 } = {}) {
  // Gate estrito: exigir isReady E client E client.sendMessage
  if (client && global.whatsappService?.isReady && client.sendMessage) {
    return true;
  }
  
  return new Promise(resolve => {
    const t = setTimeout(() => { 
      readyWaiters.delete(resolve); 
      resolve(false); 
    }, timeoutMs);
    const w = (val) => { 
      clearTimeout(t); 
      resolve(val); 
    };
    readyWaiters.add(w);
  });
}

// ATENÇÃO: nunca setar userDataDir quando usar LocalAuth
const SESSION_DATA_PATH = process.env.SESSION_DATA_PATH || './.wwebjs_auth'; // volume persistente
const PUPPETEER_EXECUTABLE = process.env.PUPPETEER_EXECUTABLE_PATH || undefined; // deixe undefined se não precisar

// Fila global de envio
if (!global.whatsappSendQueue) {
  global.whatsappSendQueue = new SendQueue({ label: 'whatsapp-default' });
}

// sleep importado do módulo retry.js

// Funções de saúde do client
// isSessionClosedError importado do módulo retry.js

async function isClientHealthy(cli) {
  try {
    const st = await cli.getState();        // 'CONNECTED'|'PAIRING'|'TIMEOUT' etc.
    return st === 'CONNECTED';
  } catch (e) {
    return false; // se a página está fechada, cai aqui
  }
}

// isSessionClosedError importado do módulo retry.js

// checagem **real** de saúde do cliente
async function isClientHealthy(cli) {
  try {
    if (!cli) return false;

    // browser e page internos do whatsapp-web.js
    const browser = cli.pupBrowser;
    const page = cli.pupPage;

    if (!browser || !browser.isConnected()) return false;
    if (!page || page.isClosed()) return false;

    // getState falha se contexto morreu
    const st = await cli.getState().catch(() => null); // CONNECTED | OPENING | TIMEOUT | ...
    if (!st || st === 'TIMEOUT') return false;

    // Verificar se os métodos essenciais estão disponíveis
    if (!cli.sendMessage || typeof cli.sendMessage !== 'function') return false;
    
    // Verificar se o cliente tem info (está autenticado)
    if (!cli.info) return false;

    return true;
  } catch {
    return false;
  }
}

// Função para sincronizar todas as conversas e mensagens após reconexão
async function syncAllConversationsAndMessages(client) {
  try {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    
    console.log('📥 Buscando todas as conversas do WhatsApp...');
    const chats = await client.getChats();
    console.log(`📊 Encontradas ${chats.length} conversas no WhatsApp`);
    
    let syncedConversations = 0;
    let syncedMessages = 0;
    let skippedMessages = 0;
    
    // Sincronizar cada conversa
    for (const chat of chats) {
      try {
        const isGroup = chat.isGroup;
        let contactNumber = null;
        let contactName = null;
        let groupId = null;
        
        if (isGroup) {
          groupId = chat.id._serialized;
          contactName = chat.name || 'Grupo sem nome';
        } else {
          contactNumber = chat.id._serialized.replace('@c.us', '');
          contactName = chat.name || contactNumber;
        }
        
        // Buscar ou criar conversa no banco usando upsert para evitar duplicatas
        let conversation;
        if (isGroup) {
          // Para grupos, buscar por groupId (não é unique, então usar findFirst)
          conversation = await prisma.conversation.findFirst({
            where: { groupId: groupId }
          });
          
          if (!conversation) {
            // Criar nova conversa de grupo
            conversation = await prisma.conversation.create({
              data: {
                contactName: contactName,
                groupId: groupId,
                conversationType: 'GROUP',
                userId: 1,
                lastMessage: '',
                lastMessageTime: new Date(),
                unreadCount: 0
              }
            });
            console.log(`✅ Nova conversa de grupo criada: ${contactName} (ID: ${conversation.id})`);
            syncedConversations++;
          } else {
            // Atualizar nome do grupo se mudou
            if (conversation.contactName !== contactName) {
              conversation = await prisma.conversation.update({
                where: { id: conversation.id },
                data: { 
                  contactName: contactName,
                  updatedAt: new Date()
                }
              });
              console.log(`🔄 Nome do grupo atualizado: ${contactName} (ID: ${conversation.id})`);
            } else {
              console.log(`✓ Grupo já existe: ${contactName} (ID: ${conversation.id})`);
            }
          }
        } else {
          // Para conversas individuais, usar contactNumber como chave única
          // Mas o schema tem @@unique([contactNumber]), então precisamos usar findFirst + create/update
          conversation = await prisma.conversation.findFirst({
            where: { 
              contactNumber: contactNumber 
            }
          });
          
          if (!conversation) {
            // Criar nova conversa
            conversation = await prisma.conversation.create({
              data: {
                contactNumber: contactNumber,
                contactName: contactName,
                conversationType: 'INDIVIDUAL',
                userId: 1,
                lastMessage: '',
                lastMessageTime: new Date(),
                unreadCount: 0
              }
            });
            console.log(`✅ Nova conversa criada: ${contactName} (ID: ${conversation.id})`);
            syncedConversations++;
          } else {
            // Atualizar nome da conversa se mudou
            if (conversation.contactName !== contactName) {
              conversation = await prisma.conversation.update({
                where: { id: conversation.id },
                data: { 
                  contactName: contactName,
                  updatedAt: new Date()
                }
              });
              console.log(`🔄 Nome da conversa atualizado: ${contactName} (ID: ${conversation.id})`);
            } else {
              console.log(`✓ Conversa já existe: ${contactName} (ID: ${conversation.id})`);
            }
          }
        }
        
        // Buscar mensagens recentes (últimas 100 mensagens)
        console.log(`📨 Buscando mensagens da conversa: ${contactName} (ID: ${conversation.id})...`);
        const messages = await chat.fetchMessages({ limit: 100 });
        console.log(`📬 Encontradas ${messages.length} mensagens para ${contactName}`);
        
        let newMessagesCount = 0; // Contador de novas mensagens para esta conversa
        
        // Sincronizar mensagens (apenas as que não existem) - incluindo enviadas e recebidas
        for (const message of messages) {
          try {
            const messageId = message.id._serialized;
            const isFromMe = message.fromMe === true;
            
            // Verificar se mensagem já existe
            const existingMessage = await prisma.message.findFirst({
              where: { messageId: messageId }
            });
            
            if (existingMessage) {
              skippedMessages++;
              continue; // Mensagem já existe, pular
            }
            
            // Extrair informações do remetente
            let senderNumber = null;
            let senderName = null;
            
            if (isFromMe) {
              // Mensagem enviada por nós - usar informações do nosso próprio número
              try {
                const clientInfo = await client.info;
                senderNumber = clientInfo.wid.user || null;
                senderName = clientInfo.pushname || 'Você';
              } catch (e) {
                // Fallback se não conseguir obter info do cliente
                senderName = 'Você';
              }
            } else {
              // Mensagem recebida
              if (isGroup) {
                const contact = await message.getContact();
                senderNumber = contact.id._serialized.replace('@c.us', '');
                senderName = contact.pushname || contact.name || senderNumber;
              } else {
                senderNumber = contactNumber;
                senderName = contactName;
              }
            }
            
            // Preparar dados da mensagem
            const content = message.body || '';
            const timestamp = new Date(message.timestamp * 1000);
            
            // Truncar conteúdo se muito longo
            const truncatedContent = content.length > 5000 ? content.substring(0, 5000) : content;
            
            // Determinar status da mensagem
            let messageStatus = 'DELIVERED';
            if (isFromMe) {
              // Para mensagens enviadas, tentar determinar status real
              if (message.ack === 3) {
                messageStatus = 'READ';
              } else if (message.ack === 2 || message.ack === 1) {
                messageStatus = 'DELIVERED';
              } else {
                messageStatus = 'SENT';
              }
            }
            
            // Criar mensagem no banco
            await prisma.message.create({
              data: {
                conversationId: conversation.id,
                userId: 1,
                messageId: messageId,
                content: truncatedContent,
                messageType: message.type.toUpperCase(),
                isFromUser: isFromMe, // true se enviada por nós, false se recebida
                senderNumber: senderNumber ? senderNumber.substring(0, 20) : null,
                senderName: senderName ? senderName.substring(0, 100) : null,
                status: messageStatus,
                timestamp: timestamp
              }
            });
            
            syncedMessages++;
            newMessagesCount++;
            
            // Log a cada 10 mensagens para não encher o console
            if (newMessagesCount % 10 === 0) {
              console.log(`  ✓ ${newMessagesCount} mensagens novas sincronizadas para ${contactName} (conversa ID: ${conversation.id})`);
            }
            
          } catch (msgError) {
            console.error(`❌ Erro ao sincronizar mensagem ${message.id._serialized}:`, msgError.message);
            // Continuar com a próxima mensagem
          }
        }
        
        // Atualizar última mensagem da conversa (usar a mensagem mais recente por timestamp)
        if (messages.length > 0) {
          // Ordenar mensagens por timestamp (mais recente primeiro)
          const sortedMessages = messages.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          const lastMessage = sortedMessages[0]; // Pegar a mais recente
          const lastMessageContent = lastMessage.body || '[sem conteúdo]';
          const lastMessageTime = new Date(lastMessage.timestamp * 1000);
          
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessage: lastMessageContent.length > 500 ? lastMessageContent.substring(0, 500) : lastMessageContent,
              lastMessageTime: lastMessageTime,
              updatedAt: new Date()
            }
          });
          
          console.log(`✅ Conversa ${contactName} (ID: ${conversation.id}) sincronizada - ${newMessagesCount} mensagens novas adicionadas`);
        }
        
      } catch (chatError) {
        console.error(`❌ Erro ao sincronizar conversa ${chat.id._serialized}:`, chatError.message);
        // Continuar com a próxima conversa
      }
    }
    
    console.log(`✅ Sincronização completa finalizada!`);
    console.log(`📊 Conversas sincronizadas: ${syncedConversations}`);
    console.log(`📨 Mensagens sincronizadas: ${syncedMessages}`);
    console.log(`⏭️ Mensagens já existentes (ignoradas): ${skippedMessages}`);
    
    await prisma.$disconnect();
    
  } catch (error) {
    console.error('❌ Erro na sincronização completa:', error);
    throw error;
  }
}

// cria um NOVO client e espera 'ready' OU QR (para saber que subiu)
async function createAndInitializeClient() {
  // Resolver versão do WhatsApp Web
  const webVersionCache = await resolveWebVersionCache();
  console.log('🔧 WebVersionCache:', webVersionCache ? 'configurado' : 'desabilitado');
  
  const newClient = new Client({
    authStrategy: new LocalAuth({ dataPath: SESSION_DATA_PATH, clientId: 'main' }),
    puppeteer: {
      executablePath: PUPPETEER_EXECUTABLE, // undefined = usa chromium gerenciado
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-zygote',
        '--window-size=1280,720'
      ]
    },
    ...(webVersionCache ? { webVersionCache } : {}) // aplica se disponível
  });

  WA_STATE = 'initializing';

  // eventos mínimos
         newClient.on('ready', () => {
           console.log('🎉 EVENTO READY DISPARADO!');
           WA_STATE = 'ready';
           console.log('✅ [WAPP] ready');
           console.log('📱 Número do WhatsApp:', newClient.info?.wid?.user || 'N/A');
           
           // Atualizar métrica de conexão
           updateWhatsAppConnection(true);
           
           // Promove o client para todos os consumidores
           client = newClient;                     // <-- var de módulo usada por ensureReady()
           if (global.whatsappService) {
             global.whatsappService.client = newClient;
             global.whatsappService.isConnected = true;
             global.whatsappService.isReady = true;
             global.whatsappService.phoneNumber = newClient.info?.wid?.user || null;
           }
           
           // Cooldown de estabilização antes de permitir envios
           console.log('⏳ Aguardando 400ms para estabilização...');
           setTimeout(() => {
             signalReady(true);                      // agora sim, cliente realmente pronto
             console.log('✅ Cliente estabilizado e pronto para envios');
           }, 400);
    
    // Emitir status de pronto via Socket.IO
    if (global.io) {
      global.io.emit('whatsapp-status', { 
        connected: true, 
        ready: true, 
        state: 'ready',
        phoneNumber: newClient.info?.wid?.user || 'N/A'
      });
    }
    
    console.log('📡 Configurando listeners de mensagens para máximo desempenho...');
    
    // Remover listeners existentes para evitar duplicação
    newClient.removeAllListeners('message');
    newClient.removeAllListeners('message_create');
    
    // ⚡ LISTENER ULTRA-RÁPIDO: message_create dispara INSTANTANEAMENTE quando mensagem é criada
    // Este é mais rápido que 'message' pois dispara antes mesmo da mensagem ser totalmente processada
    newClient.on('message_create', async (message) => {
      try {
        const isFromMe = message.fromMe === true;
        
        // Processar apenas mensagens recebidas aqui (para instantâneo)
        // Mensagens enviadas são processadas no evento 'message' normal
        if (!isFromMe) {
          console.log('⚡ MESSAGE_CREATE: Mensagem recebida INSTANTANEAMENTE:', message.body?.substring(0, 50));
          
          // Processar e emitir IMEDIATAMENTE via WebSocket (sem esperar banco)
          await processMessageRealtimeInstant(message);
        }
      } catch (e) {
        console.error('❌ Erro no message_create:', e.message);
      }
    });
    
    // LISTENER PRINCIPAL: message - SEMPRE processa TODAS as mensagens (sem pular nenhuma)
    newClient.on('message', async (message) => {
      try {
        const isFromMe = message.fromMe === true || message.fromMe === 1;
        
        // Log detalhado para debug
        console.log(`\n🔥🔥🔥 NOVA MENSAGEM DETECTADA: ${isFromMe ? 'ENVIADA' : 'RECEBIDA'}`);
        console.log(`📝 Conteúdo:`, message.body?.substring(0, 100) || '[Mídia]');
        console.log(`📝 Tipo:`, message.type || 'text');
        console.log(`📝 HasMedia:`, message.hasMedia || false);
        console.log(`📝 From:`, message.from);
        console.log(`📝 To:`, message.to);
        console.log(`📝 global.io disponível:`, !!global.io);
        
        // SEMPRE processar - remover lógica de _processed que pode bloquear
        if (!isFromMe) {
          // MENSAGEM RECEBIDA
          console.log('⚡⚡⚡ Processando mensagem RECEBIDA...');
          // Processar instantaneamente primeiro
          await processMessageRealtimeInstant(message);
          
          // Processar completo em background (não bloqueia)
          setImmediate(async () => {
            try {
              await processMessageRealtime(message);
              if (global.whatsappService?.handleIncomingMessage) {
                await global.whatsappService.handleIncomingMessage(message);
              }
            } catch (e) {
              console.error('❌ Erro no processamento completo:', e.message);
            }
          });
        } else {
          // MENSAGEM ENVIADA
          console.log('📤📤📤 Processando mensagem ENVIADA...');
          await processMessageRealtime(message);
          await processSentMessage(message);
        }
        
        console.log('✅✅✅ Mensagem processada completamente!\n');
      } catch (e) {
        console.error('❌❌❌ Erro crítico ao processar mensagem:', e.message);
        console.error('Stack:', e.stack);
      }
    });
    
    console.log('✅ Listeners de mensagens configurados (message_create + message)');
    
             // Inicializar MessageSyncService no READY (SEM sincronização constante)
             if (global.whatsappService) {
               global.whatsappService.client = newClient;
               if (!global.whatsappService.messageSync) {
                 const MessageSyncService = require('./messageSync');
                 global.whatsappService.messageSync = new MessageSyncService(newClient);
               }
               
               console.log('✅ MessageSyncService inicializado');
               }
               
             // SINCRONIZAÇÃO COMPLETA APÓS RECONEXÃO (com delay para garantir estabilidade)
             console.log('⏳ Agendando sincronização completa em 5 segundos...');
               setTimeout(() => {
               console.log('🔄 Iniciando sincronização completa de conversas e mensagens...');
               syncAllConversationsAndMessages(newClient).then(() => {
                 console.log('✅ Sincronização completa finalizada com sucesso!');
               }).catch(err => {
                 console.error('❌ Erro na sincronização completa:', err.message);
                 console.error('❌ Stack trace:', err.stack);
               });
             }, 5000); // Aguardar 5 segundos para garantir estabilidade completa
  });
  newClient.on('disconnected', (reason) => {
    WA_STATE = 'disconnected';
    signalReady(false);
    
    // Atualizar métrica de conexão
    updateWhatsAppConnection(false);
    
    console.log('❌ [WAPP] disconnected:', reason);
  });
  
  newClient.on('auth_failure', () => {
    signalReady(false);
    console.log('❌ [WAPP] auth_failure');
  });
  newClient.on('change_state', st => {
    console.log('ℹ️ [WAPP] change_state:', st);
    if (st === 'UNPAIRED' || st === 'UNPAIRED_IDLE') {
      console.log('📱 Cliente não pareado, aguardando QR code...');
    }
  });

  // Adicionar todos os event listeners necessários
  newClient.on('qr', async (qr) => {
    console.log('🎉 EVENTO QR DISPARADO!');
    console.log('📱 QR Code gerado. Escaneie com seu WhatsApp:');
    console.log('QR Code:', qr);
    
    // Gerar QR code visual no terminal usando qrcode-terminal
    try {
      console.log('\n' + '='.repeat(50));
      console.log('📱 QR CODE PARA WHATSAPP:');
      console.log('='.repeat(50));
      qrcode.generate(qr, { small: true });
      console.log('='.repeat(50));
      console.log('📱 Escaneie o QR code acima com seu WhatsApp');
      console.log('='.repeat(50) + '\n');
    } catch (error) {
      console.log('❌ Erro ao gerar QR code visual:', error.message);
      console.log('QR Code (texto):', qr);
    }
    
    // Atualizar QR code no serviço
    if (global.whatsappService) {
      global.whatsappService.qrCode = qr;
    }
    
    // Emitir QR code via Socket.IO
    if (global.io) {
      try {
        const qrImageDataURL = await QRCode.toDataURL(qr, {
          width: 300,
          margin: 2,
          color: {
            dark: '#000000',
            light: '#FFFFFF'
          }
        });
        console.log('📤 Enviando QR code para frontend via WebSocket...');
        global.io.emit('whatsapp-qr', { qr: qrImageDataURL });
        global.io.emit('whatsapp-status', { 
          connected: false, 
          ready: false,
          state: 'qr_needed',
          qrCode: qrImageDataURL
        });
      } catch (error) {
        console.error('❌ Erro ao gerar QR Code:', error.message);
        global.io.emit('whatsapp-qr', { qr: qr, isText: true });
        global.io.emit('whatsapp-status', { 
          connected: false, 
          ready: false,
          state: 'qr_needed',
          qrCode: qr
        });
      }
    }
  });

  newClient.on('authenticated', () => {
    console.log('🎉 EVENTO AUTHENTICATED DISPARADO!');
    console.log('🔐 WhatsApp autenticado com sucesso!');
    console.log('📱 Sessão salva encontrada, não precisa de QR code');
  });

  newClient.on('auth_failure', (msg) => {
    console.error('❌ Falha na autenticação WhatsApp:', msg);
    if (global.io) {
      global.io.emit('whatsapp-status', { 
        connected: false, 
        error: 'Falha na autenticação' 
      });
    }
  });


  // 🔥 FUNÇÃO ROBUSTA: Download de mídia com retry automático
  async function downloadMediaWithRetry(message, messageId, messageType, messageFrom, maxRetries = 3) {
    let lastError = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`📥 [DOWNLOAD] Tentativa ${attempt}/${maxRetries} - Mensagem: ${messageId}`);
        console.log(`📥 [DOWNLOAD] Tipo: ${messageType}, hasMedia: ${message?.hasMedia || 'N/A'}`);
        
        // Se a mensagem expirou, tentar buscar novamente do chat
        let messageToDownload = message;
        if (!messageToDownload || !messageToDownload.hasMedia) {
          console.log(`⚠️ [DOWNLOAD] Mensagem expirada ou inválida, buscando do chat...`);
          try {
            const client = clientInstance || whatsappService.client;
            if (client && messageId && messageFrom) {
              // Usar o messageFrom que foi passado como parâmetro
              const chatId = messageFrom;
              if (chatId) {
                const chat = await client.getChatById(chatId);
                if (chat) {
                  const messages = await chat.fetchMessages({ limit: 100 });
                  messageToDownload = messages.find(m => m.id._serialized === messageId);
                  if (messageToDownload && messageToDownload.hasMedia) {
                    console.log(`✅ [DOWNLOAD] Mensagem recuperada do chat!`);
                  }
                }
              }
            }
          } catch (recoveryError) {
            console.error(`⚠️ [DOWNLOAD] Erro ao recuperar mensagem:`, recoveryError.message);
          }
        }
        
        if (!messageToDownload || !messageToDownload.hasMedia) {
          throw new Error(`Mensagem não tem mídia ou está inválida`);
        }
        
        // Download da mídia com timeout
        const downloadPromise = messageToDownload.downloadMedia();
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Timeout no download (30s)')), 30000)
        );
        
        const media = await Promise.race([downloadPromise, timeoutPromise]);
        
        if (!media) {
          throw new Error('Media é null após download');
        }
        
        if (!media.mimetype) {
          throw new Error('Media sem mimetype');
        }
        
        if (!media.data) {
          throw new Error('Media sem data');
        }
        
        console.log(`✅ [DOWNLOAD] Media recebida: mimetype=${media.mimetype}, data length=${media.data.length}`);
        
        // Padronizar para public/media (pasta canônica)
        // 🔥 CRÍTICO DOCKER: Usar caminho absoluto se UPLOAD_PATH estiver definido
        let uploadPath = process.env.UPLOAD_PATH;
        if (!uploadPath) {
          // Tentar caminho relativo primeiro
          uploadPath = path.join(__dirname, '..', 'public', 'media');
          // Se não existir, tentar caminho absoluto do Docker
          if (!fs.existsSync(uploadPath)) {
            uploadPath = '/app/public/media';
          }
        }
        
        console.log(`📁 [DOWNLOAD] Caminho de upload: ${uploadPath}`);
        console.log(`📁 [DOWNLOAD] __dirname: ${__dirname}`);
        console.log(`📁 [DOWNLOAD] UPLOAD_PATH env: ${process.env.UPLOAD_PATH || 'NÃO DEFINIDO'}`);
        
        if (!fs.existsSync(uploadPath)) {
          console.log(`📁 [DOWNLOAD] Criando pasta: ${uploadPath}`);
          try {
            fs.mkdirSync(uploadPath, { recursive: true });
            console.log(`✅ [DOWNLOAD] Pasta criada com sucesso!`);
          } catch (mkdirError) {
            console.error(`❌ [DOWNLOAD] Erro ao criar pasta:`, mkdirError);
            throw mkdirError;
          }
        }
        
        // Verificar permissões de escrita
        try {
          const testFile = path.join(uploadPath, `.write_test_${Date.now()}`);
          fs.writeFileSync(testFile, 'test');
          fs.unlinkSync(testFile);
          console.log(`✅ [DOWNLOAD] Permissões de escrita verificadas!`);
        } catch (writeError) {
          console.error(`❌ [DOWNLOAD] SEM PERMISSÃO DE ESCRITA em: ${uploadPath}`);
          console.error(`❌ [DOWNLOAD] Erro:`, writeError.message);
          throw new Error(`Sem permissão de escrita em ${uploadPath}: ${writeError.message}`);
        }
        
        // Extrair extensão limpa (remover codecs, parâmetros, etc.)
        let fileExtension = media.mimetype.split('/')[1] || 'bin';
        fileExtension = fileExtension.split(';')[0].trim();
        fileExtension = fileExtension.split(' ')[0].trim();
        
        // 🔥 CRÍTICO: Normalizar tipo para minúsculas antes de comparar
        let normalizedType = (messageType || '').toLowerCase().trim();
        
        // 🔥 CRÍTICO: Se tipo ainda estiver vazio ou genérico, tentar detectar pela extensão
        if (!normalizedType || normalizedType === 'media' || normalizedType === 'text') {
          // Detectar tipo pela extensão do arquivo
          if (fileExtension.match(/^(jpg|jpeg|png|gif|webp)$/i)) {
            normalizedType = 'image';
          } else if (fileExtension.match(/^(mp4|avi|mov|webm|wmv)$/i)) {
            normalizedType = 'video';
          } else if (fileExtension.match(/^(mp3|wav|ogg|m4a|oga|opus)$/i)) {
            normalizedType = 'audio';
          } else if (fileExtension.match(/^(pdf|doc|docx|txt)$/i)) {
            normalizedType = 'document';
          }
        }
        
        // Usar prefixo baseado no tipo (agora garantidamente correto)
        const prefix = normalizedType === 'image' ? 'image' : 
                      normalizedType === 'video' ? 'video' :
                      normalizedType === 'ptt' || normalizedType === 'audio' || normalizedType === 'voice' ? 'audio' :
                      'media';
        
        const fileName = `${prefix}_${Date.now()}_${messageId.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
        const filePath = path.join(uploadPath, fileName);
        
        console.log(`🔍 [DOWNLOAD] Tipo recebido: "${messageType}"`);
        console.log(`🔍 [DOWNLOAD] Tipo normalizado: "${normalizedType}" -> prefixo: "${prefix}"`);
        console.log(`🔍 [DOWNLOAD] Extensão: "${fileExtension}"`);
        console.log(`🔍 [DOWNLOAD] Nome do arquivo: "${fileName}"`);
        
        console.log(`💾 [DOWNLOAD] Salvando arquivo: ${filePath}`);
        
        // Verificar se pasta existe antes de salvar
        const dirPath = path.dirname(filePath);
        if (!fs.existsSync(dirPath)) {
          console.log(`📁 [DOWNLOAD] Criando diretório: ${dirPath}`);
          fs.mkdirSync(dirPath, { recursive: true });
        }
        
        // Converter base64 para buffer e salvar
        const buffer = Buffer.from(media.data, 'base64');
        if (!buffer || buffer.length === 0) {
          throw new Error('Buffer está vazio após conversão de base64');
        }
        
        console.log(`💾 [DOWNLOAD] Buffer criado, tamanho: ${buffer.length} bytes`);
        fs.writeFileSync(filePath, buffer);
        console.log(`✅ [DOWNLOAD] Arquivo escrito no disco`);
        
        // Verificar se arquivo foi realmente criado
        if (!fs.existsSync(filePath)) {
          throw new Error(`Arquivo não foi criado em: ${filePath}`);
        }
        
        const stats = fs.statSync(filePath);
        if (stats.size === 0) {
          throw new Error('Arquivo foi criado mas está vazio (0 bytes)');
        }
        
        console.log(`✅ [DOWNLOAD] Arquivo salvo com sucesso! Tamanho: ${stats.size} bytes`);
        
        // 🔥 CRÍTICO: Garantir que a URL não tenha ; codecs=opus
        let mediaUrl = `/media/${fileName}`;
        mediaUrl = mediaUrl.replace(/; codecs=[^/]*/g, '').trim();
        
        // Atualizar mensagem no banco com a URL da mídia
        console.log(`💾 [DOWNLOAD] Atualizando URL no banco: ${mediaUrl}`);
        const updateResult = await saveMediaUrlToMessage(messageId, mediaUrl, media);
        
        if (updateResult) {
          console.log(`✅ [DOWNLOAD] URL atualizada no banco com sucesso!`);
          console.log(`📊 [DOWNLOAD] Mensagem ${messageId} atualizada na tentativa ${attempt}`);
          return true; // Sucesso!
        } else {
          throw new Error(`Mensagem não encontrada no banco para atualizar`);
        }
        
      } catch (error) {
        lastError = error;
        console.error(`❌ [DOWNLOAD] Tentativa ${attempt}/${maxRetries} falhou:`, error.message);
        console.error(`❌ [DOWNLOAD] Stack:`, error.stack);
        
        // Se não for a última tentativa, aguardar antes de tentar novamente
        if (attempt < maxRetries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000); // Backoff exponencial (1s, 2s, 4s... max 10s)
          console.log(`⏳ [DOWNLOAD] Aguardando ${delay}ms antes da próxima tentativa...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    
    // Se todas as tentativas falharam
    console.error(`❌ [DOWNLOAD] FALHA TOTAL após ${maxRetries} tentativas para mensagem ${messageId}`);
    console.error(`❌ [DOWNLOAD] Último erro:`, lastError?.message || 'Desconhecido');
    return false;
  }

  // Função para processar mensagens em tempo real (recebidas e enviadas)
  // ⚡ FUNÇÃO ULTRA-RÁPIDA: Processa mensagem e emite via WebSocket INSTANTANEAMENTE
  // sem esperar banco de dados - otimizado para realtime
  async function processMessageRealtimeInstant(message) {
    try {
      const isFromMe = message.fromMe === false; // Sempre recebida aqui
      const chatId = message.from;
      const contactNumber = chatId.replace('@c.us', '').replace('@g.us', '');
      
      // Verificar se é mídia (áudio, imagem, vídeo, etc)
      const hasMedia = message.hasMedia || false;
      // 🔥 CRÍTICO: Garantir que message.type seja extraído corretamente
      let messageType = (message.type || 'text').toLowerCase().trim();
      
      // 🔥 CRÍTICO: Se messageType estiver vazio ou inválido, tentar detectar pelo mimetype
      if (!messageType || messageType === 'text' || messageType === 'media') {
        // Tentar detectar tipo pelo mimetype se disponível
        if (message.hasMedia && message._data && message._data.mimetype) {
          const mimeType = message._data.mimetype.toLowerCase();
          if (mimeType.startsWith('image/')) {
            messageType = 'image';
          } else if (mimeType.startsWith('video/')) {
            messageType = 'video';
          } else if (mimeType.startsWith('audio/') || mimeType.includes('ogg')) {
            messageType = 'audio';
          }
        }
      }
      
      console.log(`🔥🔥🔥 [PROCESS] MÍDIA DETECTADA!`);
      console.log(`🔥 [PROCESS] MessageId: ${message.id._serialized}`);
      console.log(`🔥 [PROCESS] Tipo original: ${message.type}`);
      console.log(`🔥 [PROCESS] Tipo normalizado: ${messageType}`);
      console.log(`🔥 [PROCESS] hasMedia: ${hasMedia}`);
      console.log(`🔥 [PROCESS] From: ${message.from}`);
      
      // Obter conteúdo da mensagem
      let content = message.body || '';
      let mediaUrl = null;
      
      // Se for mídia (especialmente áudio), definir conteúdo apropriado
      if (hasMedia) {
        if (messageType === 'ptt' || messageType === 'audio' || messageType === 'voice') {
          content = '[Áudio]'; // Indicador para áudio
        } else if (messageType === 'image') {
          content = message.body || '[Imagem]';
        } else if (messageType === 'video') {
          content = message.body || '[Vídeo]';
        } else if (messageType === 'document') {
          content = message.body || '[Documento]';
        } else {
          content = message.body || '[Mídia]';
        }
        
        // 🔥 CORREÇÃO CRÍTICA: Baixar mídia com retry e tratamento robusto
        // Salvar dados da mensagem antes do setImmediate para garantir que não expire
        const messageIdForDownload = message.id._serialized;
        const messageTypeForDownload = messageType; // Já normalizado acima
        const messageFromForDownload = message.from;
        
        console.log(`🔥 [PROCESS] Preparando download:`);
        console.log(`   - MessageId: ${messageIdForDownload}`);
        console.log(`   - Tipo normalizado: ${messageTypeForDownload}`);
        console.log(`   - From: ${messageFromForDownload}`);
        
        // Executar download de forma mais robusta com retry
        console.log(`🔥 [PROCESS] Agendando download em background...`);
        setImmediate(async () => {
          console.log(`🔥🔥🔥 [PROCESS] EXECUTANDO DOWNLOAD AGORA para: ${messageIdForDownload}`);
          try {
            const result = await downloadMediaWithRetry(message, messageIdForDownload, messageTypeForDownload, messageFromForDownload, 3);
            if (result) {
              console.log(`✅✅✅ [PROCESS] DOWNLOAD CONCLUÍDO COM SUCESSO para: ${messageIdForDownload}`);
            } else {
              console.error(`❌❌❌ [PROCESS] DOWNLOAD FALHOU para: ${messageIdForDownload}`);
            }
          } catch (error) {
            console.error(`❌❌❌ [PROCESS] ERRO CRÍTICO no download:`, error);
          }
        });
        console.log(`🔥 [PROCESS] Download agendado!`);
      }
      
      // Obter informações básicas da mensagem rapidamente
      // IMPORTANTE: message_type deve estar em MINÚSCULAS para o frontend reconhecer
      const messageTypeLower = (messageType || 'text').toLowerCase();
      const isAudio = (messageTypeLower === 'ptt' || messageTypeLower === 'audio' || messageTypeLower === 'voice');
      
      const messageData = {
        id: message.id._serialized,
        conversation_id: chatId,
        content: content, // Para áudio, será '[Áudio]'
        message_type: messageTypeLower, // Sempre minúsculas
        is_from_user: false,
        sender_name: message._data?.notifyName || 'Usuário',
        sender_number: contactNumber,
        timestamp: new Date(message.timestamp * 1000),
        status: 'received',
        media_url: mediaUrl, // Pode ser null inicialmente (será preenchido depois)
        has_media: hasMedia,
        // Flag importante para o frontend renderizar como áudio mesmo sem media_url inicial
        is_audio: isAudio
      };
      
      // Emitir via WebSocket IMEDIATAMENTE (sem esperar banco)
      if (global.io) {
        // Buscar conversa existente de forma rápida (cache se possível)
        let conversationData = {
          id: chatId,
          contact_name: message._data?.notifyName || contactNumber,
          contact_number: contactNumber,
          last_message: messageData.content,
          last_message_time: messageData.timestamp,
          unread_count: 1
        };
        
        // Emitir múltiplos eventos para garantir que o frontend receba
        const payload = {
          conversation_id: chatId,
          conversation: conversationData,
          message: messageData,
          user_id: 1,
          timestamp: new Date().toISOString(),
          instant: true // Flag para indicar que é instantâneo
        };
        
        global.io.emit('new-message', payload);
        global.io.emit('message-received', payload);
        global.io.emit('instant-message', payload);
        
        // Garantir que last_message está correto no conversationData
        conversationData.last_message = content; // FORÇAR conteúdo processado (ex: '[Áudio]')
        
        global.io.emit('conversation-updated', {
          conversation: conversationData, // Garantir que tem last_message = '[Áudio]'
          message: messageData,
          timestamp: new Date().toISOString()
        });
        
        console.log(`⚡⚡⚡ MENSAGEM INSTANTÂNEA EMITIDA via WebSocket!`);
        console.log(`📝 Última mensagem da conversa:`, conversationData.last_message);
        console.log(`   Conteúdo: ${messageData.content.substring(0, 50)}`);
        console.log(`   Clientes conectados: ${global.io.engine.clientsCount || 0}`);
        console.log(`   Payload enviado:`, JSON.stringify(payload).substring(0, 200));
      } else {
        console.error('❌❌❌ WebSocket NÃO DISPONÍVEL! global.io é:', global.io);
      }
      
      // Salvar no banco de forma assíncrona (não bloqueia)
      // O frontend já recebeu a mensagem, então não precisa esperar
      setImmediate(async () => {
        try {
          await saveMessageToDatabaseInstant(message, messageData, chatId, contactNumber);
        } catch (error) {
          console.error('❌ Erro ao salvar mensagem no banco (assíncrono):', error.message);
        }
      });
      
    } catch (error) {
      console.error('❌ Erro no processamento instantâneo:', error.message);
    }
  }
  
  async function processMessageRealtime(message) {
    try {
      const isFromMe = message.fromMe === true;
      
      // Determinar ID da conversa
      // Para mensagens enviadas, usar message.to
      // Para mensagens recebidas, usar message.from
      const chatId = isFromMe ? (message.to || message.from) : message.from;
      const contactNumber = chatId.replace('@c.us', '').replace('@g.us', '');
      
      console.log(`🔄 Processando mensagem em tempo real... (${isFromMe ? 'ENVIADA' : 'RECEBIDA'})`);
      
      // Verificar se é mídia
      const hasMedia = message.hasMedia || false;
      const messageType = message.type || 'text';
      const messageTypeLower = messageType.toLowerCase();
      const isAudio = (messageTypeLower === 'ptt' || messageTypeLower === 'audio' || messageTypeLower === 'voice');
      
      // Obter conteúdo da mensagem
      let content = message.body || '';
      if (hasMedia) {
        if (isAudio) {
          content = '[Áudio]';
        } else if (messageTypeLower === 'image') {
          content = message.body || '[Imagem]';
        } else if (messageTypeLower === 'video') {
          content = message.body || '[Vídeo]';
        } else if (messageTypeLower === 'document') {
          content = message.body || '[Documento]';
        } else {
          content = message.body || '[Mídia]';
        }
      }
      
      // Criar dados da mensagem para WebSocket
      const messageData = {
        id: message.id._serialized,
        conversation_id: chatId,
        content: content,
        message_type: messageTypeLower, // Sempre minúsculas
        is_from_user: isFromMe,
        sender_name: isFromMe ? 'Você' : (message._data?.notifyName || 'Usuário'),
        sender_number: isFromMe ? null : message.from.replace('@c.us', ''),
        timestamp: new Date(message.timestamp * 1000),
        status: isFromMe ? 'SENT' : 'received',
        has_media: hasMedia,
        is_audio: isAudio // Flag importante para frontend
      };
      
      // Criar dados da conversa
      const conversationData = {
        id: chatId,
        contact_name: isFromMe ? 
          (message._data?.notifyName || contactNumber) : 
          (message._data?.notifyName || 'Usuário'),
        contact_number: contactNumber,
        last_message: content,
        last_message_time: new Date(message.timestamp * 1000),
        unread_count: isFromMe ? 0 : 1
      };
      
      // Emitir evento para atualizar lista de conversas
      if (global.io) {
        // Para mensagens enviadas, emitir evento específico
        if (isFromMe) {
          global.io.emit('message-sent', {
            conversation: conversationData,
            message: messageData,
            timestamp: new Date().toISOString()
          });
          global.io.emit('new-message', {
            conversation: conversationData,
            message: messageData,
            timestamp: new Date().toISOString()
          });
        }
        
        // Garantir que last_message está correto
        conversationData.last_message = content; // FORÇAR conteúdo processado (ex: '[Áudio]')
        
        global.io.emit('conversation-updated', {
          conversation: conversationData, // Garantir que tem last_message = '[Áudio]'
          message: messageData,
          timestamp: new Date().toISOString()
        });
        
        console.log(`⚡ MENSAGEM ${isFromMe ? 'ENVIADA' : 'RECEBIDA'} EMITIDA:`, messageData.content);
        console.log('📋 LISTA DE CONVERSAS ATUALIZADA:', conversationData.contact_name);
        console.log(`📝 Última mensagem da conversa:`, conversationData.last_message);
      }
      
      // Salvar no banco de dados (para ambas: enviadas e recebidas)
      await saveMessageToDatabase(messageData, conversationData);
      
    } catch (error) {
      console.error('❌ Erro ao processar mensagem em tempo real:', error.message);
    }
  }
  
  // Função específica para processar mensagens enviadas (sincronização completa)
  async function processSentMessage(message) {
    try {
      console.log('📤 Processando mensagem ENVIADA para sincronização completa...');
      
      const chatId = message.to || message.from;
      const contactNumber = chatId.replace('@c.us', '').replace('@g.us', '');
      
      // Processar mídia se houver
      let mediaInfo = null;
      if (message.hasMedia) {
        try {
          const media = await message.downloadMedia();
          if (media && media.mimetype) {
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
            let fileExtension = media.mimetype.split('/')[1] || 'bin';
            // Remover tudo após ponto-e-vírgula ou espaço (ex: "ogg; codecs=opus" -> "ogg")
            fileExtension = fileExtension.split(';')[0].trim();
            fileExtension = fileExtension.split(' ')[0].trim();
            const fileName = `sent_${Date.now()}_${message.id._serialized.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
            const filePath = path.join(uploadPath, fileName);
            
            fs.writeFileSync(filePath, media.data, 'base64');
            mediaInfo = {
              url: `/media/${fileName}`,
              mimeType: media.mimetype,
              fileName: fileName
            };
          }
        } catch (error) {
          console.error('❌ Erro ao processar mídia da mensagem enviada:', error.message);
        }
      }
      
      // Obter conteúdo
      let content = message.body || '';
      if (message.hasMedia) {
        const messageType = message.type || 'media';
        if (messageType === 'ptt' || messageType === 'audio' || messageType === 'voice') {
          content = '[Áudio]';
        } else if (messageType === 'image') {
          content = message.body || '[Imagem]';
        } else if (messageType === 'video') {
          content = message.body || '[Vídeo]';
        } else {
          content = message.body || '[Mídia]';
        }
      }
      
      // Salvar no banco usando Prisma
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      
      try {
        // Buscar ou criar conversa
        let conversation = await prisma.conversation.findFirst({
          where: { contactNumber: contactNumber }
        });
        
        if (!conversation) {
          // Obter nome do contato
          let contactName = contactNumber;
          try {
            const chat = await message.getChat();
            if (!chat.isGroup) {
              const contact = await chat.getContact();
              contactName = contact.name || contact.pushname || contactNumber;
            }
          } catch (e) {
            console.log('⚠️ Não foi possível obter nome do contato');
          }
          
          conversation = await prisma.conversation.create({
            data: {
              contactNumber: contactNumber,
              contactName: contactName,
              lastMessage: content,
              lastMessageTime: new Date(message.timestamp * 1000),
              unreadCount: 0,
              userId: 1,
              conversationType: 'INDIVIDUAL'
            }
          });
        } else {
          // Atualizar conversa
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessage: content,
              lastMessageTime: new Date(message.timestamp * 1000),
              updatedAt: new Date()
            }
          });
        }
        
        // Verificar se mensagem já existe
        const existing = await prisma.message.findFirst({
          where: { messageId: message.id._serialized }
        });
        
        if (!existing) {
          // Criar mensagem
          await prisma.message.create({
            data: {
              conversationId: conversation.id,
              userId: 1,
              messageId: message.id._serialized,
              content: content,
              messageType: (message.type || 'text').toUpperCase(),
              isFromUser: true,
              timestamp: new Date(message.timestamp * 1000),
              status: message.ack === 3 ? 'READ' : (message.ack >= 1 ? 'DELIVERED' : 'SENT'),
              mediaUrl: mediaInfo?.url || null,
              mediaFilename: mediaInfo?.fileName || null,
              mediaMimeType: mediaInfo?.mimeType || null
            }
          });
          
          console.log('✅ Mensagem ENVIADA salva no banco:', content.substring(0, 50));
        }
      } finally {
        await prisma.$disconnect();
      }
      
    } catch (error) {
      console.error('❌ Erro ao processar mensagem enviada:', error.message);
    }
  }
  
  // Função para atualizar URL da mídia na mensagem após download
  async function saveMediaUrlToMessage(messageId, mediaUrl, media) {
    try {
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      
      console.log(`🔍 [UPDATE] Buscando mensagem com messageId: ${messageId}`);
      
      // Primeiro verificar se mensagem existe
      const existing = await prisma.message.findFirst({
        where: { messageId: messageId },
        select: { id: true, messageId: true }
      });
      
      if (!existing) {
        console.error(`❌ [UPDATE] Mensagem não encontrada no banco com messageId: ${messageId}`);
        await prisma.$disconnect();
        return false;
      }
      
      console.log(`✅ [UPDATE] Mensagem encontrada (ID: ${existing.id}), atualizando...`);
      
      // Garantir que filename não tenha ; codecs=opus
      let cleanFilename = path.basename(mediaUrl);
      cleanFilename = cleanFilename.replace(/; codecs=[^.]*/g, '').trim();
      cleanFilename = cleanFilename.replace(/codecs=[^.]*/g, '').trim();
      
      // Atualizar mensagem no banco
      const updateResult = await prisma.message.updateMany({
        where: { messageId: messageId },
        data: {
          mediaUrl: mediaUrl,
          mediaMimeType: media.mimetype,
          mediaFilename: cleanFilename // Usar filename limpo SEMPRE
        }
      });
      
      console.log(`📊 [UPDATE] updateMany retornou: ${updateResult.count} mensagem(ns) atualizada(s)`);
      
      // Buscar mensagem atualizada para enviar via WebSocket
      const message = await prisma.message.findFirst({
        where: { messageId: messageId },
        include: { conversation: true }
      });
      
      if (message && global.io) {
        const messageTypeLower = (message.messageType || '').toLowerCase();
        const isAudio = (messageTypeLower === 'ptt' || messageTypeLower === 'audio' || messageTypeLower === 'voice');
        
        // 🔥 CRÍTICO: Garantir que mediaUrl NÃO tenha ; codecs=opus
        let cleanMediaUrl = mediaUrl;
        cleanMediaUrl = cleanMediaUrl.replace(/; codecs=[^/]*/g, '').trim();
        cleanMediaUrl = cleanMediaUrl.replace(/codecs=[^/]*/g, '').trim();
        
        // Garantir que filename não tenha ; codecs=opus
        let cleanFilename = path.basename(cleanMediaUrl);
        cleanFilename = cleanFilename.replace(/; codecs=[^.]*/g, '').trim();
        cleanFilename = cleanFilename.replace(/codecs=[^.]*/g, '').trim();
        
        // Limpar mimetype também (remover codecs do mimetype)
        let cleanMimeType = media.mimetype || '';
        cleanMimeType = cleanMimeType.replace(/; codecs=[^/]*/g, '').trim();
        
        console.log('🔍 [WEBSOCKET] URL original:', mediaUrl);
        console.log('🔍 [WEBSOCKET] URL limpa:', cleanMediaUrl);
        console.log('🔍 [WEBSOCKET] Filename limpo:', cleanFilename);
        
        // Notificar frontend que a mídia está disponível
        global.io.emit('message-media-updated', {
          messageId: messageId,
          media_url: cleanMediaUrl, // 🔥 URL LIMPA
          mediaUrl: cleanMediaUrl, // Também enviar em camelCase - LIMPA
          media_mime_type: cleanMimeType, // 🔥 MIMETYPE LIMPO
          mediaMimeType: cleanMimeType, // Também enviar em camelCase - LIMPO
          media_filename: cleanFilename, // Filename LIMPO SEM ; codecs=
          mediaFilename: cleanFilename, // Também enviar em camelCase - LIMPO
          message: {
            id: message.id,
            message_id: message.messageId,
            conversation_id: message.conversationId,
            message_type: messageTypeLower,
            media_url: cleanMediaUrl, // 🔥 URL LIMPA
            is_audio: isAudio
          }
        });
        
        console.log('📡 WebSocket: Filename limpo enviado:', cleanFilename);
        console.log('📡 WebSocket: media_url limpa enviada:', cleanMediaUrl);
      }
      
      await prisma.$disconnect();
      console.log('✅ URL da mídia atualizada na mensagem:', messageId, mediaUrl);
      return updateResult.count > 0;
    } catch (error) {
      console.error('❌ Erro ao atualizar URL da mídia:', error.message);
      console.error('❌ Stack:', error.stack);
      return false;
    }
  }
  
  // Função para salvar mensagem no banco de dados
  async function saveMessageToDatabase(messageData, conversationData) {
    try {
      // Usar PostgreSQL com Prisma
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      
      // Buscar conversa existente
      let conversation = await prisma.conversation.findFirst({
        where: {
          contactNumber: conversationData.contact_number
        }
      });
      
      const isFromUser = messageData.is_from_user === true;
      
      // Se não existir, criar nova conversa
      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            contactNumber: conversationData.contact_number,
            contactName: conversationData.contact_name,
            lastMessage: conversationData.last_message,
            lastMessageTime: conversationData.last_message_time,
            unreadCount: isFromUser ? 0 : (conversationData.unread_count || 1),
            userId: 1, // user_id padrão
            conversationType: 'INDIVIDUAL'
          }
        });
      } else {
        // Atualizar conversa existente
        await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            contactName: conversationData.contact_name,
            lastMessage: conversationData.last_message,
            lastMessageTime: conversationData.last_message_time,
            // Só incrementar unreadCount se for mensagem recebida
            unreadCount: isFromUser ? 
              conversation.unreadCount : 
              ((conversation.unreadCount || 0) + 1)
          }
        });
      }
      
      // Verificar se mensagem já existe
      const existingMessage = await prisma.message.findFirst({
        where: {
          messageId: messageData.id
        }
      });
      
      if (!existingMessage) {
        // Criar mensagem
        await prisma.message.create({
          data: {
            conversationId: conversation.id,
            userId: 1, // user_id padrão
            messageId: messageData.id,
            content: messageData.content,
            messageType: messageData.message_type,
            isFromUser: messageData.is_from_user,
            timestamp: messageData.timestamp,
            status: messageData.status === 'SENT' ? 'SENT' : (messageData.status === 'received' ? 'DELIVERED' : 'DELIVERED'),
            mediaUrl: messageData.media_url || null,
            mediaFilename: messageData.media_filename || null,
            senderName: messageData.sender_name,
            senderNumber: messageData.sender_number
          }
        });
      }
      
      console.log('✅ Mensagem salva no PostgreSQL');
      
      await prisma.$disconnect();
      
    } catch (error) {
      console.error('❌ Erro ao salvar mensagem no banco:', error.message);
    }
  }
  
  // Função otimizada para salvar mensagem no banco de forma assíncrona (usada pelo processMessageRealtimeInstant)
  async function saveMessageToDatabaseInstant(message, messageData, chatId, contactNumber) {
    try {
      // Obter ou criar conversa
      let conversation = await global.whatsappService?.getOrCreateConversation(
        contactNumber,
        message._data?.notifyName || contactNumber,
        null,
        'individual'
      );
      
      if (!conversation) {
        // Criar conversa se não existir (usando Prisma)
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        
        conversation = await prisma.conversation.create({
          data: {
            contactNumber: contactNumber,
            contactName: message._data?.notifyName || contactNumber,
            lastMessage: messageData.content,
            lastMessageTime: messageData.timestamp,
            unreadCount: 1,
            userId: 1,
            conversationType: 'INDIVIDUAL'
          }
        });
        
        await prisma.$disconnect();
      }
      
      // Salvar mensagem
      if (conversation && conversation.id) {
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        
        // Verificar se já existe
        const existing = await prisma.message.findFirst({
          where: { messageId: messageData.id }
        });
        
        if (!existing) {
          await prisma.message.create({
            data: {
              conversationId: conversation.id,
              userId: 1,
              messageId: messageData.id,
              content: messageData.content.substring(0, 10000), // Limitar tamanho
              messageType: (messageData.message_type || 'text').toUpperCase(),
              isFromUser: false,
              timestamp: messageData.timestamp,
              status: 'DELIVERED',
              senderName: messageData.sender_name,
              senderNumber: messageData.sender_number
            }
          });
          
          // Atualizar conversa
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessage: messageData.content.substring(0, 500),
              lastMessageTime: messageData.timestamp,
              updatedAt: new Date()
            }
          });
        }
        
        await prisma.$disconnect();
      }
      
    } catch (error) {
      console.error('❌ Erro ao salvar mensagem instantânea no banco:', error.message);
    }
  }
  
  // Variáveis para controlar reconexões
  let isReconnecting = false;
  let lastReconnectTime = 0;
  
  // Função para detectar e corrigir problemas de sessão
  async function detectAndFixSessionIssues() {
    try {
      // Evitar múltiplas reconexões simultâneas
      if (isReconnecting) {
        console.log('🔁 Reconexão já em andamento, aguardando...');
        return false;
      }
      
      // Evitar reconexões muito frequentes (mínimo 2 minutos entre reconexões)
      const now = Date.now();
      if (now - lastReconnectTime < 120000) {
        console.log('⏳ Aguardando intervalo mínimo entre reconexões (2 minutos)...');
        return false;
      }
      
      if (!newClient) {
        console.log('⚠️ Cliente WhatsApp não existe, agendando reconexão...');
        await scheduleReconnect('client_missing');
        return false;
      }
      
      // Verificar se a sessão está ativa
      const state = await newClient.getState();
      
      if (state === 'CONNECTED') {
        // Testar se conseguimos obter informações básicas (com timeout)
        try {
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Timeout')), 5000)
          );
          
          await Promise.race([
            newClient.getChats(),
            timeoutPromise
          ]);
          
          console.log('✅ Sessão está funcionando corretamente');
          return true;
        } catch (error) {
          if (error.message.includes('Session closed') || 
              error.message.includes('Protocol error') ||
              error.message.includes('Target closed') ||
              error.message.includes('Timeout')) {
            console.log('⚠️ Sessão instável detectada, agendando reconexão...');
            await scheduleReconnect('session_instability');
            return false;
          }
        }
      } else {
        console.log('⚠️ Sessão não conectada, agendando reconexão...');
        await scheduleReconnect('session_disconnected');
        return false;
      }
      
      return true;
    } catch (error) {
      console.error('❌ Erro ao verificar sessão:', error.message);
      await scheduleReconnect('session_error');
      return false;
    }
  }
  
  // Função para agendar reconexão com controle de frequência
  async function scheduleReconnect(reason) {
    if (isReconnecting) {
      console.log('🔁 Reconexão já em andamento, ignorando...');
      return;
    }
    
    // Evitar reconexões muito frequentes (mínimo 30 segundos entre reconexões)
    const now = Date.now();
    if (now - lastReconnectTime < 30000) {
      console.log('⏳ Aguardando intervalo mínimo entre reconexões (30 segundos)...');
      return;
    }
    
    isReconnecting = true;
    lastReconnectTime = now;
    
    console.log(`🔄 Agendando reconexão em 10 segundos: ${reason}`);
    
    setTimeout(async () => {
      try {
        console.log(`🔄 Iniciando reconexão: ${reason}`);
        await hardReinit(reason);
        console.log('✅ Reconexão concluída');
      } catch (reconnectError) {
        console.error('❌ Erro na reconexão:', reconnectError.message);
      } finally {
        isReconnecting = false;
      }
    }, 10000); // Aumentado para 10 segundos
  }

  // Listener de mensagens agora configurado dentro do evento 'ready' para garantir reconexão

  newClient.on('message_ack', async (message, ack) => {
    try {
      console.log('📨 Status da mensagem:', ack);
      await global.whatsappService?.handleMessageAck(message, ack);
    } catch (e) {
      console.error('❌ handleMessageAck error:', e);
    }
  });

  newClient.on('message_revoke_everyone', async (message) => {
    try {
      console.log('🗑️ Mensagem revogada');
      await global.whatsappService?.handleMessageRevoke(message);
    } catch (e) {
      console.error('❌ handleMessageRevoke error:', e);
    }
  });
  
  console.log('📡 Outros listeners configurados');

  console.log('🚀 Inicializando cliente WhatsApp...');
  await newClient.initialize();
  console.log('✅ Cliente inicializado, aguardando eventos...');
  
  // Iniciar monitoramento de sessão (intervalo muito maior para máxima estabilidade)
  setInterval(async () => {
    try {
      await detectAndFixSessionIssues();
    } catch (error) {
      console.error('❌ Erro no monitoramento de sessão:', error.message);
    }
  }, 600000); // Verificar a cada 10 minutos
  
  // Verificar estado após inicialização
  try {
    const state = await newClient.getState();
    console.log('📊 Estado do cliente após inicialização:', state);
  } catch (error) {
    console.log('⚠️ Erro ao obter estado do cliente:', error.message);
  }

  // pequena espera para estabilidade do page context
  await sleep(300);

  return newClient;
}

// destrói com segurança
async function safeDestroyClient(cli) {
  try {
    if (cli) await cli.destroy();
  } catch (e) {
    console.warn('⚠️ destroy falhou (ignorado):', e?.message || e);
  }
}

// REINIT HARD (serializado) — fonte da verdade em clientInstance
async function hardReinit(reason='unknown') {
  if (reconnecting) {
    console.log('🔁 reinit já em andamento');
    return clientInitLock;
  }
  reconnecting = true;

  clientInitLock = (async () => {
    try {
      WA_STATE = 'reconnecting';
      console.log('🔄 [WAPP] hardReinit: reason =', reason);

      const prev = clientInstance;
      await safeDestroyClient(prev);

      clientInstance = await createAndInitializeClient();

      // exponha global se seu código depende:
      globalThis.__WAPP_CLIENT = clientInstance;

      if (WA_STATE !== 'ready') {
        // se não chegou em ready, ainda assim considerar "opening" mas com instância válida
        console.log('⚠️ [WAPP] reinit sem READY imediato (ok, segue em abertura)');
      }
      console.log('✅ [WAPP] hardReinit concluído');
    } catch (e) {
      WA_STATE = 'disconnected';
      console.error('❌ [WAPP] hardReinit falhou:', e?.message || e);
      throw e;
    } finally {
      reconnecting = false;
    }
  })();

  return clientInitLock;
}

// garante um cliente saudável — se não, faz hardReinit
async function ensureHealthyClient() {
  if (await isClientHealthy(clientInstance)) return clientInstance;
  await hardReinit('ensureHealthyClient');
  return clientInstance;
}

// Fila de envio integrada com hard reinit
const sendQueue = [];
let draining = false;

function queueSend(taskBuilder) {
  return new Promise((resolve, reject) => {
    sendQueue.push({ execute: taskBuilder, resolve, reject, tries: 0 });
    drainQueue().catch(()=>{});
  });
}

async function drainQueue() {
  if (draining) return;
  draining = true;
  try {
    while (sendQueue.length) {
      const item = sendQueue[0];
      try {
        // >>> garante cliente vivo antes de tentar enviar
        await ensureHealthyClient();
        const res = await item.execute();
        item.resolve(res);
        sendQueue.shift();
      } catch (e) {
        item.tries++;
        const retriable = isSessionClosedError(e);
        if (!retriable || item.tries >= MAX_RETRIES) {
          item.reject(e);
          sendQueue.shift();
        } else {
          const delay = BASE_DELAY_MS * (2 ** (item.tries - 1));
          console.log(`⏳ Retry (${item.tries}/${MAX_RETRIES}) em ${delay}ms...`);
          // força reinit ANTES do próximo attempt
          await hardReinit('queueRetry');
          await sleep(delay);
        }
      }
    }
  } finally {
    draining = false;
  }
}

// Helper para montar options de envio (corrige sendOptions fora de escopo)
function buildSendOptions({ mimeType, caption, replyToMessage, extraOptions }) {
  const isAudio = mimeType?.startsWith?.('audio/');
  const opts = {
    ...(caption ? { caption } : {}),
    ...(isAudio ? { sendAudioAsVoice: true } : {}),
    ...(replyToMessage ? { quotedMessageId: replyToMessage } : {}),
    ...(extraOptions || {})
  };
  return opts;
}

// Função para adivinhar MIME type baseado no caminho
function guessMimeFromPathOrParam(filePath, messageType) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.mp4': 'video/mp4',
    '.avi': 'video/avi',
    '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };
  
  if (mimeMap[ext]) return mimeMap[ext];
  
  // Fallback baseado no messageType
  const typeMap = {
    'image': 'image/jpeg',
    'video': 'video/mp4',
    'audio': 'audio/ogg',
    'document': 'application/octet-stream'
  };
  
  return typeMap[messageType] || 'application/octet-stream';
}

// Envio de TEXTO
async function sendTextMessage(jid, text, { replyToMessageId } = {}) {
  const options = buildSendOptions({ caption: null, replyToMessage: replyToMessageId });
  const task = async () => {
    const cli = await ensureHealthyClient();
    console.log('[SEND_ATTEMPT]', { jid, kind: 'text', hasCaption: false });
    return cli.sendMessage(jid, text, options);
  };
  return queueSend(task);
}

// Envio de MÍDIA
async function sendMediaMessage(jid, filePath, mimeType, caption, { replyToMessageId, extraOptions } = {}) {
  const media = MessageMedia.fromFilePath(filePath);
  const options = buildSendOptions({ mimeType, caption, replyToMessage: replyToMessageId, extraOptions });
  const task = async () => {
    const cli = await ensureHealthyClient();
    console.log('[SEND_ATTEMPT]', { jid, kind: 'media', hasCaption: !!caption });
    return cli.sendMessage(jid, media, options);
  };
  return queueSend(task);
}

class WhatsAppService {
  constructor() {
    this.client = null;
    this.isConnected = false;
    this.isReady = false;
    this.qrCode = null;
    this.phoneNumber = null;
    this.messageSync = null;
    this.messageStatusService = new MessageStatusService();
    this.isReconnecting = false; // Flag para evitar múltiplas reconexões
    this.reconnectQueue = []; // Fila de funções aguardando reconexão
    this.connectionRetries = 0; // Contador de tentativas de reconexão
    this.maxRetries = 5; // Máximo de tentativas
    this.retryDelay = 5000; // Delay inicial entre tentativas
  }

  // Reconectar WhatsApp com sistema mais robusto
  async reconnect() {
    // Aguardar operações ativas antes de reconectar
    await waitForActiveOps();
    
    // Se já está reconectando, aguardar na fila
    if (this.isReconnecting) {
      console.log('⏳ Reconexão já em andamento, aguardando na fila...');
      return new Promise((resolve, reject) => {
        this.reconnectQueue.push({ resolve, reject });
      });
    }

    // Verificar se excedeu o máximo de tentativas
    if (this.connectionRetries >= this.maxRetries) {
      console.error(`❌ Máximo de tentativas de reconexão atingido (${this.maxRetries})`);
      // Reset contador após 5 minutos
      setTimeout(() => {
        this.connectionRetries = 0;
        console.log('🔄 Contador de tentativas resetado, reconexão disponível novamente');
      }, 600000); // 10 minutos
      throw new Error('Máximo de tentativas de reconexão atingido');
    }

    this.isReconnecting = true;
    this.connectionRetries++;

    try {
      console.log(`🔄 Reconectando WhatsApp Web... (tentativa ${this.connectionRetries}/${this.maxRetries})`);
      
      // Limpar intervalos de monitoramento
      if (this.connectionInterval) {
        clearInterval(this.connectionInterval);
        this.connectionInterval = null;
      }
      if (this.heartbeatInterval) {
        clearInterval(this.heartbeatInterval);
        this.heartbeatInterval = null;
      }
      
      // Limpar cliente anterior se existir
      if (this.client) {
        try {
          await this.client.destroy();
        } catch (error) {
          console.log('⚠️ Erro ao destruir cliente anterior:', error.message);
        }
      }
      
      // Delay otimizado para mensagens mais rápidas (máximo 2 segundos)
      const delay = Math.min(this.retryDelay * Math.pow(2, this.connectionRetries - 1), 2000);
      console.log(`⏳ Aguardando ${delay}ms antes de reinicializar...`);
      await new Promise(resolve => setTimeout(resolve, delay));
      
      // Reinicializar e AGUARDAR readiness real
      await this.initialize();
      const { ensureReady } = require('./whatsapp');
      await ensureReady({ timeoutMs: 15000 });  // Reduzido de 30s para 15s
      
      // Verificação mais tolerante - apenas sendMessage é essencial
      if (!this.isReady || !this.client) {
        throw new Error('Falha na reconexão - cliente não inicializado');
      }
      
      // Testar apenas sendMessage (método essencial)
      if (!this.client.sendMessage) {
        console.log('⚠️ sendMessage não disponível, aguardando mais 2 segundos...');
        await new Promise(resolve => setTimeout(resolve, 2000)); // Reduzido de 5s para 2s
        
        if (!this.client.sendMessage) {
          throw new Error('Falha na reconexão - sendMessage não disponível');
        }
      }
      
      // Reset contador de tentativas em caso de sucesso
      this.connectionRetries = 0;
      
      console.log('✅ WhatsApp reconectado com sucesso!');
      
      // Processar fila de reconexão
      this.processReconnectQueue();
      
    } catch (error) {
      console.error(`❌ Erro ao reconectar WhatsApp (tentativa ${this.connectionRetries}):`, error.message);
      
      // Se não é a última tentativa, agendar próxima
      if (this.connectionRetries < this.maxRetries) {
        console.log(`🔄 Agendando próxima tentativa em ${this.retryDelay}ms...`);
        setTimeout(async () => {
          try {
            await this.reconnect();
          } catch (retryError) {
            console.error('❌ Erro na tentativa agendada:', retryError.message);
          }
        }, this.retryDelay);
      } else {
        // Última tentativa falhou, rejeitar fila
        this.rejectReconnectQueue(error);
      }
      
      throw error;
    } finally {
      this.isReconnecting = false;
    }
  }

  // Processar fila de reconexão
  processReconnectQueue() {
    console.log(`📋 Processando ${this.reconnectQueue.length} itens da fila de reconexão...`);
    while (this.reconnectQueue.length > 0) {
      const { resolve } = this.reconnectQueue.shift();
      resolve();
    }
  }

  // Rejeitar fila de reconexão
  rejectReconnectQueue(error) {
    console.log(`❌ Rejeitando ${this.reconnectQueue.length} itens da fila de reconexão...`);
    while (this.reconnectQueue.length > 0) {
      const { reject } = this.reconnectQueue.shift();
      reject(error);
    }
  }

  // Iniciar monitoramento de conexão
  startConnectionMonitoring() {
    // Verificar conexão a cada 30 segundos (menos agressivo)
    this.connectionInterval = setInterval(async () => {
      if (this.client && this.isReady && !this.isReconnecting) {
        try {
          // Verificar se a página ainda está ativa
          if (this.client.pupPage && !this.client.pupPage.isClosed()) {
            // Tentar uma operação simples para verificar se a conexão está funcionando
            const state = await Promise.race([
              this.client.getState(),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 15000))
            ]);
            
            if (state !== 'CONNECTED') {
              console.log(`⚠️ Estado da conexão alterado: ${state}, agendando reconexão...`);
              // Não reconectar imediatamente, agendar para evitar loops
              setTimeout(async () => {
                if (!this.isReconnecting) {
                  try {
                    await this.reconnect();
                  } catch (error) {
                    console.error('❌ Erro na reconexão agendada:', error.message);
                  }
                }
              }, 5000);
            } else {
              // Reset contador de tentativas se conexão está OK
              this.connectionRetries = 0;
            }
          } else {
            console.log('⚠️ Página do WhatsApp fechada, agendando reconexão...');
            setTimeout(async () => {
              if (!this.isReconnecting) {
                try {
                  await this.reconnect();
                } catch (error) {
                  console.error('❌ Erro na reconexão agendada:', error.message);
                }
              }
            }, 5000);
          }
        } catch (error) {
          console.log('⚠️ Erro no monitoramento de conexão:', error.message);
          
          // Verificar se é erro de protocolo/target closed
          if (error.message.includes('Target closed') || 
              error.message.includes('Protocol error') ||
              error.message.includes('Session closed')) {
            console.log('🔄 Erro de protocolo detectado no monitoramento, agendando reconexão...');
            setTimeout(async () => {
              if (!this.isReconnecting) {
                try {
                  await this.reconnect();
                } catch (reconnectError) {
                  console.error('❌ Falha na reconexão agendada:', reconnectError.message);
                }
              }
            }, 10000); // Aguardar mais tempo para erros de protocolo
          } else if (error.message.includes('Timeout')) {
            console.log('⏰ Timeout no monitoramento, aguardando próxima verificação...');
            // Não reconectar por timeout, pode ser temporário
          } else {
            console.log('🔄 Erro desconhecido, agendando reconexão...');
            setTimeout(async () => {
              if (!this.isReconnecting) {
                try {
                  await this.reconnect();
                } catch (reconnectError) {
                  console.error('❌ Falha na reconexão agendada:', reconnectError.message);
                }
              }
            }, 15000);
          }
        }
      }
    }, 30000); // Verificar a cada 30 segundos (menos agressivo)
    
    // Heartbeat para manter a conexão viva
    this.heartbeatInterval = setInterval(async () => {
      if (this.client && this.isReady && this.client.pupPage && !this.client.pupPage.isClosed() && !this.isReconnecting) {
        try {
          // Simular atividade na página para evitar timeout
          await this.client.pupPage.evaluate(() => {
            // Mover mouse virtualmente para simular atividade
            document.dispatchEvent(new MouseEvent('mousemove', {
              clientX: Math.random() * 100,
              clientY: Math.random() * 100
            }));
            
            // Manter WebSocket ativo
            if (window.Store && window.Store.State && window.Store.State.Socket) {
              try {
                window.Store.State.Socket.ping();
              } catch (e) {}
            }
          });
          
          // Verificar estado da conexão no heartbeat
          const state = await this.client.getState();
          if (state !== 'CONNECTED') {
            console.log(`⚠️ Heartbeat detectou estado ${state}, agendando reconexão...`);
            setTimeout(async () => {
              if (!this.isReconnecting) {
                try {
                  await this.reconnect();
                } catch (error) {
                  console.error('❌ Erro na reconexão do heartbeat:', error.message);
                }
              }
            }, 5000);
          }
        } catch (error) {
          // Se erro no heartbeat, pode indicar problema de conexão
          if (error.message.includes('Target closed') || error.message.includes('Protocol error')) {
            console.log('⚠️ Erro de protocolo no heartbeat, agendando reconexão...');
            setTimeout(async () => {
              if (!this.isReconnecting) {
                try {
                  await this.reconnect();
                } catch (reconnectError) {
                  console.error('❌ Erro na reconexão do heartbeat:', reconnectError.message);
                }
              }
            }, 5000);
          }
        }
      }
    }, 45000); // Heartbeat a cada 45 segundos
  }

  // Inicializar cliente WhatsApp
  async initialize() {
    if (initInFlight) return initInFlight;        // evita corrida
    initInFlight = (async () => {
      console.log('📱 Inicializando WhatsApp Web...');
      
      try {
        // Definir referência global do serviço
        global.whatsappService = this;
        
        // Usar o novo sistema de hard reinit
        await hardReinit('serverStart');
        this.client = clientInstance;       // temos instância válida
        this.isConnected = true;            // conectado em termos de sessão
        this.isReady = false;               // só vira true no evento 'ready'
        // NÃO chamar signalReady aqui; quem sinaliza é o handler 'ready'
        
        console.log('✅ WhatsApp Web inicializado com sucesso!');
        return clientInstance;
        
      } catch (error) {
        console.error('❌ Erro ao inicializar WhatsApp:', error.message);
        signalReady(false);
        throw error;
      }
    })();

    try { 
      const result = await initInFlight; 
      return result;
    } finally { 
      initInFlight = null; 
    }
  }

  // Configurar listeners de eventos
  setupEventListeners() {
    // Este método agora é chamado dentro de createAndInitializeClient()
    // Os eventos são configurados automaticamente no novo sistema
    console.log('📡 Event listeners configurados no novo sistema');
  }

  // Processar status de mensagem (acknowledgment)
  async handleMessageAck(message, ack) {
    try {
      const waMessageId = message.id._serialized;
      
      console.log(`📨 Status da mensagem: ${ack} (${waMessageId})`);
      
      // Usar o serviço de status para atualizar
      await this.messageStatusService.updateMessageStatus(waMessageId, ack);
      
    } catch (error) {
      console.error('❌ Erro ao processar status da mensagem:', error);
    }
  }

  // Processar mensagem revogada
  async handleMessageRevoke(message) {
    try {
      const waMessageId = message.id._serialized;
      console.log(`🗑️ Mensagem revogada: ${waMessageId}`);
      
      // Usar o serviço de status para atualizar
      await this.messageStatusService.updateMessageStatus(waMessageId, -1, 'revoked');
      
    } catch (error) {
      console.error('❌ Erro ao processar mensagem revogada:', error);
    }
  }

  // Processar mensagem recebida
  async handleIncomingMessage(message) {
    console.log('🚀 INICIANDO handleIncomingMessage');
    try {
      console.log('📞 Obtendo chat da mensagem...');
      const chat = await message.getChat();
      const isGroup = chat.isGroup;
      
      let contactNumber = null;
      let contactName = null;
      let groupId = null;
      let conversationType = 'individual';
      
      console.log(`🔍 Debug mensagem: isGroup=${isGroup}, chat.name=${chat.name || 'Sem nome'}, chat.id=${chat.id._serialized}`);
      
      if (isGroup) {
        // É um grupo
        groupId = chat.id._serialized;
        contactName = chat.name || `Grupo ${groupId}`;
        conversationType = 'group';
        console.log(`📨 Mensagem recebida de GRUPO ${contactName} (${groupId}): ${message.body}`);
        console.log(`🔍 Debug grupo - groupId: ${groupId}, contactName: ${contactName}, conversationType: ${conversationType}`);
      } else {
        // É conversa individual
        const contact = await message.getContact();
        contactNumber = String(contact.number).replace(/\D/g, ''); // Normalizar número
        contactName = contact.name || contact.pushname || contactNumber;
        conversationType = 'individual';
        console.log(`📨 Mensagem recebida de ${contactName} (${contactNumber}): ${message.body}`);
        console.log(`🔍 Debug individual - contactNumber: ${contactNumber}, contactName: ${contactName}, conversationType: ${conversationType}`);
      }

      // Usar user_id fixo para evitar conversas duplicadas
      const SYSTEM_USER_ID = 1; // ID do admin/diego@larroyd.ind.br
      
      // Criar ou obter conversa única
      let conversation;
      
      if (isGroup) {
        console.log(`🔍 Buscando conversa de grupo - Group ID: ${groupId}`);
        conversation = await Conversation.findByUserAndGroup(SYSTEM_USER_ID, groupId);
        console.log(`🔍 Conversa de grupo encontrada:`, conversation ? `ID ${conversation.id}` : 'Não encontrada');
      } else {
        console.log(`🔍 Buscando conversa individual - Contact: ${contactNumber}`);
        conversation = await Conversation.findByUserAndContact(SYSTEM_USER_ID, contactNumber);
        console.log(`🔍 Conversa individual encontrada:`, conversation ? `ID ${conversation.id}` : 'Não encontrada');
      }
      
      if (!conversation) {
        console.log(`🔍 Criando nova conversa - Tipo: ${conversationType}, Group ID: ${groupId}, Contact: ${contactName}`);
        conversation = await Conversation.create({
          user_id: SYSTEM_USER_ID,
          contact_number: contactNumber,
          contact_name: contactName,
          conversation_type: conversationType,
          group_id: groupId
        });
        console.log(`✅ Nova conversa criada: ${contactName} (${conversationType}) - ID: ${conversation.id}`);
      } else {
        // Atualizar nome do contato se necessário
        if (conversation.contact_name !== contactName) {
          await conversation.updateContactName(contactName);
        }
      }

      // Verificar se a mensagem já existe
      const existingMessage = await Message.findByMessageId(message.id._serialized);
      if (existingMessage) {
        console.log(`⚠️ Mensagem ${message.id._serialized} já existe, pulando...`);
        return;
      }

      // Verificar se já processamos esta mensagem nesta execução
      if (this.processedMessages && this.processedMessages.has(message.id._serialized)) {
        console.log(`⚠️ Mensagem ${message.id._serialized} já processada nesta execução, pulando...`);
        return;
      }

      // Marcar mensagem como processada
      if (!this.processedMessages) {
        this.processedMessages = new Set();
      }
      this.processedMessages.add(message.id._serialized);

      // Obter informações do remetente
      let senderName = null;
      let senderNumber = null;
      
      if (isGroup) {
        // Para grupos, obter informações do remetente da mensagem
        try {
          const contact = await message.getContact();
          senderNumber = contact.number;
          senderName = contact.name || contact.pushname || contactNumber;
          console.log(`👤 Remetente do grupo: ${senderName} (${senderNumber})`);
        } catch (error) {
          console.log('⚠️ Erro ao obter informações do remetente do grupo:', error.message);
          senderName = 'Usuário';
          senderNumber = 'Desconhecido';
        }
      } else {
        // Para conversas individuais, usar as informações já obtidas
        senderName = contactName;
        senderNumber = contactNumber;
      }

      // Processar mídia se existir
      let mediaInfo = null;
      const hasMedia = message.hasMedia || false;
      const messageType = message.type || 'text';
      
      if (hasMedia) {
        console.log('🎵 Processando mídia...');
        console.log('🎵 Tipo da mensagem:', messageType);
        console.log('🎵 hasMedia:', hasMedia);
        mediaInfo = await this.downloadMedia(message);
        console.log('🎵 MediaInfo resultante:', mediaInfo);
      }
      
      // Obter conteúdo da mensagem - TRATAR ÁUDIO CORRETAMENTE
      let content = message.body || '';
      if (hasMedia) {
        // Se for mídia, definir conteúdo apropriado
        if (messageType === 'ptt' || messageType === 'audio' || messageType === 'voice') {
          content = '[Áudio]'; // Áudio - sempre mostrar [Áudio]
        } else if (messageType === 'image') {
          content = message.body || '[Imagem]';
        } else if (messageType === 'video') {
          content = message.body || '[Vídeo]';
        } else if (messageType === 'document') {
          content = message.body || '[Documento]';
        } else if (messageType === 'sticker') {
          content = '[Figurinha]';
        } else {
          content = message.body || '[Mídia]';
        }
        console.log(`📱 Mensagem de mídia detectada: ${content} (tipo: ${messageType})`);
      }

      // Salvar mensagem
      // IMPORTANTE: message_type deve estar em MINÚSCULAS para o frontend reconhecer
      const messageData = {
        conversation_id: conversation.id,
        user_id: SYSTEM_USER_ID,
        message_id: message.id._serialized,
        content: content, // Para áudio, será '[Áudio]'
        message_type: (messageType || 'text').toLowerCase(), // Sempre minúsculas
        is_from_user: false, // MENSAGEM RECEBIDA - sempre false
        sender_name: senderName,
        sender_number: senderNumber,
        timestamp: new Date(message.timestamp * 1000),
        status: 'received',
        media_url: mediaInfo ? mediaInfo.url : null,
        media_filename: mediaInfo ? mediaInfo.fileName : null,
        media_size: mediaInfo ? mediaInfo.size : null,
        media_mime_type: mediaInfo ? mediaInfo.mimeType : null,
        media_width: mediaInfo ? mediaInfo.width : null,
        media_height: mediaInfo ? mediaInfo.height : null,
        media_duration_sec: mediaInfo ? mediaInfo.durationSec : null,
        media_thumbnail_url: mediaInfo ? mediaInfo.thumbnailUrl : null,
        media_poster_url: mediaInfo ? mediaInfo.posterUrl : null
      };
      
      console.log('💾 Salvando mensagem RECEBIDA:', {
        content: content.substring(0, 50),
        message_type: messageType,
        has_media: hasMedia,
        is_from_user: messageData.is_from_user,
        status: messageData.status
      });

      try {
        await Message.create(messageData);
      } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT' && error.message.includes('UNIQUE constraint failed: messages.message_id')) {
          console.log(`⚠️ Mensagem ${message.id._serialized} já existe no banco, pulando...`);
          return;
        }
        throw error;
      }

      // Atualizar última mensagem da conversa (usar content processado, não message.body)
      await conversation.updateLastMessage(content, new Date(message.timestamp * 1000), false);
      
      // Recarregar conversa para garantir last_message atualizado
      const updatedConversation = await Conversation.findById(conversation.id);
      
        // Atualizar updated_at da conversa para que apareça no topo da lista
      await dbUtils.run(
        'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [conversation.id]
      );
      console.log('✅ updated_at da conversa atualizado');

      // Emitir mensagem via Socket.IO IMEDIATAMENTE (sem delays)
      if (global.io) {
        // Garantir que o last_message está atualizado no objeto da conversa
        const conversationJSON = updatedConversation ? updatedConversation.toJSON() : conversation.toJSON();
        conversationJSON.last_message = content; // FORÇAR o conteúdo processado (ex: '[Áudio]')
        
        const messagePayload = {
          conversation_id: conversation.id,
          conversation: conversationJSON,
          message: messageData,
          user_id: SYSTEM_USER_ID,
          timestamp: new Date().toISOString()
        };
        
        // Emitir IMEDIATAMENTE para todos os usuários conectados
        global.io.emit('new-message', messagePayload);
        global.io.emit('message-received', messagePayload);
        global.io.emit('instant-message', messagePayload); // Evento adicional para máxima velocidade
        
        // Emitir evento para atualizar lista de conversas com last_message correto
        global.io.emit('conversation-updated', {
          conversation: conversationJSON, // Garantir que tem last_message = '[Áudio]'
          message: messagePayload.message,
          timestamp: new Date().toISOString()
        });
        
        console.log(`⚡ MENSAGEM EMITIDA INSTANTANEAMENTE:`, messageData.content);
        console.log(`📋 LISTA DE CONVERSAS ATUALIZADA:`, conversation.contact_name);
        console.log(`📝 Última mensagem da conversa:`, conversationJSON.last_message);
      }

    } catch (error) {
      console.error('❌ Erro ao processar mensagem recebida:', error);
    }
  }

  // Processar confirmação de mensagem
  async handleMessageAck(message, ack) {
    try {
      const dbMessage = await Message.findByMessageId(message.id._serialized);
      if (dbMessage) {
        await dbMessage.updateStatus(ack);
      }
    } catch (error) {
      console.error('❌ Erro ao processar ACK da mensagem:', error);
    }
  }

  // Baixar mídia da mensagem
  async downloadMedia(message) {
    try {
      if (!message.hasMedia) return null;
      
      const media = await message.downloadMedia();
      if (!media || !media.mimetype) {
        console.log('⚠️ Mídia não disponível ou sem mimetype');
        return null;
      }
      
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
      let fileExtension = media.mimetype.split('/')[1] || 'bin';
      // Remover tudo após ponto-e-vírgula ou espaço (ex: "ogg; codecs=opus" -> "ogg")
      fileExtension = fileExtension.split(';')[0].trim();
      fileExtension = fileExtension.split(' ')[0].trim();
      
      const messageType = message.type || 'media';
      
      // Usar prefixo baseado no tipo
      let prefix = 'media';
      if (messageType === 'ptt' || messageType === 'audio' || messageType === 'voice') {
        prefix = 'audio';
      } else if (messageType === 'image') {
        prefix = 'image';
      } else if (messageType === 'video') {
        prefix = 'video';
      } else if (messageType === 'document') {
        prefix = 'document';
      }
      
      const fileName = `${prefix}_${Date.now()}_${message.id._serialized.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
      const filePath = path.join(uploadPath, fileName);
      
      // Converter base64 para buffer e salvar (mais confiável que string direta)
      const buffer = Buffer.from(media.data, 'base64');
      fs.writeFileSync(filePath, buffer);
      
      // Retornar objeto com informações completas
      return {
        url: `/media/${fileName}`,
        mimeType: media.mimetype,
        fileName: fileName,
        filePath: filePath,
        size: media.data ? Buffer.from(media.data, 'base64').length : null
      };
    } catch (error) {
      console.error('❌ Erro ao baixar mídia:', error);
      return null;
    }
  }

  // Sistema de mensagens instantâneas (1 segundo)
  async startInstantMessageSync() {
    console.log('⚡ Iniciando sistema de mensagens instantâneas...');
    
    // Verificar mensagens a cada 1 segundo
    setInterval(async () => {
      try {
        if (this.isReady && this.client) {
          // Aqui você pode adicionar lógica para processar mensagens pendentes
          // Por exemplo, verificar fila de mensagens para enviar
          await this.processInstantMessages();
        }
      } catch (error) {
        console.error('❌ Erro no processamento instantâneo:', error.message);
      }
    }, 1000); // 1 segundo
  }

  // Processar mensagens instantâneas
  async processInstantMessages() {
    // Implementar lógica de processamento de mensagens pendentes
    // Por exemplo, verificar fila de automação, mensagens agendadas, etc.
    // Por enquanto, apenas um placeholder
  }

  // Aguardar WhatsApp estar pronto (versão mais tolerante)
  async waitForReady(timeout = 5000) { // Reduzido para mensagens instantâneas
    console.log('⏳ Aguardando WhatsApp estar pronto...');
    const startTime = Date.now();
    
    while ((Date.now() - startTime) < timeout) {
      // Verificar se está pronto e tem sendMessage (essencial para mensagens)
      if (this.isReady && this.client && this.client.sendMessage) {
        console.log('✅ WhatsApp está pronto!');
        return;
      }
      
      console.log(`⏳ Aguardando... Estado: isReady=${this.isReady}, hasClient=${!!this.client}, hasSendMessage=${!!(this.client && this.client.sendMessage)}`);
      await new Promise(resolve => setTimeout(resolve, 500)); // Mais frequente
    }
    
    // Se não ficou pronto, mas tem sendMessage, continuar mesmo assim (para mensagens instantâneas)
    if (this.client && this.client.sendMessage) {
      console.log('⚠️ WhatsApp não ficou totalmente pronto, mas sendMessage disponível - continuando...');
      return;
    }
    
    // Log detalhado do estado final
    console.log('🔍 Estado final do WhatsApp:', {
      isReady: this.isReady,
      isConnected: this.isConnected,
      hasClient: !!this.client,
      clientKeys: this.client ? Object.keys(this.client).slice(0, 10) : 'N/A'
    });
    
    throw new Error(`WhatsApp não ficou pronto em ${timeout}ms`);
  }

  // Enviar mensagem (versão definitiva com ConnectionManager)
  async sendMessage(userId, targetId, isGroup = false, content, messageType = 'text', caption = null, replyToMessageId = null, filePath = null, skipDatabaseSave = false) {
    console.log('⚡ [DEFINITIVE] Enviando mensagem com ConnectionManager...');
    console.log('📤 Parâmetros:', { userId, targetId, isGroup, content: content?.substring(0, 50), messageType, filePath });
    
    // Verificar se o WhatsApp está pronto
    const { ensureReady } = require('./whatsapp');
    const isReady = await ensureReady({ timeoutMs: 10000 });
    if (!isReady) {
      throw new Error('WhatsApp não está pronto para enviar mensagens');
    }
    
    // Usar fila para garantir concorrência 1
    return global.whatsappSendQueue.enqueue(() => this._sendMessageInternal({
      userId, targetId, isGroup, content, messageType, caption, replyToMessageId, filePath, skipDatabaseSave
    }));
  }

  async _sendMessageInternal({ userId, targetId, isGroup, content, messageType, caption, replyToMessageId, filePath, skipDatabaseSave }) {
    const startTime = Date.now();
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const jid = isGroup
      ? (/@g\.us$/.test(targetId) ? targetId : `${targetId}@g.us`)
      : (/@c\.us$/.test(targetId) ? targetId : `${String(targetId).replace(/\D/g,'')}@c.us`);
    
    const logContext = {
      messageId,
      jid,
      messageType: messageType || 'text',
      contentLength: content ? content.length : 0,
      isGroup,
      userId,
      attempt: 1
    };
    
    try {
      // Iniciar operação ativa
      startOperation();
      
      console.log('📤 [SEND] Iniciando envio:', logContext);
      
      // 0) readiness gate
      const ok = await ensureReady({ timeoutMs: 30000 });
      if (!ok) throw new Error('WhatsApp iniciando (sem READY)');

      // 1) captura referência única
      let cliRef = this.client;
      if (!cliRef) throw new Error('Client não inicializado');

      // 2) saúde do client antes de enviar
      if (!(await isClientHealthy(cliRef))) {
        console.log('⚠️ Cliente não saudável, reconectando...');
        await this.reconnect();
        cliRef = this.client;
        
        // Verificar novamente após reconexão
        if (!(await isClientHealthy(cliRef))) {
          throw new Error('Cliente não ficou saudável após reconexão');
        }
      }

      // 3) Verificar se sendMessage está disponível
      if (!cliRef.sendMessage || typeof cliRef.sendMessage !== 'function') {
        throw new Error('Método sendMessage não disponível no cliente');
      }

      // 4) jid normalizado
      const chatId = isGroup
        ? (/@g\.us$/.test(targetId) ? targetId : `${targetId}@g.us`)
        : (/@c\.us$/.test(targetId) ? targetId : `${String(targetId).replace(/\D/g,'')}@c.us`);

      console.log(`📱 Chat ID normalizado: ${chatId}`);

      // 5) Rate limiting - aguardar se necessário
      console.log(`⏳ Verificando rate limits para ${chatId}...`);
      await rateLimiter.waitUntilCanSend(chatId);
      console.log(`✅ Rate limits OK para ${chatId}`);

      // Obter conversa (usar user_id fixo para evitar conversas duplicadas)
      const SYSTEM_USER_ID = 1; // ID do admin/diego@larroyd.ind.br
      let conversation;
      
      if (isGroup) {
        // Para grupos - buscar conversa existente ou criar básica
        conversation = await Conversation.findByUserAndGroup(SYSTEM_USER_ID, targetId);
        
        if (!conversation) {
          console.log('📝 Criando conversa de grupo básica');
          conversation = await Conversation.create({
            user_id: SYSTEM_USER_ID,
            contact_number: null,
            contact_name: `Grupo ${targetId}`,
            conversation_type: 'group',
            group_id: targetId
          });
        }
      } else {
        // Para contatos individuais - usar número limpo (sem @c.us) para buscar/criar conversa
        const cleanNumber = String(targetId).replace(/\D/g, '');
        conversation = await Conversation.findByUserAndContact(SYSTEM_USER_ID, cleanNumber);
        
        if (!conversation) {
          console.log('📝 Criando conversa individual básica');
          conversation = await Conversation.create({
            user_id: SYSTEM_USER_ID,
            contact_number: cleanNumber,
            contact_name: cleanNumber, // Será atualizado quando receber mensagem com nome
            conversation_type: 'individual'
          });
        }
      }

      // chatId já foi normalizado acima

      // (Opcional) Pular isRegisteredUser para reduzir a chance de Protocol error
      // Se quiser manter a checagem, trate sessão fechada e re-tente UMA vez:
      if (!isGroup) {
        try {
          const ok = await cliRef.isRegisteredUser(chatId);
          if (!ok) throw new Error('Número não registrado no WhatsApp');
        } catch (e) {
          if (isSessionClosedError(e)) {
            await this.reconnect();
            const { ensureReady } = require('./whatsapp');
            await ensureReady({ timeoutMs: 30000 });
            cliRef = this.client;
            const ok = await cliRef.isRegisteredUser(chatId);
            if (!ok) throw new Error('Número não registrado no WhatsApp');
          } else {
            throw e;
          }
        }
      }

      let sentMessage;
      let messageId;
      let ack;

      // Buscar replyToMessage se necessário
      let replyToMessage = null;
      if (replyToMessageId) {
        console.log('💬 Enviando como resposta para mensagem:', replyToMessageId);
        const originalMessage = await dbUtils.get(
          'SELECT message_id FROM messages WHERE id = ?', 
          [replyToMessageId]
        );
        if (originalMessage && originalMessage.message_id) {
          replyToMessage = originalMessage.message_id;
          console.log('📎 Referenciando mensagem original:', replyToMessage);
        }
      }

      // Enviar mensagem usando o cliente diretamente (mais confiável)
      console.log(`📤 Enviando mensagem diretamente via cliente...`);
      
      if (messageType === 'text') {
        console.log(`📝 Enviando texto: "${content}"`);
        sentMessage = await cliRef.sendMessage(chatId, String(content || ''), { 
          quotedMessageId: replyToMessage 
        });
        messageId = sentMessage?.id?._serialized;
        ack = sentMessage?.ack;
      } else if (messageType === 'audio') {
        const mediaPath = filePath || content;
        console.log(`🎵 Enviando áudio: ${mediaPath}`);
        const media = require('whatsapp-web.js').MessageMedia.fromFilePath(mediaPath);
        sentMessage = await cliRef.sendMessage(chatId, media, { 
          quotedMessageId: replyToMessage,
          sendAudioAsVoice: true
        });
        messageId = sentMessage?.id?._serialized;
        ack = sentMessage?.ack;
      } else if (messageType === 'image' || messageType === 'video' || messageType === 'document') {
        const mediaPath = filePath || content;
        console.log(`📎 Enviando mídia: ${mediaPath}`);
        const media = require('whatsapp-web.js').MessageMedia.fromFilePath(mediaPath);
        sentMessage = await cliRef.sendMessage(chatId, media, { 
          quotedMessageId: replyToMessage,
          caption: caption
        });
        messageId = sentMessage?.id?._serialized;
        ack = sentMessage?.ack;
      } else {
        // fallback: trata como texto
        console.log(`📝 Enviando como texto (fallback): "${content}"`);
        sentMessage = await cliRef.sendMessage(chatId, String(content || ''), { 
          quotedMessageId: replyToMessage 
        });
        messageId = sentMessage?.id?._serialized;
        ack = sentMessage?.ack;
      }

      console.log(`✅ Mensagem enviada com sucesso! ID: ${messageId}, ACK: ${ack}`);

      const latency = Date.now() - startTime;
      console.log('✅ [SEND] Mensagem enviada com sucesso:', {
        ...logContext,
        latency_ms: latency,
        wa_message_id: messageId,
        status: 'sent'
      });

      // Registrar métricas de sucesso
      recordMessageSent({
        messageType: messageType || 'text',
        status: 'sent',
        userId: userId || SYSTEM_USER_ID,
        duration: latency
      });

      // Obter informações do remetente (usuário do sistema)
      const systemUser = await dbUtils.get('SELECT username, email FROM users WHERE id = ?', [SYSTEM_USER_ID]);
      const senderName = systemUser ? systemUser.username : 'Sistema';
      const senderNumber = this.phoneNumber || 'Sistema';

      // Salvar mensagem no banco com status inicial 'sending'
      const messageData = {
        conversation_id: conversation.id,
        user_id: SYSTEM_USER_ID,
        message_id: messageId,
        content: content,
        message_type: messageType,
        is_from_user: true, // MENSAGEM ENVIADA - sempre true
        sender_name: senderName,
        sender_number: senderNumber,
        timestamp: new Date(),
        status: 'sending', // Status inicial como 'sending'
        // Novos campos para status
        ack: 0, // ACK_PENDING (0 tracinhos) - será atualizado após envio
        wa_message_id: null, // Será preenchido após envio real
        reply_to_message_id: replyToMessageId
      };
    
      console.log('💾 Salvando mensagem ENVIADA:', {
        content: content.substring(0, 50),
        is_from_user: messageData.is_from_user,
        status: messageData.status,
        reply_to_message_id: messageData.reply_to_message_id
      });

      let dbMessage = null;
      
      if (!skipDatabaseSave) {
        dbMessage = await Message.create(messageData);
        
        // Atualizar status para 'sent' após envio bem-sucedido usando o serviço
        if (messageId) {
          await this.messageStatusService.markAsSent(dbMessage.id, messageId, ack || 1);
          console.log('✅ Status atualizado para sent com wa_message_id:', messageId);
        }
        
        // Atualizar última mensagem da conversa
        await conversation.updateLastMessage(content, new Date(), true);
      } else {
        console.log('⏭️ Pulando salvamento no banco (já foi salvo pelo caller)');
      }

      // Emitir mensagem enviada via WebSocket
      if (global.io) {
        const messagePayload = {
          conversation_id: conversation.id,
          conversation: conversation.toJSON(),
          message: dbMessage ? dbMessage.toJSON() : {
            id: messageId,
            content: content,
            message_type: messageType,
            is_from_user: true,
            timestamp: new Date(),
            status: 'sent',
            ack: ack || 1,
            wa_message_id: messageId,
            media_url: messageType === 'media' ? (filePath || content) : null
          },
          user_id: SYSTEM_USER_ID,
          timestamp: new Date().toISOString()
        };
        
        // Emitir para todos os usuários conectados
        global.io.emit('new-message', messagePayload);
        global.io.emit('message-sent', messagePayload);
        
        // Emitir status da mensagem para atualizar frontend
        global.io.emit('message-status-update', {
          messageId: messageId,
          ack: ack || 1,
          status: 'sent',
          conversationId: conversation.id,
          timestamp: new Date().toISOString()
        });
        
        console.log(`📡 Mensagem enviada emitida via WebSocket:`, content);
      }

      return {
        success: true,
        message: dbMessage ? dbMessage.toJSON() : null,
        conversation: conversation.toJSON()
      };

    } catch (error) {
      const latency = Date.now() - startTime;
      const errorType = isSessionClosedError(error) ? 'session_closed' : 
                       isTimeoutError(error) ? 'timeout' :
                       isFatalError(error) ? 'fatal' : 'unknown';
      
      console.error('❌ [SEND] Erro ao enviar mensagem:', {
        ...logContext,
        latency_ms: latency,
        error_type: errorType,
        error_message: error.message,
        status: 'failed'
      });

      // Registrar métricas de falha
      recordMessageFailed({
        errorType: errorType,
        retryCount: 0, // Primeira tentativa
        userId: userId || SYSTEM_USER_ID
      });
      
      // mapeia erro para UI e persiste status "error"
      throw new Error('Falha ao enviar mensagem');
    } finally {
      // Finalizar operação ativa
      endOperation();
    }
  }

  // Obter status da conexão
  getStatus() {
    return {
      connected: WA_STATE === 'ready' || WA_STATE === 'initializing',
      ready: WA_STATE === 'ready',
      phoneNumber: this.phoneNumber,
      qrCode: this.qrCode,
      state: WA_STATE
    };
  }

  // Desconectar
  async disconnect() {
    if (this.client) {
      // Limpar intervalos de monitoramento
      if (this.connectionInterval) {
        clearInterval(this.connectionInterval);
        this.connectionInterval = null;
      }
      if (this.heartbeatInterval) {
        clearInterval(this.heartbeatInterval);
        this.heartbeatInterval = null;
      }
      
      await this.client.destroy();
      this.isConnected = false;
      this.isReady = false;
      this.phoneNumber = null;
      this.qrCode = null;
      
      await this.updateSystemConfig('whatsapp_connected', 'false');
      await this.updateSystemConfig('whatsapp_phone', '');
    }
  }

  // Iniciar sincronização de mensagens
  async startMessageSync() {
    if (!this.messageSync) {
      console.log('⚠️ Serviço de sincronização não inicializado');
      return;
    }

    try {
      console.log('🔄 Verificando mensagens não sincronizadas...');
      const stats = await this.messageSync.checkUnsyncedMessages();
      
      if (stats.needsSync) {
        console.log(`📱 Encontrados ${stats.unsyncedChats} chats não sincronizados`);
        console.log('🔄 Iniciando sincronização...');
        await this.messageSync.startFullSync();
      } else {
        console.log('✅ Todas as mensagens já estão sincronizadas');
      }
    } catch (error) {
      console.error('❌ Erro ao iniciar sincronização:', error);
    }
  }

  // Iniciar sincronização constante
  startConstantSync() {
    if (!this.messageSync) {
      console.log('⚠️ Serviço de sincronização não inicializado');
      return;
    }
    
    console.log('🔄 Ativando sincronização constante de mensagens...');
    this.messageSync.startConstantSync();
  }

  // Iniciar sincronização em tempo real (DESABILITADO TEMPORARIAMENTE)
  startRealtimeSync() {
    console.log('⚠️ RealtimeSync desabilitado temporariamente para evitar instabilidade');
      return;
    
    // if (!this.realtimeSync) {
    //   console.log('⚠️ Serviço de sincronização em tempo real não inicializado');
    //   return;
    // }
    
    // console.log('⚡ Ativando sincronização em tempo real...');
    // this.realtimeSync.start();
  }

  // Parar sincronização em tempo real
  stopRealtimeSync() {
    if (this.realtimeSync) {
      this.realtimeSync.stop();
    }
  }

  // Parar sincronização constante
  stopConstantSync() {
    if (this.messageSync) {
      this.messageSync.stopConstantSync();
    }
  }

  // Sincronizar mensagens de um período específico
  async syncMessagesByDateRange(startDate, endDate) {
    if (!this.messageSync) {
      throw new Error('Serviço de sincronização não inicializado');
    }

    return await this.messageSync.syncMessagesByDateRange(startDate, endDate);
  }

  // Obter estatísticas de sincronização
  getSyncStats() {
    if (!this.messageSync) {
      return { isSyncing: false, progress: { total: 0, processed: 0, errors: 0 } };
    }

    return this.messageSync.getSyncStats();
  }

  // Forçar sincronização completa
  async forceFullSync() {
    if (!this.messageSync) {
      throw new Error('Serviço de sincronização não inicializado');
    }

    console.log('🔄 Forçando sincronização completa...');
    return await this.messageSync.startFullSync();
  }

  // Atualizar configuração do sistema
  async updateSystemConfig(key, value) {
    try {
      const { dbUtils } = require('../database/database');
      await dbUtils.run(
        'UPDATE system_config SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?',
        [value, key]
      );
    } catch (error) {
      console.error('❌ Erro ao atualizar configuração:', error);
    }
  }

  // Configurar reconexão automática e manutenção de sessão
  setupAutoReconnection() {
    console.log('🔧 Configurando sistema de manutenção de sessão...');
    
    // Verificar saúde da sessão a cada 30 segundos
    this.healthCheckInterval = setInterval(async () => {
      try {
        if (this.client && this.client.info) {
          // Testar se a sessão está respondendo
          await this.client.getState();
          console.log('💚 Sessão WhatsApp saudável');
        } else {
          console.log('⚠️ Sessão WhatsApp não detectada, tentando reconectar...');
          await this.reconnect();
        }
      } catch (error) {
        if (error.message.includes('Session closed') || error.message.includes('Protocol error')) {
          console.log('🔄 Sessão fechada detectada, reconectando...');
          await this.reconnect();
        }
      }
    }, 30000);

    // Ping periódico para manter a sessão ativa (a cada 5 minutos)
    this.keepAliveInterval = setInterval(async () => {
      try {
        if (this.client && this.client.info) {
          // Fazer um ping simples para manter a sessão ativa
          await this.client.getState();
          console.log('🏓 Keep-alive ping enviado');
        }
      } catch (error) {
        console.log('⚠️ Keep-alive falhou:', error.message);
      }
    }, 300000); // 5 minutos

    console.log('✅ Sistema de manutenção de sessão configurado');
  }

  // Método de reconexão
  async reconnect() {
    try {
      console.log('🔄 Iniciando processo de reconexão...');
      
      // Parar sincronização atual
      if (this.messageSync) {
        this.messageSync.stopConstantSync();
      }
      if (this.realtimeSync) {
        this.realtimeSync.stop();
      }
      
      // Limpar cliente atual
      if (this.client) {
        try {
          await this.client.destroy();
        } catch (e) {
          // Ignorar erros de destroy
        }
        this.client = null;
      }
      
      // Reinicializar
      await this.initialize();
      
      // Restartar sincronização após 5 segundos
      setTimeout(() => {
        if (this.messageSync) {
          this.messageSync.startConstantSync();
          console.log('🔄 Sincronização reiniciada após reconexão');
        }
        if (this.realtimeSync) {
          this.realtimeSync.start();
          console.log('⚡ Sincronização em tempo real reiniciada após reconexão');
        }
      }, 5000);
      
      console.log('✅ Reconexão concluída com sucesso');
      
    } catch (error) {
      console.error('❌ Erro na reconexão:', error.message);
      
      // Tentar novamente em 30 segundos
      setTimeout(() => {
        console.log('🔄 Tentando reconexão novamente...');
        this.reconnect();
      }, 30000);
    }
  }

  // Limpar intervalos ao destruir
  destroy() {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }
    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
    }
    if (this.messageSync) {
      this.messageSync.stopConstantSync();
    }
    if (this.realtimeSync) {
      this.realtimeSync.stop();
    }
    if (this.messageStatusService) {
      this.messageStatusService.stopMonitoring();
    }
  }

  // Sincronizar e baixar mídias faltantes
  async syncAndDownloadMissingMedia(limit = 100, maxDays = 30) {
    try {
      console.log('🔄 Iniciando sincronização de mídias faltantes...');
      
      // Aguardar cliente estar pronto
      await ensureReady({ timeoutMs: 15000 });
      const client = this.client || clientInstance;
      
      if (!client) {
        throw new Error('Cliente WhatsApp não está disponível');
      }
      
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      
      // Calcular data limite
      const dateLimit = new Date();
      dateLimit.setDate(dateLimit.getDate() - maxDays);
      
      // Buscar mensagens com mídia mas sem media_url baixada
      const messagesWithoutMedia = await prisma.message.findMany({
        where: {
          OR: [
            {
              messageType: { in: ['PTT', 'AUDIO', 'IMAGE', 'VIDEO', 'DOCUMENT', 'MEDIA'] },
              mediaUrl: null
            },
            {
              messageType: { in: ['PTT', 'AUDIO', 'IMAGE', 'VIDEO', 'DOCUMENT', 'MEDIA'] },
              mediaUrl: ''
            }
          ],
          timestamp: {
            gte: dateLimit
          },
          messageId: {
            not: null
          }
        },
        orderBy: {
          timestamp: 'desc'
        },
        take: limit,
        include: {
          conversation: true
        }
      });
      
      console.log(`📋 Encontradas ${messagesWithoutMedia.length} mensagens com mídia faltante`);
      
      let successCount = 0;
      let errorCount = 0;
      const results = [];
      
      for (const dbMessage of messagesWithoutMedia) {
        try {
          console.log(`\n📥 Processando mensagem: ${dbMessage.messageId?.substring(0, 20)}...`);
          
          // Buscar mensagem no WhatsApp pelo ID
          const waMessage = await this.fetchMessageById(client, dbMessage.messageId);
          
          if (!waMessage) {
            console.log(`⚠️ Mensagem não encontrada no WhatsApp: ${dbMessage.messageId}`);
            errorCount++;
            results.push({
              messageId: dbMessage.messageId,
              success: false,
              error: 'Mensagem não encontrada no WhatsApp'
            });
            continue;
          }
          
          // Verificar se tem mídia
          if (!waMessage.hasMedia) {
            console.log(`⚠️ Mensagem não tem mídia: ${dbMessage.messageId}`);
            // Atualizar no banco para não processar novamente
            await prisma.message.update({
              where: { id: dbMessage.id },
              data: { messageType: 'TEXT' }
            });
            continue;
          }
          
          // Baixar mídia
          console.log(`⬇️ Baixando mídia da mensagem...`);
          const mediaInfo = await this.downloadMedia(waMessage);
          
          if (!mediaInfo) {
            console.log(`⚠️ Não foi possível baixar mídia: ${dbMessage.messageId}`);
            errorCount++;
            results.push({
              messageId: dbMessage.messageId,
              success: false,
              error: 'Erro ao baixar mídia'
            });
            continue;
          }
          
          // Atualizar mensagem no banco
          await prisma.message.update({
            where: { id: dbMessage.id },
            data: {
              mediaUrl: mediaInfo.url || mediaInfo,
              mediaMimeType: mediaInfo.mimeType || null,
              mediaFilename: mediaInfo.fileName || path.basename(mediaInfo.url || mediaInfo)
            }
          });
          
          // Emitir atualização via WebSocket
          if (global.io) {
            const messageTypeLower = (dbMessage.messageType || '').toLowerCase();
            const isAudio = (messageTypeLower === 'ptt' || messageTypeLower === 'audio' || messageTypeLower === 'voice');
            
            // 🔥 CRÍTICO: Limpar URLs e filenames antes de enviar
            let cleanUrl = mediaInfo.url || mediaInfo || '';
            if (typeof cleanUrl === 'string') {
              cleanUrl = cleanUrl.replace(/; codecs=[^/]*/g, '').trim();
              cleanUrl = cleanUrl.replace(/codecs=[^/]*/g, '').trim();
            }
            
            let cleanFileName = mediaInfo.fileName || path.basename(cleanUrl) || '';
            if (typeof cleanFileName === 'string') {
              cleanFileName = cleanFileName.replace(/; codecs=[^.]*/g, '').trim();
              cleanFileName = cleanFileName.replace(/codecs=[^.]*/g, '').trim();
            }
            
            let cleanMimeType = mediaInfo.mimeType || null;
            if (cleanMimeType && typeof cleanMimeType === 'string') {
              cleanMimeType = cleanMimeType.replace(/; codecs=[^/]*/g, '').trim();
            }
            
            global.io.emit('message-media-updated', {
              messageId: dbMessage.messageId,
              media_url: cleanUrl, // 🔥 URL LIMPA
              mediaUrl: cleanUrl, // Também enviar em camelCase
              media_mime_type: cleanMimeType, // 🔥 MIMETYPE LIMPO
              mediaMimeType: cleanMimeType, // Também enviar em camelCase
              media_filename: cleanFileName, // 🔥 FILENAME LIMPO
              mediaFilename: cleanFileName, // Também enviar em camelCase
              message: {
                id: dbMessage.id,
                message_id: dbMessage.messageId,
                conversation_id: dbMessage.conversationId,
                message_type: messageTypeLower,
                media_url: cleanUrl, // 🔥 URL LIMPA
                is_audio: isAudio
              }
            });
          }
          
          successCount++;
          console.log(`✅ Mídia baixada com sucesso: ${mediaInfo.url || mediaInfo}`);
          results.push({
            messageId: dbMessage.messageId,
            success: true,
            mediaUrl: mediaInfo.url || mediaInfo
          });
          
          // Pequeno delay para não sobrecarregar
          await new Promise(resolve => setTimeout(resolve, 500));
          
        } catch (error) {
          console.error(`❌ Erro ao processar mensagem ${dbMessage.messageId}:`, error.message);
          errorCount++;
          results.push({
            messageId: dbMessage.messageId,
            success: false,
            error: error.message
          });
        }
      }
      
      await prisma.$disconnect();
      
      console.log(`\n✅ Sincronização concluída!`);
      console.log(`   ✅ Sucesso: ${successCount}`);
      console.log(`   ❌ Erros: ${errorCount}`);
      console.log(`   📊 Total: ${messagesWithoutMedia.length}`);
      
      return {
        success: true,
        processed: messagesWithoutMedia.length,
        successCount,
        errorCount,
        results
      };
      
    } catch (error) {
      console.error('❌ Erro na sincronização de mídias:', error);
      throw error;
    }
  }
  
  // Buscar mensagem pelo ID no WhatsApp
  async fetchMessageById(client, messageId) {
    try {
      // Tentar obter a mensagem usando o cliente
      // Nota: whatsapp-web.js não tem método direto para buscar por ID
      // Vamos tentar buscar pelas conversas mais recentes
      
      // Primeiro, buscar a mensagem no banco para obter o conversationId
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      
      const dbMessage = await prisma.message.findFirst({
        where: { messageId: messageId },
        include: { conversation: true }
      });
      
      if (!dbMessage) {
        await prisma.$disconnect();
        return null;
      }
      
      // Obter chat da conversa
      let chat = null;
      if (dbMessage.conversation.groupId) {
        // É grupo
        const groupId = dbMessage.conversation.groupId.includes('@g.us') 
          ? dbMessage.conversation.groupId 
          : `${dbMessage.conversation.groupId}@g.us`;
        chat = await client.getChatById(groupId);
      } else {
        // É conversa individual
        const contactNumber = dbMessage.conversation.contactNumber;
        const jid = contactNumber.includes('@c.us')
          ? contactNumber
          : `${contactNumber}@c.us`;
        chat = await client.getChatById(jid);
      }
      
      await prisma.$disconnect();
      
      if (!chat) {
        return null;
      }
      
      // Buscar mensagens recentes do chat e procurar pela mensagem
      // Como não há método direto, vamos buscar várias mensagens e filtrar
      const messages = await chat.fetchMessages({ limit: 500 });
      const message = messages.find(m => m.id._serialized === messageId);
      
      return message || null;
      
    } catch (error) {
      console.error(`❌ Erro ao buscar mensagem ${messageId}:`, error.message);
      return null;
    }
  }

}

// Instância singleton
const whatsappService = new WhatsAppService();

// Função wrapper para sincronização que obtém o cliente atual
async function forceSyncNow() {
  try {
    // Aguardar o cliente estar pronto
    await ensureReady({ timeoutMs: 10000 });
    
    // Obter cliente atual
    const client = clientInstance || whatsappService.client;
    
    if (!client) {
      throw new Error('Cliente WhatsApp não está disponível');
    }
    
    console.log('🔄 FORÇANDO SINCRONIZAÇÃO MANUAL...');
    await syncAllConversationsAndMessages(client);
    console.log('✅ SINCRONIZAÇÃO MANUAL CONCLUÍDA!');
    
    return { success: true, message: 'Sincronização executada com sucesso' };
  } catch (error) {
    console.error('❌ Erro na sincronização manual:', error);
    throw error;
  }
}

module.exports = whatsappService;
module.exports.ensureReady = ensureReady;
module.exports.hardReinit = hardReinit;
module.exports.syncAllConversationsAndMessages = syncAllConversationsAndMessages;
module.exports.forceSyncNow = forceSyncNow;
