/**
 * Serviço de limpeza de mídias antigas
 * Remove arquivos temporários locais e mídias antigas do S3
 */

const fs = require('fs').promises;
const path = require('path');
const s3Service = require('../lib/s3');
const { logger } = require('../utils/logger');

class MediaCleanupService {
    constructor() {
        this.tempDir = path.join(__dirname, '..', 'temp');
        this.uploadsDir = path.join(__dirname, '..', 'uploads');
        this.mediaDir = path.join(__dirname, '..', 'public', 'media');
    }

    /**
     * Executa limpeza completa
     */
    async runCleanup() {
        try {
            logger.info('🧹 Iniciando limpeza de mídias...');
            
            const results = {
                tempFiles: await this.cleanupTempFiles(),
                uploadFiles: await this.cleanupUploadFiles(),
                oldMedia: await this.cleanupOldS3Media(),
                localMedia: await this.cleanupLocalMedia()
            };
            
            const totalCleaned = Object.values(results).reduce((sum, result) => {
                return sum + (result.deleted || 0) + (result.removed || 0);
            }, 0);
            
            logger.info('✅ Limpeza concluída:', {
                ...results,
                totalCleaned
            });
            
            return results;
        } catch (error) {
            logger.error('❌ Erro durante limpeza:', error);
            throw error;
        }
    }

    /**
     * Limpa arquivos temporários (mais de 1 hora)
     */
    async cleanupTempFiles() {
        try {
            const cutoffTime = new Date();
            cutoffTime.setHours(cutoffTime.getHours() - 1);
            
            let removed = 0;
            let errors = 0;
            
            try {
                const files = await fs.readdir(this.tempDir);
                
                for (const file of files) {
                    try {
                        const filePath = path.join(this.tempDir, file);
                        const stats = await fs.stat(filePath);
                        
                        if (stats.mtime < cutoffTime) {
                            await fs.unlink(filePath);
                            removed++;
                            logger.debug('🗑️ Arquivo temporário removido:', file);
                        }
                    } catch (error) {
                        errors++;
                        logger.warn('⚠️ Erro ao remover arquivo temporário:', file, error.message);
                    }
                }
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
                // Diretório não existe, criar
                await fs.mkdir(this.tempDir, { recursive: true });
            }
            
            logger.info('🧹 Limpeza de arquivos temporários:', { removed, errors });
            return { removed, errors };
        } catch (error) {
            logger.error('❌ Erro na limpeza de arquivos temporários:', error);
            return { removed: 0, errors: 1 };
        }
    }

    /**
     * Limpa arquivos de upload antigos (mais de 24 horas)
     */
    async cleanupUploadFiles() {
        try {
            const cutoffTime = new Date();
            cutoffTime.setHours(cutoffTime.getHours() - 24);
            
            let removed = 0;
            let errors = 0;
            
            try {
                const files = await fs.readdir(this.uploadsDir);
                
                for (const file of files) {
                    try {
                        const filePath = path.join(this.uploadsDir, file);
                        const stats = await fs.stat(filePath);
                        
                        if (stats.mtime < cutoffTime) {
                            await fs.unlink(filePath);
                            removed++;
                            logger.debug('🗑️ Arquivo de upload removido:', file);
                        }
                    } catch (error) {
                        errors++;
                        logger.warn('⚠️ Erro ao remover arquivo de upload:', file, error.message);
                    }
                }
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
                // Diretório não existe, criar
                await fs.mkdir(this.uploadsDir, { recursive: true });
            }
            
            logger.info('🧹 Limpeza de arquivos de upload:', { removed, errors });
            return { removed, errors };
        } catch (error) {
            logger.error('❌ Erro na limpeza de arquivos de upload:', error);
            return { removed: 0, errors: 1 };
        }
    }

    /**
     * Limpa mídias antigas do S3 (mais de 30 dias)
     */
    async cleanupOldS3Media() {
        try {
            logger.info('🧹 Limpando mídias antigas do S3...');
            
            const results = await s3Service.deleteOld('', 30);
            
            logger.info('🧹 Limpeza de mídias antigas do S3:', results);
            return results;
        } catch (error) {
            logger.error('❌ Erro na limpeza de mídias antigas do S3:', error);
            return { deleted: 0, errors: 1 };
        }
    }

    /**
     * Limpa mídias locais antigas (se ainda existirem)
     */
    async cleanupLocalMedia() {
        try {
            const cutoffTime = new Date();
            cutoffTime.setDate(cutoffTime.getDate() - 7); // 7 dias
            
            let removed = 0;
            let errors = 0;
            
            try {
                const files = await fs.readdir(this.mediaDir);
                
                for (const file of files) {
                    try {
                        const filePath = path.join(this.mediaDir, file);
                        const stats = await fs.stat(filePath);
                        
                        if (stats.mtime < cutoffTime) {
                            await fs.unlink(filePath);
                            removed++;
                            logger.debug('🗑️ Mídia local removida:', file);
                        }
                    } catch (error) {
                        errors++;
                        logger.warn('⚠️ Erro ao remover mídia local:', file, error.message);
                    }
                }
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
                // Diretório não existe
            }
            
            logger.info('🧹 Limpeza de mídias locais:', { removed, errors });
            return { removed, errors };
        } catch (error) {
            logger.error('❌ Erro na limpeza de mídias locais:', error);
            return { removed: 0, errors: 1 };
        }
    }

    /**
     * Obtém estatísticas de uso de espaço
     */
    async getStorageStats() {
        try {
            const stats = {
                temp: await this.getDirectorySize(this.tempDir),
                uploads: await this.getDirectorySize(this.uploadsDir),
                media: await this.getDirectorySize(this.mediaDir),
                s3: await s3Service.getBucketStats()
            };
            
            return stats;
        } catch (error) {
            logger.error('❌ Erro ao obter estatísticas de armazenamento:', error);
            return null;
        }
    }

    /**
     * Calcula tamanho de diretório
     */
    async getDirectorySize(dirPath) {
        try {
            let totalSize = 0;
            let fileCount = 0;
            
            const files = await fs.readdir(dirPath);
            
            for (const file of files) {
                try {
                    const filePath = path.join(dirPath, file);
                    const stats = await fs.stat(filePath);
                    
                    if (stats.isFile()) {
                        totalSize += stats.size;
                        fileCount++;
                    }
                } catch (error) {
                    // Ignorar erros de arquivos individuais
                }
            }
            
            return {
                size: totalSize,
                sizeMB: Math.round(totalSize / 1024 / 1024 * 100) / 100,
                fileCount
            };
        } catch (error) {
            if (error.code === 'ENOENT') {
                return { size: 0, sizeMB: 0, fileCount: 0 };
            }
            throw error;
        }
    }
}

module.exports = new MediaCleanupService();
