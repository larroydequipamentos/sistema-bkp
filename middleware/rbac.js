/**
 * Sistema RBAC (Role-Based Access Control)
 * Perfis: admin, gestor, agente, read-only
 */

const logger = require('../utils/logger');

// Definição das permissões por role
const ROLE_PERMISSIONS = {
  admin: [
    'users:create', 'users:read', 'users:update', 'users:delete',
    'conversations:create', 'conversations:read', 'conversations:update', 'conversations:delete',
    'messages:create', 'messages:read', 'messages:update', 'messages:delete',
    'instances:create', 'instances:read', 'instances:update', 'instances:delete',
    'automation:create', 'automation:read', 'automation:update', 'automation:delete',
    'reports:read', 'settings:read', 'settings:update',
    'audit:read', 'tenant:manage'
  ],
  gestor: [
    'users:read', 'users:update',
    'conversations:create', 'conversations:read', 'conversations:update',
    'messages:create', 'messages:read', 'messages:update',
    'instances:read', 'instances:update',
    'automation:create', 'automation:read', 'automation:update',
    'reports:read', 'settings:read'
  ],
  agente: [
    'conversations:read', 'conversations:update',
    'messages:create', 'messages:read', 'messages:update',
    'instances:read',
    'automation:read'
  ],
  'read-only': [
    'conversations:read',
    'messages:read',
    'instances:read',
    'reports:read'
  ]
};

// Hierarquia de roles (roles superiores herdam permissões das inferiores)
const ROLE_HIERARCHY = {
  admin: ['gestor', 'agente', 'read-only'],
  gestor: ['agente', 'read-only'],
  agente: ['read-only'],
  'read-only': []
};

/**
 * Verifica se um usuário tem uma permissão específica
 * @param {Object} user - Objeto do usuário
 * @param {string} permission - Permissão a ser verificada (formato: resource:action)
 * @returns {boolean}
 */
function hasPermission(user, permission) {
  if (!user || !user.role) {
    return false;
  }

  const userRole = user.role.toLowerCase();
  const userPermissions = ROLE_PERMISSIONS[userRole] || [];
  
  // Verificar permissão direta
  if (userPermissions.includes(permission)) {
    return true;
  }

  // Verificar permissões herdadas da hierarquia
  const inheritedRoles = ROLE_HIERARCHY[userRole] || [];
  for (const inheritedRole of inheritedRoles) {
    const inheritedPermissions = ROLE_PERMISSIONS[inheritedRole] || [];
    if (inheritedPermissions.includes(permission)) {
      return true;
    }
  }

  return false;
}

/**
 * Middleware para verificar permissões específicas
 * @param {string|Array} permissions - Permissão(ões) necessária(s)
 * @param {string} mode - 'any' (qualquer uma) ou 'all' (todas)
 * @returns {Function}
 */
function requirePermission(permissions, mode = 'any') {
  return (req, res, next) => {
    try {
      if (!req.user) {
        logger.warn('Tentativa de acesso sem usuário autenticado', {
          ip: req.ip,
          userAgent: req.get('User-Agent')
        });
        return res.status(401).json({
          success: false,
          message: 'Usuário não autenticado'
        });
      }

      const permissionList = Array.isArray(permissions) ? permissions : [permissions];
      let hasRequiredPermission = false;

      if (mode === 'all') {
        hasRequiredPermission = permissionList.every(permission => 
          hasPermission(req.user, permission)
        );
      } else {
        hasRequiredPermission = permissionList.some(permission => 
          hasPermission(req.user, permission)
        );
      }

      if (!hasRequiredPermission) {
        logger.warn('Acesso negado por falta de permissão', {
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          requiredPermissions: permissionList,
          ip: req.ip,
          path: req.path,
          method: req.method
        });

        return res.status(403).json({
          success: false,
          message: 'Acesso negado. Permissões insuficientes.',
          required: permissionList,
          userRole: req.user.role
        });
      }

      logger.debug('Acesso autorizado', {
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        permissions: permissionList,
        path: req.path
      });

      next();
    } catch (error) {
      logger.error('Erro na verificação de permissões', {
        error: error.message,
        stack: error.stack,
        userId: req.user?.id,
        path: req.path
      });

      return res.status(500).json({
        success: false,
        message: 'Erro interno na verificação de permissões'
      });
    }
  };
}

/**
 * Middleware para verificar se o usuário é admin
 */
function requireAdmin(req, res, next) {
  return requirePermission(['tenant:manage'], 'any')(req, res, next);
}

/**
 * Middleware para verificar se o usuário é gestor ou superior
 */
function requireManagerOrAbove(req, res, next) {
  return requirePermission(['users:read', 'reports:read'], 'any')(req, res, next);
}

/**
 * Middleware para verificar se o usuário é agente ou superior
 */
function requireAgentOrAbove(req, res, next) {
  return requirePermission(['messages:create', 'conversations:read'], 'any')(req, res, next);
}

/**
 * Middleware para verificar acesso a recursos do próprio tenant
 * @param {string} resourceIdParam - Nome do parâmetro que contém o ID do recurso
 * @returns {Function}
 */
function requireOwnTenantResource(resourceIdParam = 'id') {
  return (req, res, next) => {
    try {
      if (!req.user || !req.user.tenant_id) {
        return res.status(401).json({
          success: false,
          message: 'Usuário não autenticado ou sem tenant'
        });
      }

      const resourceId = req.params[resourceIdParam];
      if (!resourceId) {
        return res.status(400).json({
          success: false,
          message: 'ID do recurso não fornecido'
        });
      }

      // Verificar se o recurso pertence ao tenant do usuário
      // Esta verificação será implementada nos repositórios
      req.tenantId = req.user.tenant_id;
      req.resourceId = resourceId;

      next();
    } catch (error) {
      logger.error('Erro na verificação de tenant', {
        error: error.message,
        userId: req.user?.id,
        resourceId: req.params[resourceIdParam]
      });

      return res.status(500).json({
        success: false,
        message: 'Erro interno na verificação de tenant'
      });
    }
  };
}

/**
 * Middleware para logging de auditoria
 * @param {string} action - Ação sendo realizada
 * @param {string} resource - Recurso sendo acessado
 * @returns {Function}
 */
function auditLog(action, resource) {
  return (req, res, next) => {
    const originalSend = res.send;
    
    res.send = function(data) {
      // Log da ação após a resposta
      logger.info('Ação auditada', {
        userId: req.user?.id,
        username: req.user?.username,
        tenantId: req.user?.tenant_id,
        action,
        resource,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        timestamp: new Date().toISOString()
      });

      originalSend.call(this, data);
    };

    next();
  };
}

module.exports = {
  hasPermission,
  requirePermission,
  requireAdmin,
  requireManagerOrAbove,
  requireAgentOrAbove,
  requireOwnTenantResource,
  auditLog,
  ROLE_PERMISSIONS,
  ROLE_HIERARCHY
};
