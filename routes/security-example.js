/**
 * Exemplo de rota com implementação completa de segurança
 * @fileoverview Demonstra o uso de RBAC, validação, auditoria e multi-tenant
 */

const express = require('express');
const router = express.Router();

// Middlewares de segurança
const { authenticateToken } = require('../middleware/auth');
const { 
  requirePermission, 
  requireAdmin, 
  requireManagerOrAbove,
  requireAgentOrAbove,
  auditLog 
} = require('../middleware/rbac');
const { 
  messageValidation, 
  conversationValidation, 
  userValidation 
} = require('../middleware/validation');
const { validateTenantHeader } = require('../middleware/cors');
const AuditService = require('../services/AuditService');

// Middleware de auditoria automática
const auditMiddleware = (action, resource) => auditLog(action, resource);

/**
 * @route GET /api/security-example/conversations
 * @desc Listar conversas com filtro de tenant e permissões
 * @access Agente ou superior
 */
router.get('/conversations', 
  authenticateToken,
  validateTenantHeader,
  requireAgentOrAbove,
  auditMiddleware('read', 'conversations'),
  async (req, res) => {
    try {
      const { limit = 50, offset = 0 } = req.query;
      
      // Filtrar por tenant do usuário
      const conversations = await Conversation.findByUserId(
        req.user.id, 
        parseInt(limit), 
        parseInt(offset)
      );

      res.json({
        success: true,
        data: conversations,
        pagination: {
          limit: parseInt(limit),
          offset: parseInt(offset),
          total: conversations.length
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao buscar conversas',
        error: error.message
      });
    }
  }
);

/**
 * @route POST /api/security-example/messages/send
 * @desc Enviar mensagem com validação completa
 * @access Agente ou superior
 */
router.post('/messages/send',
  authenticateToken,
  validateTenantHeader,
  requireAgentOrAbove,
  messageValidation.sendMessage,
  auditMiddleware('create', 'messages'),
  async (req, res) => {
    try {
      const { jid, content, messageType, replyTo, mediaUrl } = req.body;
      
      // Verificar se a conversa pertence ao tenant do usuário
      const conversation = await Conversation.findByUserAndContact(
        req.user.id, 
        jid.replace('@c.us', '')
      );
      
      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: 'Conversa não encontrada'
        });
      }

      // Criar mensagem
      const message = await Message.create({
        conversation_id: conversation.id,
        user_id: req.user.id,
        message_id: `msg_${Date.now()}`,
        content,
        message_type: messageType,
        is_from_user: true,
        sender_name: req.user.username,
        sender_number: req.user.phone_number,
        timestamp: new Date(),
        status: 'queued',
        reply_to_message_id: replyTo,
        media_url: mediaUrl
      });

      // Registrar auditoria específica
      await AuditService.logMessageSend({
        userId: req.user.id,
        tenantId: req.user.tenant_id,
        messageId: message.id,
        conversationId: conversation.id,
        messageType,
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        data: message,
        message: 'Mensagem enviada com sucesso'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao enviar mensagem',
        error: error.message
      });
    }
  }
);

/**
 * @route GET /api/security-example/users
 * @desc Listar usuários (apenas gestores e admins)
 * @access Gestor ou superior
 */
router.get('/users',
  authenticateToken,
  validateTenantHeader,
  requireManagerOrAbove,
  auditMiddleware('read', 'users'),
  async (req, res) => {
    try {
      const { limit = 50, offset = 0 } = req.query;
      
      // Filtrar usuários do mesmo tenant
      const users = await User.findByTenantId(
        req.user.tenant_id,
        parseInt(limit),
        parseInt(offset)
      );

      res.json({
        success: true,
        data: users.map(user => user.toPublicJSON()),
        pagination: {
          limit: parseInt(limit),
          offset: parseInt(offset),
          total: users.length
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao buscar usuários',
        error: error.message
      });
    }
  }
);

/**
 * @route POST /api/security-example/users
 * @desc Criar usuário (apenas admins)
 * @access Admin
 */
router.post('/users',
  authenticateToken,
  validateTenantHeader,
  requireAdmin,
  userValidation.createUser,
  auditMiddleware('create', 'users'),
  async (req, res) => {
    try {
      const userData = {
        ...req.body,
        tenant_id: req.user.tenant_id // Forçar tenant do usuário logado
      };

      const user = await User.create(userData);

      // Registrar auditoria
      await AuditService.logCreate({
        userId: req.user.id,
        tenantId: req.user.tenant_id,
        resource: 'user',
        resourceId: user.id,
        metadata: {
          createdUsername: user.username,
          createdEmail: user.email,
          createdRole: user.role
        },
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.status(201).json({
        success: true,
        data: user.toPublicJSON(),
        message: 'Usuário criado com sucesso'
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao criar usuário',
        error: error.message
      });
    }
  }
);

/**
 * @route GET /api/security-example/audit
 * @desc Listar logs de auditoria (apenas admins)
 * @access Admin
 */
router.get('/audit',
  authenticateToken,
  validateTenantHeader,
  requireAdmin,
  async (req, res) => {
    try {
      const { 
        startDate, 
        endDate, 
        action, 
        resource, 
        userId,
        limit = 100, 
        offset = 0 
      } = req.query;

      const filters = {
        startDate,
        endDate,
        action,
        resource,
        userId: userId ? parseInt(userId) : undefined,
        limit: parseInt(limit),
        offset: parseInt(offset)
      };

      const logs = await AuditService.getLogsByTenant(req.user.tenant_id, filters);

      res.json({
        success: true,
        data: logs,
        pagination: {
          limit: parseInt(limit),
          offset: parseInt(offset),
          total: logs.length
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao buscar logs de auditoria',
        error: error.message
      });
    }
  }
);

/**
 * @route GET /api/security-example/audit/stats
 * @desc Estatísticas de auditoria (apenas admins)
 * @access Admin
 */
router.get('/audit/stats',
  authenticateToken,
  validateTenantHeader,
  requireAdmin,
  async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      
      const filters = { startDate, endDate };
      const stats = await AuditService.getStats(req.user.tenant_id, filters);

      res.json({
        success: true,
        data: stats
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao buscar estatísticas de auditoria',
        error: error.message
      });
    }
  }
);

/**
 * @route POST /api/security-example/test-permission
 * @desc Testar permissão específica
 * @access Autenticado
 */
router.post('/test-permission',
  authenticateToken,
  validateTenantHeader,
  async (req, res) => {
    try {
      const { permission } = req.body;
      
      if (!permission) {
        return res.status(400).json({
          success: false,
          message: 'Permissão é obrigatória'
        });
      }

      const hasPermission = require('../middleware/rbac').hasPermission(req.user, permission);

      res.json({
        success: true,
        data: {
          permission,
          hasPermission,
          userRole: req.user.role,
          userId: req.user.id
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Erro ao testar permissão',
        error: error.message
      });
    }
  }
);

module.exports = router;
