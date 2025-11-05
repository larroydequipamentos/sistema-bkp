#!/usr/bin/env node

/**
 * Script para limpeza de mídias antigas
 * Pode ser executado via cron diariamente
 */

require('dotenv').config();
const mediaCleanup = require('../services/mediaCleanup');
const { logger } = require('../utils/logger');

async function main() {
    try {
        logger.info('🚀 Iniciando script de limpeza de mídias...');
        
        // Executar limpeza
        const results = await mediaCleanup.runCleanup();
        
        // Mostrar estatísticas
        const stats = await mediaCleanup.getStorageStats();
        
        logger.info('📊 Estatísticas de armazenamento:', stats);
        
        console.log('\n✅ Limpeza concluída com sucesso!');
        console.log('📊 Resultados:');
        console.log(`  - Arquivos temporários removidos: ${results.tempFiles.removed || 0}`);
        console.log(`  - Arquivos de upload removidos: ${results.uploadFiles.removed || 0}`);
        console.log(`  - Mídias antigas do S3 deletadas: ${results.oldMedia.deleted || 0}`);
        console.log(`  - Mídias locais removidas: ${results.localMedia.removed || 0}`);
        
        if (stats) {
            console.log('\n📊 Uso de armazenamento:');
            console.log(`  - Temp: ${stats.temp.sizeMB}MB (${stats.temp.fileCount} arquivos)`);
            console.log(`  - Uploads: ${stats.uploads.sizeMB}MB (${stats.uploads.fileCount} arquivos)`);
            console.log(`  - Media local: ${stats.media.sizeMB}MB (${stats.media.fileCount} arquivos)`);
            console.log(`  - S3: ${stats.s3.totalSizeMB}MB (${stats.s3.totalFiles} arquivos)`);
        }
        
        process.exit(0);
    } catch (error) {
        logger.error('❌ Erro no script de limpeza:', error);
        console.error('❌ Erro no script de limpeza:', error.message);
        process.exit(1);
    }
}

// Executar se chamado diretamente
if (require.main === module) {
    main();
}

module.exports = main;
