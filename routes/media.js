/**
 * Rotas para gerenciamento de mídias com S3
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');
const mediaService = require('../services/mediaService');
const s3Service = require('../lib/s3');
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const { logger } = require('../utils/logger');

// Configurar multer para upload em memória
const storage = multer.memoryStorage();
const upload = multer({ 
    storage: storage,
    limits: {
        fileSize: parseInt(process.env.MAX_FILE_SIZE) || 50 * 1024 * 1024 // 50MB
    },
    fileFilter: function (req, file, cb) {
        // Aceitar arquivos de mídia
        const allowedTypes = [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp',
            'video/mp4', 'video/avi', 'video/mov', 'video/webm',
            'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
            'application/pdf', 'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain'
        ];
        
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Tipo de arquivo não permitido'), false);
        }
    }
});

/**
 * Upload de mídia para S3
 */
router.post('/upload', authenticateToken, requireAgentOrAdmin, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Nenhum arquivo enviado'
            });
        }

        const { messageId, mediaType } = req.body;
        
        if (!messageId || !mediaType) {
            return res.status(400).json({
                success: false,
                message: 'messageId e mediaType são obrigatórios'
            });
        }

        logger.info('📤 Upload de mídia iniciado:', {
            messageId,
            mediaType,
            fileName: req.file.originalname,
            size: req.file.size,
            mimetype: req.file.mimetype
        });

        // Determinar extensão
        const extension = req.file.originalname.split('.').pop() || 'bin';
        
        // Gerar chave única para S3
        const s3Key = s3Service.generateKey(messageId, mediaType, extension);
        
        // Upload para S3
        const uploadResult = await s3Service.uploadBuffer(
            req.file.buffer,
            s3Key,
            req.file.mimetype,
            {
                messageId,
                mediaType,
                originalName: req.file.originalname,
                uploadedBy: req.user.id
            }
        );

        // Processar mídia (gerar thumbnails, etc.)
        const mediaInfo = await mediaService.processMediaFromBuffer(
            req.file.buffer,
            s3Key,
            mediaType,
            messageId
        );

        // Gerar URL assinada
        const signedUrl = await s3Service.getSignedUrl(s3Key);

        logger.info('✅ Mídia enviada com sucesso:', {
            s3Key,
            size: req.file.size,
            location: uploadResult.location
        });

        res.json({
            success: true,
            data: {
                s3Key,
                url: signedUrl,
                size: req.file.size,
                type: mediaType,
                messageId,
                ...mediaInfo
            }
        });

    } catch (error) {
        logger.error('❌ Erro no upload de mídia:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Obter URL assinada para visualização/download
 */
router.get('/url/:s3Key', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        const { s3Key } = req.params;
        const { expiresIn } = req.query;
        
        // Verificar se arquivo existe
        const fileInfo = await s3Service.fileExists(s3Key);
        if (!fileInfo.exists) {
            return res.status(404).json({
                success: false,
                message: 'Arquivo não encontrado'
            });
        }

        // Gerar URL assinada
        const signedUrl = await s3Service.getSignedUrl(
            s3Key, 
            expiresIn ? parseInt(expiresIn) : null
        );

        res.json({
            success: true,
            data: {
                url: signedUrl,
                expiresIn: expiresIn || process.env.S3_SIGNED_URL_EXPIRATION,
                ...fileInfo
            }
        });

    } catch (error) {
        logger.error('❌ Erro ao gerar URL assinada:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Obter informações do arquivo
 */
router.get('/info/:s3Key', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        const { s3Key } = req.params;
        
        const fileInfo = await s3Service.fileExists(s3Key);
        
        if (!fileInfo.exists) {
            return res.status(404).json({
                success: false,
                message: 'Arquivo não encontrado'
            });
        }

        res.json({
            success: true,
            data: fileInfo
        });

    } catch (error) {
        logger.error('❌ Erro ao obter informações do arquivo:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Deletar mídia
 */
router.delete('/:s3Key', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        const { s3Key } = req.params;
        const { includeThumbnails } = req.query;
        
        let success;
        if (includeThumbnails === 'true') {
            success = await mediaService.deleteMediaWithThumbnails(s3Key);
        } else {
            success = await mediaService.deleteMedia(s3Key);
        }
        
        if (!success) {
            return res.status(500).json({
                success: false,
                message: 'Erro ao deletar arquivo'
            });
        }

        res.json({
            success: true,
            message: 'Arquivo deletado com sucesso'
        });

    } catch (error) {
        logger.error('❌ Erro ao deletar arquivo:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Listar arquivos com prefixo (apenas admin)
 */
router.get('/list', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        // Apenas admin pode listar arquivos
        if (req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Acesso negado'
            });
        }

        const { prefix = '', maxKeys = 100 } = req.query;
        
        const files = await s3Service.listFiles(prefix, parseInt(maxKeys));
        
        res.json({
            success: true,
            data: {
                files,
                count: files.length
            }
        });

    } catch (error) {
        logger.error('❌ Erro ao listar arquivos:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Galeria de mídias - listar mídias para seleção
 */
router.get('/gallery', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        const { limit = 20, offset = 0, type = 'all', search = '' } = req.query;
        
        console.log('🖼️ Carregando galeria de mídias:', { limit, offset, type, search });
        
        // Buscar mídias no banco de dados
        const { db } = require('../database/database');
        
        let query = `
            SELECT DISTINCT 
                m.id,
                m.message_type,
                m.media_url,
                m.media_filename,
                m.content as caption,
                m.created_at,
                c.contact_name,
                c.contact_number
            FROM messages m
            LEFT JOIN conversations c ON m.conversation_id = c.id
            WHERE m.message_type IN ('image', 'video', 'audio', 'document')
            AND m.media_url IS NOT NULL
            AND m.media_url != ''
        `;
        
        const params = [];
        
        // Filtro por tipo
        if (type !== 'all') {
            query += ` AND m.message_type = ?`;
            params.push(type);
        }
        
        // Busca por nome de arquivo ou caption
        if (search) {
            query += ` AND (m.media_filename LIKE ? OR m.content LIKE ? OR c.contact_name LIKE ?)`;
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        
        query += ` ORDER BY m.created_at DESC LIMIT ? OFFSET ?`;
        params.push(parseInt(limit), parseInt(offset));
        
        const media = await new Promise((resolve, reject) => {
            db.all(query, params, (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
        
        // Verificar se há mais mídias
        let countQuery = `
            SELECT COUNT(DISTINCT m.id) as total
            FROM messages m
            LEFT JOIN conversations c ON m.conversation_id = c.id
            WHERE m.message_type IN ('image', 'video', 'audio', 'document')
            AND m.media_url IS NOT NULL
            AND m.media_url != ''
        `;
        
        const countParams = [];
        
        if (type !== 'all') {
            countQuery += ` AND m.message_type = ?`;
            countParams.push(type);
        }
        
        if (search) {
            countQuery += ` AND (m.media_filename LIKE ? OR m.content LIKE ? OR c.contact_name LIKE ?)`;
            countParams.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        
        const countResult = await new Promise((resolve, reject) => {
            db.get(countQuery, countParams, (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
        
        const total = countResult ? countResult.total : 0;
        const hasMore = (parseInt(offset) + parseInt(limit)) < total;
        
        console.log(`📊 Galeria: ${media.length} mídias encontradas, total: ${total}, hasMore: ${hasMore}`);
        
        res.json({
            success: true,
            media: media,
            hasMore: hasMore,
            total: total,
            offset: parseInt(offset),
            limit: parseInt(limit)
        });
        
    } catch (error) {
        console.error('❌ Erro ao carregar galeria:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

/**
 * Estatísticas do bucket (apenas admin)
 */
router.get('/stats', authenticateToken, requireAgentOrAdmin, async (req, res) => {
    try {
        // Apenas admin pode ver estatísticas
        if (req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Acesso negado'
            });
        }

        const stats = await s3Service.getBucketStats();
        
        res.json({
            success: true,
            data: stats
        });

    } catch (error) {
        logger.error('❌ Erro ao obter estatísticas:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor',
            error: error.message
        });
    }
});

module.exports = router;
