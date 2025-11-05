const { PrismaClient } = require('@prisma/client');
const path = require('path');
const fs = require('fs');

// Importar serviços do WhatsApp
const whatsappService = require('./services/whatsapp');

const prisma = new PrismaClient();

async function sincronizarMidiasPerdidas() {
  try {
    console.log('\n🔄 SINCRONIZANDO MÍDIAS PERDIDAS\n');
    console.log('='.repeat(60));
    
    // Aguardar WhatsApp estar pronto
    console.log('\n⏳ Aguardando WhatsApp estar pronto...');
    await whatsappService.ensureReady({ timeoutMs: 30000 });
    console.log('✅ WhatsApp está pronto!\n');
    
    const client = whatsappService.getClient();
    if (!client) {
      console.log('❌ Cliente WhatsApp não está disponível!');
      await prisma.$disconnect();
      return;
    }
    
    // Buscar mensagens com mídia dos últimos 7 dias que não têm arquivo físico
    console.log('📋 Buscando mensagens com mídia dos últimos 7 dias...\n');
    
    const seteDiasAtras = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    
    const mensagensComMidia = await prisma.message.findMany({
      where: {
        messageType: {
          in: ['image', 'video', 'audio', 'ptt', 'voice', 'IMAGE', 'VIDEO', 'AUDIO', 'PTT', 'VOICE']
        },
        mediaUrl: {
          not: null
        },
        createdAt: {
          gte: seteDiasAtras
        }
      },
      orderBy: {
        createdAt: 'desc'
      },
      take: 100 // Processar até 100 mensagens por vez
    });
    
    console.log(`📊 Encontradas ${mensagensComMidia.length} mensagens com mídia\n`);
    
    if (mensagensComMidia.length === 0) {
      console.log('✅ Nenhuma mensagem encontrada!\n');
      await prisma.$disconnect();
      return;
    }
    
    const mediaPath = path.join(__dirname, 'public', 'media');
    let processadas = 0;
    let baixadas = 0;
    let falharam = 0;
    let jaExistem = 0;
    
    console.log('='.repeat(60));
    console.log('\n📥 PROCESSANDO MÍDIAS...\n');
    
    for (const msg of mensagensComMidia) {
      try {
        processadas++;
        
        // Verificar se arquivo já existe
        if (msg.mediaUrl) {
          let cleanUrl = msg.mediaUrl.replace(/; codecs=[^/]*/g, '').trim();
          let fileName = msg.mediaFilename || path.basename(cleanUrl);
          fileName = fileName.replace(/; codecs=[^.]*/g, '').trim();
          
          const filePath = path.join(mediaPath, fileName);
          
          if (fs.existsSync(filePath)) {
            const stats = fs.statSync(filePath);
            if (stats.size > 0) {
              console.log(`✅ [${processadas}/${mensagensComMidia.length}] Arquivo já existe: ${fileName}`);
              jaExistem++;
              continue;
            }
          }
        }
        
        console.log(`\n📱 [${processadas}/${mensagensComMidia.length}] Processando mensagem ID: ${msg.id}`);
        console.log(`   MessageId: ${msg.messageId}`);
        console.log(`   Tipo: ${msg.messageType}`);
        console.log(`   Data: ${msg.createdAt.toLocaleString('pt-BR')}`);
        
        // Tentar buscar mensagem do WhatsApp
        try {
          // Extrair chatId do messageId (formato: false_559492198882@c.us_3AE92C6FD760C8C61AED)
          const messageIdParts = msg.messageId.split('_');
          let chatId = null;
          
          if (messageIdParts.length >= 2) {
            // Pegar a parte que contém o número/c.us ou g.us
            const chatPart = messageIdParts[1];
            if (chatPart.includes('@c.us') || chatPart.includes('@g.us')) {
              chatId = chatPart;
            } else {
              // Tentar construir: número@c.us
              chatId = `${chatPart}@c.us`;
            }
          }
          
          if (!chatId) {
            console.log(`   ⚠️ Não foi possível extrair chatId do messageId`);
            falharam++;
            continue;
          }
          
          console.log(`   🔍 Buscando mensagem no chat: ${chatId}`);
          
          const chat = await client.getChatById(chatId);
          if (!chat) {
            console.log(`   ⚠️ Chat não encontrado: ${chatId}`);
            falharam++;
            continue;
          }
          
          // Buscar mensagens recentes do chat
          const messages = await chat.fetchMessages({ limit: 200 });
          const waMessage = messages.find(m => m.id._serialized === msg.messageId);
          
          if (!waMessage) {
            console.log(`   ⚠️ Mensagem não encontrada no chat (pode ter expirado)`);
            falharam++;
            continue;
          }
          
          if (!waMessage.hasMedia) {
            console.log(`   ⚠️ Mensagem não tem mídia`);
            falharam++;
            continue;
          }
          
          console.log(`   ✅ Mensagem encontrada, baixando mídia...`);
          
          // Baixar mídia usando a função do whatsapp.js
          const messageType = (msg.messageType || '').toLowerCase().trim();
          
          // Usar função downloadMediaWithRetry através do whatsappService
          // Como não temos acesso direto, vamos baixar manualmente
          const media = await waMessage.downloadMedia();
          
          if (!media || !media.mimetype || !media.data) {
            console.log(`   ⚠️ Mídia não disponível`);
            falharam++;
            continue;
          }
          
          // Gerar nome do arquivo correto
          let fileExtension = media.mimetype.split('/')[1] || 'bin';
          fileExtension = fileExtension.split(';')[0].trim();
          fileExtension = fileExtension.split(' ')[0].trim();
          
          // Detectar tipo pela extensão se necessário
          let normalizedType = messageType;
          if (!normalizedType || normalizedType === 'media' || normalizedType === 'text') {
            if (fileExtension.match(/^(jpg|jpeg|png|gif|webp)$/i)) {
              normalizedType = 'image';
            } else if (fileExtension.match(/^(mp4|avi|mov|webm|wmv)$/i)) {
              normalizedType = 'video';
            } else if (fileExtension.match(/^(mp3|wav|ogg|m4a|oga|opus)$/i)) {
              normalizedType = 'audio';
            }
          }
          
          const prefix = normalizedType === 'image' ? 'image' : 
                        normalizedType === 'video' ? 'video' :
                        normalizedType === 'ptt' || normalizedType === 'audio' || normalizedType === 'voice' ? 'audio' :
                        'media';
          
          const fileName = `${prefix}_${Date.now()}_${msg.messageId.replace(/[^a-zA-Z0-9]/g, '_')}.${fileExtension}`;
          const filePath = path.join(mediaPath, fileName);
          
          // Salvar arquivo
          if (!fs.existsSync(mediaPath)) {
            fs.mkdirSync(mediaPath, { recursive: true });
          }
          
          const buffer = Buffer.from(media.data, 'base64');
          fs.writeFileSync(filePath, buffer);
          
          const stats = fs.statSync(filePath);
          if (stats.size === 0) {
            console.log(`   ❌ Arquivo criado mas está vazio`);
            fs.unlinkSync(filePath);
            falharam++;
            continue;
          }
          
          const mediaUrl = `/media/${fileName}`;
          
          // Atualizar banco de dados
          await prisma.message.update({
            where: { id: msg.id },
            data: {
              mediaUrl: mediaUrl,
              mediaFilename: fileName,
              mediaSize: stats.size,
              mediaMimeType: media.mimetype
            }
          });
          
          console.log(`   ✅ Download concluído! Arquivo: ${fileName} (${(stats.size / 1024).toFixed(2)} KB)`);
          baixadas++;
          
          // Pequeno delay para não sobrecarregar
          await new Promise(resolve => setTimeout(resolve, 500));
          
        } catch (error) {
          console.error(`   ❌ Erro ao processar mensagem ${msg.id}:`, error.message);
          falharam++;
        }
        
      } catch (error) {
        console.error(`   ❌ Erro geral ao processar mensagem ${msg.id}:`, error.message);
        falharam++;
      }
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('\n📊 RESUMO:\n');
    console.log(`   Total processadas: ${processadas}`);
    console.log(`   ✅ Já existiam: ${jaExistem}`);
    console.log(`   ✅ Baixadas com sucesso: ${baixadas}`);
    console.log(`   ❌ Falharam: ${falharam}`);
    console.log('\n' + '='.repeat(60));
    console.log('\n✅ Sincronização concluída!\n');
    
  } catch (error) {
    console.error('\n❌ Erro na sincronização:', error);
    console.error('Stack:', error.stack);
  } finally {
    await prisma.$disconnect();
  }
}

sincronizarMidiasPerdidas().catch(console.error);

