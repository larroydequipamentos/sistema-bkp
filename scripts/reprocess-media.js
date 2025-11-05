const { dbUtils } = require('../database/database');
const mediaService = require('../services/mediaService');
const fs = require('fs');
const path = require('path');

async function reprocessMediaMessages() {
    console.log('🔄 Iniciando reprocessamento de mensagens de mídia...');
    
    try {
        // Buscar todas as mensagens que têm media_url mas não têm thumbnail
        const messages = await dbUtils.all(`
            SELECT * FROM messages 
            WHERE media_url IS NOT NULL 
            AND media_thumbnail_url IS NULL
            ORDER BY timestamp DESC
        `);
        
        console.log(`📱 Encontradas ${messages.length} mensagens para reprocessar`);
        
        let processed = 0;
        let errors = 0;
        
        for (const message of messages) {
            try {
                console.log(`🔄 Processando mensagem ${message.id} (${message.message_type})`);
                
                // Verificar se o arquivo de mídia ainda existe
                const mediaPath = path.join(__dirname, '..', 'public', message.media_url);
                if (!fs.existsSync(mediaPath)) {
                    console.log(`⚠️ Arquivo não encontrado: ${message.media_url}`);
                    continue;
                }
                
                // Reprocessar a mídia
                const mediaInfo = await mediaService.processMedia(
                    mediaPath, 
                    path.basename(message.media_url), 
                    message.message_type, 
                    message.message_id
                );
                
                if (mediaInfo) {
                    // Atualizar a mensagem no banco
                    await dbUtils.run(`
                        UPDATE messages SET 
                            media_width = ?,
                            media_height = ?,
                            media_duration_sec = ?,
                            media_thumbnail_url = ?,
                            media_poster_url = ?,
                            media_mime_type = ?
                        WHERE id = ?
                    `, [
                        mediaInfo.width,
                        mediaInfo.height,
                        mediaInfo.durationSec,
                        mediaInfo.thumbnailUrl,
                        mediaInfo.posterUrl,
                        mediaInfo.mimeType,
                        message.id
                    ]);
                    
                    console.log(`✅ Mensagem ${message.id} reprocessada com sucesso`);
                    processed++;
                } else {
                    console.log(`❌ Falha ao reprocessar mensagem ${message.id}`);
                    errors++;
                }
                
            } catch (error) {
                console.error(`❌ Erro ao processar mensagem ${message.id}:`, error.message);
                errors++;
            }
        }
        
        console.log(`\n📊 Reprocessamento concluído:`);
        console.log(`✅ Processadas: ${processed}`);
        console.log(`❌ Erros: ${errors}`);
        console.log(`📱 Total: ${messages.length}`);
        
    } catch (error) {
        console.error('❌ Erro no reprocessamento:', error);
    }
}

// Executar se chamado diretamente
if (require.main === module) {
    reprocessMediaMessages().then(() => {
        console.log('🏁 Script finalizado');
        process.exit(0);
    }).catch(error => {
        console.error('💥 Erro fatal:', error);
        process.exit(1);
    });
}

module.exports = { reprocessMediaMessages };

