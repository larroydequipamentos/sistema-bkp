const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');
const prisma = new PrismaClient();

async function testarMídia() {
  console.log('\n🔍 TESTE COMPLETO DE MÍDIA\n');
  console.log('='.repeat(60));
  
  try {
    // 1. Verificar última mensagem com mídia recebida
    console.log('\n📋 1. Buscando última mensagem com mídia...\n');
    
    const ultimaMensagem = await prisma.message.findFirst({
      where: {
        messageType: {
          in: ['image', 'video', 'audio', 'ptt', 'voice', 'IMAGE', 'VIDEO', 'AUDIO', 'PTT', 'VOICE']
        }
      },
      orderBy: {
        createdAt: 'desc'
      },
      include: {
        conversation: true
      }
    });
    
    if (!ultimaMensagem) {
      console.log('⚠️ Nenhuma mensagem com mídia encontrada no banco!');
      console.log('📱 Por favor, envie uma foto, áudio ou vídeo e execute este teste novamente.\n');
      await prisma.$disconnect();
      return;
    }
    
    console.log('✅ Última mensagem com mídia encontrada:');
    console.log(`   ID: ${ultimaMensagem.id}`);
    console.log(`   MessageId: ${ultimaMensagem.messageId}`);
    console.log(`   Tipo: ${ultimaMensagem.messageType}`);
    console.log(`   Data: ${ultimaMensagem.createdAt.toLocaleString('pt-BR')}`);
    console.log(`   Conversa: ${ultimaMensagem.conversation?.contactName || 'N/A'}`);
    console.log(`   mediaUrl: ${ultimaMensagem.mediaUrl || '❌ NÃO TEM URL'}`);
    console.log(`   mediaFilename: ${ultimaMensagem.mediaFilename || '❌ NÃO TEM FILENAME'}`);
    
    // 2. Verificar se arquivo existe
    console.log('\n📋 2. Verificando se arquivo existe no disco...\n');
    
    if (!ultimaMensagem.mediaUrl) {
      console.log('❌ PROBLEMA: Mensagem não tem URL de mídia no banco!');
      console.log('   Isso indica que o download não foi executado ou falhou.');
    } else {
      // Limpar URL
      let cleanUrl = ultimaMensagem.mediaUrl;
      cleanUrl = cleanUrl.replace(/; codecs=[^/]*/g, '').trim();
      
      console.log(`   URL no banco: ${cleanUrl}`);
      
      // Extrair nome do arquivo
      let fileName = ultimaMensagem.mediaFilename || path.basename(cleanUrl);
      fileName = fileName.replace(/; codecs=[^.]*/g, '').trim();
      
      console.log(`   Filename esperado: ${fileName}`);
      
      // Verificar caminho
      const mediaPath = path.join(__dirname, 'public', 'media');
      const filePath = path.join(mediaPath, fileName);
      
      console.log(`   Caminho completo: ${filePath}`);
      
      if (fs.existsSync(filePath)) {
        const stats = fs.statSync(filePath);
        console.log(`\n✅ ARQUIVO EXISTE NO DISCO!`);
        console.log(`   Tamanho: ${(stats.size / 1024).toFixed(2)} KB`);
        console.log(`   Modificado: ${stats.mtime.toLocaleString('pt-BR')}`);
      } else {
        console.log(`\n❌ ARQUIVO NÃO EXISTE NO DISCO!`);
        console.log(`   Problema: Arquivo não foi salvo ou foi salvo em outro local`);
        
        // Verificar se existe com outro nome
        if (fs.existsSync(mediaPath)) {
          const files = fs.readdirSync(mediaPath);
          const recentFiles = files
            .map(f => {
              const fullPath = path.join(mediaPath, f);
              const stats = fs.statSync(fullPath);
              return { name: f, mtime: stats.mtime, size: stats.size };
            })
            .filter(f => f.mtime >= new Date(ultimaMensagem.createdAt.getTime() - 60000)) // 1 minuto antes
            .sort((a, b) => b.mtime - a.mtime)
            .slice(0, 5);
          
          if (recentFiles.length > 0) {
            console.log(`\n   📋 Arquivos criados próximos ao horário da mensagem:`);
            recentFiles.forEach((f, i) => {
              console.log(`      ${i + 1}. ${f.name} (${(f.size / 1024).toFixed(2)} KB, ${f.mtime.toLocaleString('pt-BR')})`);
            });
          }
        }
      }
    }
    
    // 3. Verificar se servidor está servindo arquivos
    console.log('\n📋 3. Verificando configuração do servidor...\n');
    
    const serverJsPath = path.join(__dirname, 'server.js');
    if (fs.existsSync(serverJsPath)) {
      const serverContent = fs.readFileSync(serverJsPath, 'utf8');
      
      const hasMediaRoute = serverContent.includes('/media') && serverContent.includes('express.static');
      const hasPublicMedia = serverContent.includes('public') && serverContent.includes('media');
      
      console.log(`   Rota /media configurada: ${hasMediaRoute ? '✅ SIM' : '❌ NÃO'}`);
      console.log(`   Apontando para public/media: ${hasPublicMedia ? '✅ SIM' : '❌ NÃO'}`);
      
      if (!hasMediaRoute || !hasPublicMedia) {
        console.log('\n   ⚠️ PROBLEMA: Servidor pode não estar servindo arquivos corretamente!');
      }
    }
    
    // 4. Verificar pasta de mídia
    console.log('\n📋 4. Verificando pasta de mídia...\n');
    
    const mediaPath = path.join(__dirname, 'public', 'media');
    if (fs.existsSync(mediaPath)) {
      const files = fs.readdirSync(mediaPath);
      console.log(`   ✅ Pasta existe: ${mediaPath}`);
      console.log(`   📦 Total de arquivos: ${files.length}`);
      
      // Contar por tipo
      const audioFiles = files.filter(f => f.match(/\.(ogg|oga|opus|mp3|wav|m4a|aac)$/i) || f.includes('audio_'));
      const imageFiles = files.filter(f => f.match(/\.(jpg|jpeg|png|gif|webp)$/i) || f.includes('image_'));
      const videoFiles = files.filter(f => f.match(/\.(mp4|webm|mov)$/i) || f.includes('video_'));
      
      console.log(`   🎵 Áudios: ${audioFiles.length}`);
      console.log(`   🖼️ Imagens: ${imageFiles.length}`);
      console.log(`   🎬 Vídeos: ${videoFiles.length}`);
    } else {
      console.log(`   ❌ Pasta não existe: ${mediaPath}`);
      console.log(`   ⚠️ Isso pode ser um problema!`);
    }
    
    // 5. Resumo e diagnóstico
    console.log('\n' + '='.repeat(60));
    console.log('\n📊 DIAGNÓSTICO FINAL:\n');
    
    const temUrl = !!ultimaMensagem.mediaUrl;
    const urlLimpa = ultimaMensagem.mediaUrl ? ultimaMensagem.mediaUrl.replace(/; codecs=[^/]*/g, '').trim() : null;
    let arquivoExiste = false;
    if (urlLimpa) {
      const fileName = ultimaMensagem.mediaFilename || path.basename(urlLimpa);
      const cleanFileName = fileName.replace(/; codecs=[^.]*/g, '').trim();
      const filePath = path.join(mediaPath, cleanFileName);
      arquivoExiste = fs.existsSync(filePath);
    }
    
    console.log(`   ✅ Mensagem salva no banco: SIM`);
    console.log(`   ${temUrl ? '✅' : '❌'} URL no banco: ${temUrl ? 'SIM' : 'NÃO'}`);
    console.log(`   ${arquivoExiste ? '✅' : '❌'} Arquivo no disco: ${arquivoExiste ? 'SIM' : 'NÃO'}`);
    
    if (!temUrl) {
      console.log('\n   🔴 PROBLEMA: Download não foi executado ou falhou');
      console.log('      Solução: Verificar logs do servidor quando mensagem chegar');
    } else if (!arquivoExiste) {
      console.log('\n   🔴 PROBLEMA: Arquivo não foi salvo ou foi salvo em local errado');
      console.log('      Solução: Verificar se downloadMediaWithRetry está sendo chamado');
      console.log('      Verificar se uploadPath está correto');
    } else {
      console.log('\n   ✅ TUDO OK! Arquivo existe e pode ser servido.');
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('\n✅ Teste concluído!\n');
    
  } catch (error) {
    console.error('\n❌ Erro no teste:', error);
    console.error('Stack:', error.stack);
  } finally {
    await prisma.$disconnect();
  }
}

testarMídia();

