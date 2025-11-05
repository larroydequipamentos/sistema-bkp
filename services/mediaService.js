const fs = require('fs').promises;
const path = require('path');
const https = require('https');
const http = require('http');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const s3Service = require('../lib/s3');
const { logger } = require('../utils/logger');

class MediaService {
    constructor() {
        this.mediaDir = path.join(__dirname, '..', 'public', 'media');
        this.ensureMediaDirectory();
    }

    async ensureMediaDirectory() {
        try {
            await fs.mkdir(this.mediaDir, { recursive: true });
            console.log('📁 Diretório de mídias criado:', this.mediaDir);
        } catch (error) {
            console.error('❌ Erro ao criar diretório de mídias:', error);
        }
    }

    async downloadMedia(mediaData, messageId, mediaType) {
        try {
            logger.info('📥 Baixando mídia para S3:', { messageId, mediaType });
            
            // Determinar extensão baseada no tipo
            const extension = this.getMediaExtension(mediaType);
            
            // Gerar chave única para S3
            const s3Key = s3Service.generateKey(messageId, mediaType, extension);
            
            let buffer;
            
            // Se mediaData é uma URL, baixar do servidor
            if (typeof mediaData === 'string' && mediaData.startsWith('http')) {
                buffer = await this.downloadFileToBuffer(mediaData);
            } else {
                // Se mediaData é base64, converter para buffer
                buffer = this.base64ToBuffer(mediaData);
            }
            
            // Verificar se o buffer é válido
            if (!buffer || buffer.length === 0) {
                throw new Error('Arquivo baixado está vazio');
            }
            
            // Upload para S3
            const contentType = this.getMimeType(mediaType, s3Key);
            const uploadResult = await s3Service.uploadBuffer(
                buffer, 
                s3Key, 
                contentType,
                { messageId, mediaType, originalExtension: extension }
            );
            
            // Gerar thumbnail e metadados
            const mediaInfo = await this.processMediaFromBuffer(buffer, s3Key, mediaType, messageId);
            
            logger.info('✅ Mídia baixada e enviada para S3:', mediaInfo);
            return mediaInfo;
            
        } catch (error) {
            logger.error('❌ Erro ao baixar mídia:', error);
            return null;
        }
    }

    getMediaExtension(mediaType) {
        const extensions = {
            'image': 'jpg',
            'video': 'mp4',
            'audio': 'ogg',
            'document': 'pdf',
            'sticker': 'webp'
        };
        return extensions[mediaType] || 'bin';
    }

    /**
     * Converte base64 para buffer
     */
    base64ToBuffer(base64Data) {
        try {
            // Remover prefixo data: se existir
            const base64String = base64Data.replace(/^data:[^;]+;base64,/, '');
            return Buffer.from(base64String, 'base64');
        } catch (error) {
            logger.error('❌ Erro ao converter base64 para buffer:', error);
            throw error;
        }
    }

    /**
     * Baixa arquivo de URL para buffer
     */
    async downloadFileToBuffer(url) {
        return new Promise((resolve, reject) => {
            const protocol = url.startsWith('https') ? https : http;
            
            protocol.get(url, (response) => {
                if (response.statusCode !== 200) {
                    reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
                    return;
                }
                
                const chunks = [];
                response.on('data', chunk => chunks.push(chunk));
                response.on('end', () => resolve(Buffer.concat(chunks)));
                response.on('error', reject);
            }).on('error', reject);
        });
    }

    async downloadFile(url, filePath) {
        return new Promise((resolve, reject) => {
            const protocol = url.startsWith('https') ? https : http;
            
            const file = require('fs').createWriteStream(filePath);
            
            protocol.get(url, (response) => {
                if (response.statusCode !== 200) {
                    reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
                    return;
                }
                
                response.pipe(file);
                
                file.on('finish', () => {
                    file.close();
                    resolve();
                });
                
                file.on('error', (err) => {
                    require('fs').unlink(filePath, () => {}); // Deletar arquivo parcial
                    reject(err);
                });
            }).on('error', (err) => {
                reject(err);
            });
        });
    }

    async saveBase64File(base64Data, filePath) {
        try {
            // Remover prefixo data: se existir
            const base64String = base64Data.replace(/^data:[^;]+;base64,/, '');
            
            // Converter base64 para buffer e salvar
            const buffer = Buffer.from(base64String, 'base64');
            await fs.writeFile(filePath, buffer);
            
            console.log('💾 Arquivo base64 salvo:', filePath);
        } catch (error) {
            console.error('❌ Erro ao salvar arquivo base64:', error);
            throw error;
        }
    }

    async processMediaFromBuffer(buffer, s3Key, mediaType, messageId) {
        try {
            let mediaInfo = {
                s3Key,
                size: buffer.length,
                type: mediaType,
                messageId,
                width: null,
                height: null,
                durationSec: null,
                thumbnailUrl: null,
                posterUrl: null,
                mimeType: this.getMimeType(mediaType, s3Key)
            };

            if (mediaType === 'image') {
                // Verificar se é realmente uma imagem antes de processar
                try {
                    const imageInfo = await this.processImageFromBuffer(buffer, s3Key);
                    mediaInfo = { ...mediaInfo, ...imageInfo };
                } catch (error) {
                    logger.warn('⚠️ Arquivo não é uma imagem válida, processando como documento:', error.message);
                    // Se falhar, tratar como documento
                    mediaInfo.type = 'document';
                    mediaInfo.mimeType = 'application/octet-stream';
                }
            } else if (mediaType === 'video') {
                // Processar vídeo com FFmpeg
                const videoInfo = await this.processVideoFromBuffer(buffer, s3Key);
                mediaInfo = { ...mediaInfo, ...videoInfo };
            }

            return mediaInfo;
        } catch (error) {
            logger.error('❌ Erro ao processar mídia:', error);
            return {
                s3Key,
                size: buffer.length,
                type: mediaType,
                messageId,
                mimeType: this.getMimeType(mediaType, s3Key)
            };
        }
    }

    async processImageFromBuffer(buffer, s3Key) {
        try {
            const image = sharp(buffer);
            const metadata = await image.metadata();
            
            // Gerar thumbnail (480px de largura)
            const thumbnailBuffer = await image
                .resize({ width: 480, withoutEnlargement: true })
                .jpeg({ quality: 75 })
                .toBuffer();
            
            // Upload thumbnail para S3
            const thumbnailKey = s3Service.generateThumbnailKey(s3Key, 'thumb');
            await s3Service.uploadBuffer(
                thumbnailBuffer, 
                thumbnailKey, 
                'image/jpeg',
                { type: 'thumbnail', originalKey: s3Key }
            );
            
            return {
                width: metadata.width,
                height: metadata.height,
                thumbnailKey,
                mimeType: 'image/jpeg'
            };
        } catch (error) {
            logger.error('❌ Erro ao processar imagem:', error);
            return {};
        }
    }

    async processVideoFromBuffer(buffer, s3Key) {
        return new Promise(async (resolve) => {
            try {
                // Salvar buffer temporariamente para processar com FFmpeg
                const tempFilePath = path.join(__dirname, '..', 'temp', `${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`);
                
                // Garantir que o diretório temp existe
                await fs.mkdir(path.dirname(tempFilePath), { recursive: true });
                await fs.writeFile(tempFilePath, buffer);
                
                try {
                    // Gerar poster (frame do segundo 1)
                    const posterKey = s3Service.generateThumbnailKey(s3Key, 'poster');
                    
                    ffmpeg(tempFilePath)
                        .screenshots({
                            count: 1,
                            timemarks: ['1'],
                            folder: path.dirname(tempFilePath),
                            filename: path.basename(posterKey)
                        })
                        .on('end', async () => {
                            try {
                                // Upload poster para S3
                                const posterPath = path.join(path.dirname(tempFilePath), path.basename(posterKey));
                                const posterBuffer = await fs.readFile(posterPath);
                                
                                await s3Service.uploadBuffer(
                                    posterBuffer, 
                                    posterKey, 
                                    'image/jpeg',
                                    { type: 'poster', originalKey: s3Key }
                                );
                                
                                // Obter metadados do vídeo
                                ffmpeg.ffprobe(tempFilePath, (err, metadata) => {
                                    // Limpar arquivos temporários
                                    this.cleanupTempFiles([tempFilePath, posterPath]);
                                    
                                    if (err) {
                                        logger.error('❌ Erro ao obter metadados do vídeo:', err);
                                        resolve({ posterKey });
                                        return;
                                    }
                                    
                                    const duration = Math.round(metadata.format.duration || 0);
                                    const videoStream = metadata.streams.find(s => s.codec_type === 'video');
                                    
                                    resolve({
                                        width: videoStream?.width || null,
                                        height: videoStream?.height || null,
                                        durationSec: duration,
                                        posterKey,
                                        mimeType: 'video/mp4'
                                    });
                                });
                            } catch (error) {
                                logger.error('❌ Erro ao processar poster do vídeo:', error);
                                this.cleanupTempFiles([tempFilePath]);
                                resolve({});
                            }
                        })
                        .on('error', (err) => {
                            logger.error('❌ Erro ao gerar poster do vídeo:', err);
                            this.cleanupTempFiles([tempFilePath]);
                            resolve({});
                        });
                } catch (error) {
                    logger.error('❌ Erro ao processar vídeo:', error);
                    this.cleanupTempFiles([tempFilePath]);
                    resolve({});
                }
            } catch (error) {
                logger.error('❌ Erro ao processar vídeo:', error);
                resolve({});
            }
        });
    }

    getMimeType(mediaType, fileName = '') {
        // Detectar MIME type baseado na extensão do arquivo
        const extension = fileName.toLowerCase().split('.').pop();
        
        const mimeTypes = {
            'image': {
                'jpg': 'image/jpeg',
                'jpeg': 'image/jpeg',
                'jfif': 'image/jpeg', // JFIF é JPEG
                'png': 'image/png',
                'gif': 'image/gif',
                'webp': 'image/webp',
                'bmp': 'image/bmp',
                'tiff': 'image/tiff'
            },
            'video': {
                'mp4': 'video/mp4',
                'avi': 'video/x-msvideo',
                'mov': 'video/quicktime',
                'webm': 'video/webm'
            },
            'audio': {
                'mp3': 'audio/mpeg',
                'wav': 'audio/wav',
                'ogg': 'audio/ogg',
                'm4a': 'audio/mp4'
            },
            'document': {
                'pdf': 'application/pdf',
                'doc': 'application/msword',
                'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'txt': 'text/plain'
            },
            'sticker': {
                'webp': 'image/webp'
            }
        };
        
        if (mimeTypes[mediaType] && mimeTypes[mediaType][extension]) {
            return mimeTypes[mediaType][extension];
        }
        
        // Fallback para tipos padrão
        const defaultMimeTypes = {
            'image': 'image/jpeg',
            'video': 'video/mp4',
            'audio': 'audio/ogg',
            'document': 'application/pdf',
            'sticker': 'image/webp'
        };
        
        return defaultMimeTypes[mediaType] || 'application/octet-stream';
    }

    /**
     * Limpa arquivos temporários
     */
    async cleanupTempFiles(filePaths) {
        for (const filePath of filePaths) {
            try {
                await fs.unlink(filePath);
                logger.debug('🗑️ Arquivo temporário removido:', filePath);
            } catch (error) {
                logger.warn('⚠️ Erro ao remover arquivo temporário:', filePath, error.message);
            }
        }
    }

    /**
     * Deleta mídia do S3
     */
    async deleteMedia(s3Key) {
        try {
            const success = await s3Service.deleteFile(s3Key);
            if (success) {
                logger.info('🗑️ Mídia deletada do S3:', s3Key);
            }
            return success;
        } catch (error) {
            logger.error('❌ Erro ao deletar mídia do S3:', error);
            return false;
        }
    }

    /**
     * Deleta mídia e seus thumbnails/posters do S3
     */
    async deleteMediaWithThumbnails(s3Key) {
        try {
            const results = [];
            
            // Deletar arquivo principal
            results.push(await this.deleteMedia(s3Key));
            
            // Deletar thumbnail se existir
            const thumbnailKey = s3Service.generateThumbnailKey(s3Key, 'thumb');
            results.push(await this.deleteMedia(thumbnailKey));
            
            // Deletar poster se existir
            const posterKey = s3Service.generateThumbnailKey(s3Key, 'poster');
            results.push(await this.deleteMedia(posterKey));
            
            const successCount = results.filter(Boolean).length;
            logger.info('🗑️ Mídia e thumbnails deletados:', { 
                s3Key, 
                successCount, 
                totalFiles: results.length 
            });
            
            return successCount > 0;
        } catch (error) {
            logger.error('❌ Erro ao deletar mídia e thumbnails:', error);
            return false;
        }
    }

    async getMediaInfo(s3Key) {
        try {
            const info = await s3Service.fileExists(s3Key);
            return info;
        } catch (error) {
            logger.error('❌ Erro ao obter informações da mídia:', error);
            return { exists: false };
        }
    }

    /**
     * Gera URL assinada para visualização/download da mídia
     */
    async getMediaUrl(s3Key, expiresIn = null) {
        try {
            return await s3Service.getSignedUrl(s3Key, expiresIn);
        } catch (error) {
            logger.error('❌ Erro ao gerar URL da mídia:', error);
            return null;
        }
    }
}

module.exports = new MediaService();
