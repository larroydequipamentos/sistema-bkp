/**
 * Biblioteca para integração com MinIO/S3
 * Gerencia upload, download e limpeza de arquivos de mídia
 */

const AWS = require('aws-sdk');
// const { logger } = require('../utils/logger');
const logger = console;

class S3Service {
    constructor() {
        this.s3 = null;
        this.bucket = process.env.S3_BUCKET || 'wa-media';
        this.region = process.env.S3_REGION || 'us-east-1';
        this.signedUrlExpiration = parseInt(process.env.S3_SIGNED_URL_EXPIRATION) || 3600;
        this.initializeS3();
    }

    /**
     * Inicializa cliente S3/MinIO
     */
    initializeS3() {
        try {
            const config = {
                endpoint: process.env.S3_ENDPOINT,
                accessKeyId: process.env.S3_ACCESS_KEY,
                secretAccessKey: process.env.S3_SECRET_KEY,
                region: this.region,
                s3ForcePathStyle: true, // Necessário para MinIO
                signatureVersion: 'v4'
            };

            // Se não usar SSL, desabilitar verificação
            if (process.env.S3_USE_SSL === 'false') {
                config.sslEnabled = false;
            }

            this.s3 = new AWS.S3(config);
            logger.info('✅ Cliente S3/MinIO inicializado', { 
                endpoint: config.endpoint,
                bucket: this.bucket,
                region: this.region
            });
        } catch (error) {
            logger.error('❌ Erro ao inicializar cliente S3/MinIO:', error);
            throw error;
        }
    }

    /**
     * Garante que o bucket existe, cria se necessário
     */
    async ensureBucket() {
        try {
            const params = { Bucket: this.bucket };
            
            try {
                await this.s3.headBucket(params).promise();
                logger.info('✅ Bucket existe:', this.bucket);
                return true;
            } catch (error) {
                if (error.statusCode === 404) {
                    // Bucket não existe, criar
                    logger.info('📦 Criando bucket:', this.bucket);
                    await this.s3.createBucket(params).promise();
                    logger.info('✅ Bucket criado com sucesso:', this.bucket);
                    return true;
                }
                throw error;
            }
        } catch (error) {
            logger.error('❌ Erro ao garantir bucket:', error);
            throw error;
        }
    }

    /**
     * Upload de arquivo para S3
     * @param {Buffer|Stream} data - Dados do arquivo
     * @param {string} key - Chave/nome do arquivo no S3
     * @param {string} contentType - Tipo MIME do arquivo
     * @param {Object} metadata - Metadados adicionais
     * @returns {Object} Informações do arquivo enviado
     */
    async uploadFile(data, key, contentType, metadata = {}) {
        try {
            await this.ensureBucket();

            const params = {
                Bucket: this.bucket,
                Key: key,
                Body: data,
                ContentType: contentType,
                Metadata: {
                    ...metadata,
                    uploadedAt: new Date().toISOString(),
                    service: 'whatsapp-multiuser'
                }
            };

            logger.info('📤 Fazendo upload para S3:', { key, contentType });
            const result = await this.s3.upload(params).promise();
            
            logger.info('✅ Upload concluído:', { 
                key, 
                location: result.Location,
                etag: result.ETag
            });

            return {
                key,
                location: result.Location,
                etag: result.ETag,
                bucket: this.bucket,
                size: data.length || 'unknown'
            };
        } catch (error) {
            logger.error('❌ Erro no upload para S3:', error);
            throw error;
        }
    }

    /**
     * Upload de arquivo a partir de buffer
     * @param {Buffer} buffer - Buffer do arquivo
     * @param {string} key - Chave/nome do arquivo
     * @param {string} contentType - Tipo MIME
     * @param {Object} metadata - Metadados
     * @returns {Object} Resultado do upload
     */
    async uploadBuffer(buffer, key, contentType, metadata = {}) {
        return this.uploadFile(buffer, key, contentType, {
            ...metadata,
            originalSize: buffer.length
        });
    }

    /**
     * Upload de arquivo a partir de stream
     * @param {Stream} stream - Stream do arquivo
     * @param {string} key - Chave/nome do arquivo
     * @param {string} contentType - Tipo MIME
     * @param {Object} metadata - Metadados
     * @returns {Object} Resultado do upload
     */
    async uploadStream(stream, key, contentType, metadata = {}) {
        return this.uploadFile(stream, key, contentType, {
            ...metadata,
            source: 'stream'
        });
    }

    /**
     * Gera URL assinada para download/visualização
     * @param {string} key - Chave do arquivo
     * @param {number} expiresIn - Tempo de expiração em segundos
     * @returns {string} URL assinada
     */
    async getSignedUrl(key, expiresIn = null) {
        try {
            const expiration = expiresIn || this.signedUrlExpiration;
            
            const params = {
                Bucket: this.bucket,
                Key: key,
                Expires: expiration
            };

            const url = await this.s3.getSignedUrlPromise('getObject', params);
            
            logger.info('🔗 URL assinada gerada:', { 
                key, 
                expiresIn: expiration,
                urlLength: url.length 
            });

            return url;
        } catch (error) {
            logger.error('❌ Erro ao gerar URL assinada:', error);
            throw error;
        }
    }

    /**
     * Gera URL assinada para upload
     * @param {string} key - Chave do arquivo
     * @param {string} contentType - Tipo MIME
     * @param {number} expiresIn - Tempo de expiração em segundos
     * @returns {string} URL assinada para upload
     */
    async getSignedUploadUrl(key, contentType, expiresIn = null) {
        try {
            const expiration = expiresIn || this.signedUrlExpiration;
            
            const params = {
                Bucket: this.bucket,
                Key: key,
                ContentType: contentType,
                Expires: expiration
            };

            const url = await this.s3.getSignedUrlPromise('putObject', params);
            
            logger.info('📤 URL de upload assinada gerada:', { 
                key, 
                contentType,
                expiresIn: expiration 
            });

            return url;
        } catch (error) {
            logger.error('❌ Erro ao gerar URL de upload assinada:', error);
            throw error;
        }
    }

    /**
     * Verifica se arquivo existe no S3
     * @param {string} key - Chave do arquivo
     * @returns {Object} Informações do arquivo ou null
     */
    async fileExists(key) {
        try {
            const params = {
                Bucket: this.bucket,
                Key: key
            };

            const result = await this.s3.headObject(params).promise();
            
            return {
                exists: true,
                size: result.ContentLength,
                lastModified: result.LastModified,
                contentType: result.ContentType,
                etag: result.ETag,
                metadata: result.Metadata
            };
        } catch (error) {
            if (error.statusCode === 404) {
                return { exists: false };
            }
            logger.error('❌ Erro ao verificar existência do arquivo:', error);
            throw error;
        }
    }

    /**
     * Deleta arquivo do S3
     * @param {string} key - Chave do arquivo
     * @returns {boolean} Sucesso da operação
     */
    async deleteFile(key) {
        try {
            const params = {
                Bucket: this.bucket,
                Key: key
            };

            await this.s3.deleteObject(params).promise();
            logger.info('🗑️ Arquivo deletado do S3:', key);
            return true;
        } catch (error) {
            logger.error('❌ Erro ao deletar arquivo do S3:', error);
            return false;
        }
    }

    /**
     * Lista arquivos com prefixo
     * @param {string} prefix - Prefixo para filtrar
     * @param {number} maxKeys - Máximo de resultados
     * @returns {Array} Lista de objetos
     */
    async listFiles(prefix = '', maxKeys = 1000) {
        try {
            const params = {
                Bucket: this.bucket,
                Prefix: prefix,
                MaxKeys: maxKeys
            };

            const result = await this.s3.listObjectsV2(params).promise();
            
            logger.info('📋 Arquivos listados:', { 
                prefix, 
                count: result.Contents.length 
            });

            return result.Contents.map(obj => ({
                key: obj.Key,
                size: obj.Size,
                lastModified: obj.LastModified,
                etag: obj.ETag
            }));
        } catch (error) {
            logger.error('❌ Erro ao listar arquivos:', error);
            throw error;
        }
    }

    /**
     * Limpa arquivos antigos baseado em prefixo e data
     * @param {string} prefix - Prefixo dos arquivos
     * @param {number} olderThanDays - Deletar arquivos mais antigos que X dias
     * @returns {Object} Resultado da limpeza
     */
    async deleteOld(prefix, olderThanDays = 30) {
        try {
            const cutoffDate = new Date();
            cutoffDate.setDate(cutoffDate.getDate() - olderThanDays);
            
            logger.info('🧹 Iniciando limpeza de arquivos antigos:', { 
                prefix, 
                cutoffDate: cutoffDate.toISOString(),
                olderThanDays 
            });

            const files = await this.listFiles(prefix, 10000);
            const filesToDelete = files.filter(file => 
                file.lastModified < cutoffDate
            );

            if (filesToDelete.length === 0) {
                logger.info('✅ Nenhum arquivo antigo encontrado para deletar');
                return { deleted: 0, errors: 0 };
            }

            let deleted = 0;
            let errors = 0;

            // Deletar em lotes de 1000 (limite do S3)
            const batchSize = 1000;
            for (let i = 0; i < filesToDelete.length; i += batchSize) {
                const batch = filesToDelete.slice(i, i + batchSize);
                
                const deleteParams = {
                    Bucket: this.bucket,
                    Delete: {
                        Objects: batch.map(file => ({ Key: file.key })),
                        Quiet: false
                    }
                };

                try {
                    const result = await this.s3.deleteObjects(deleteParams).promise();
                    deleted += result.Deleted ? result.Deleted.length : 0;
                    errors += result.Errors ? result.Errors.length : 0;
                    
                    logger.info('🗑️ Lote deletado:', { 
                        batch: i / batchSize + 1,
                        deleted: result.Deleted?.length || 0,
                        errors: result.Errors?.length || 0
                    });
                } catch (error) {
                    logger.error('❌ Erro ao deletar lote:', error);
                    errors += batch.length;
                }
            }

            logger.info('✅ Limpeza concluída:', { 
                totalFiles: filesToDelete.length,
                deleted, 
                errors 
            });

            return { 
                totalFiles: filesToDelete.length,
                deleted, 
                errors 
            };
        } catch (error) {
            logger.error('❌ Erro na limpeza de arquivos antigos:', error);
            throw error;
        }
    }

    /**
     * Obtém estatísticas do bucket
     * @returns {Object} Estatísticas
     */
    async getBucketStats() {
        try {
            const files = await this.listFiles('', 10000);
            const totalSize = files.reduce((sum, file) => sum + file.size, 0);
            const fileTypes = {};

            files.forEach(file => {
                const extension = file.key.split('.').pop() || 'unknown';
                fileTypes[extension] = (fileTypes[extension] || 0) + 1;
            });

            return {
                totalFiles: files.length,
                totalSize,
                totalSizeMB: Math.round(totalSize / 1024 / 1024 * 100) / 100,
                fileTypes
            };
        } catch (error) {
            logger.error('❌ Erro ao obter estatísticas do bucket:', error);
            throw error;
        }
    }

    /**
     * Gera chave única para arquivo
     * @param {string} messageId - ID da mensagem
     * @param {string} mediaType - Tipo de mídia
     * @param {string} extension - Extensão do arquivo
     * @returns {string} Chave única
     */
    generateKey(messageId, mediaType, extension) {
        const timestamp = Date.now();
        const random = Math.random().toString(36).substring(2, 8);
        return `${mediaType}/${messageId}_${timestamp}_${random}.${extension}`;
    }

    /**
     * Gera chave para thumbnail/poster
     * @param {string} originalKey - Chave do arquivo original
     * @param {string} type - 'thumb' ou 'poster'
     * @returns {string} Chave do thumbnail/poster
     */
    generateThumbnailKey(originalKey, type = 'thumb') {
        const parts = originalKey.split('.');
        const extension = parts.pop();
        const baseName = parts.join('.');
        return `${baseName}_${type}.jpg`;
    }
}

module.exports = new S3Service();
