/**
 * Middleware de validação usando schemas Zod
 * @fileoverview Middleware para validação de dados de entrada usando schemas Zod
 */

const { z } = require('zod');
const logger = require('../utils/logger');

/**
 * Middleware de validação para body da requisição
 * @param {Object} schema - Schema Zod para validação
 * @returns {Function} Middleware function
 */
function validateBody(schema) {
  return (req, res, next) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorDetails = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code
        }));

        logger.warn('Validação de body falhou:', {
          url: req.url,
          method: req.method,
          errors: errorDetails,
          body: req.body
        });

        return res.status(400).json({
          success: false,
          message: 'Dados inválidos',
          errors: errorDetails
        });
      }

      logger.error('Erro na validação de body:', error);
      return res.status(500).json({
        success: false,
        message: 'Erro interno do servidor'
      });
    }
  };
}

/**
 * Middleware de validação para query parameters
 * @param {Object} schema - Schema Zod para validação
 * @returns {Function} Middleware function
 */
function validateQuery(schema) {
  return (req, res, next) => {
    try {
      req.query = schema.parse(req.query);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorDetails = error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message,
            code: err.code
        }));

        logger.warn('Validação de query falhou:', {
          url: req.url,
          method: req.method,
          errors: errorDetails,
          query: req.query
        });

        return res.status(400).json({
          success: false,
          message: 'Parâmetros de consulta inválidos',
          errors: errorDetails
        });
      }

      logger.error('Erro na validação de query:', error);
      return res.status(500).json({
        success: false,
        message: 'Erro interno do servidor'
      });
    }
  };
}

/**
 * Middleware de validação para parâmetros da URL
 * @param {Object} schema - Schema Zod para validação
 * @returns {Function} Middleware function
 */
function validateParams(schema) {
  return (req, res, next) => {
    try {
      req.params = schema.parse(req.params);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorDetails = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code
        }));

        logger.warn('Validação de params falhou:', {
          url: req.url,
          method: req.method,
          errors: errorDetails,
          params: req.params
        });

        return res.status(400).json({
          success: false,
          message: 'Parâmetros da URL inválidos',
          errors: errorDetails
        });
      }

      logger.error('Erro na validação de params:', error);
      return res.status(500).json({
        success: false,
        message: 'Erro interno do servidor'
      });
    }
  };
}

/**
 * Middleware de validação para headers
 * @param {Object} schema - Schema Zod para validação
 * @returns {Function} Middleware function
 */
function validateHeaders(schema) {
  return (req, res, next) => {
    try {
      req.headers = schema.parse(req.headers);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorDetails = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code
        }));

        logger.warn('Validação de headers falhou:', {
          url: req.url,
          method: req.method,
          errors: errorDetails
        });

        return res.status(400).json({
          success: false,
          message: 'Headers inválidos',
          errors: errorDetails
        });
      }

      logger.error('Erro na validação de headers:', error);
      return res.status(500).json({
        success: false,
        message: 'Erro interno do servidor'
      });
    }
  };
}

/**
 * Middleware de validação combinado
 * @param {Object} options - Opções de validação
 * @param {Object} options.body - Schema para body
 * @param {Object} options.query - Schema para query
 * @param {Object} options.params - Schema para params
 * @param {Object} options.headers - Schema para headers
 * @returns {Function} Middleware function
 */
function validate({ body, query, params, headers }) {
  return (req, res, next) => {
    try {
      if (body) {
        req.body = body.parse(req.body);
      }
      if (query) {
        req.query = query.parse(req.query);
      }
      if (params) {
        req.params = params.parse(req.params);
      }
      if (headers) {
        req.headers = headers.parse(req.headers);
      }
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorDetails = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code,
          source: err.path[0] // body, query, params, headers
        }));

        logger.warn('Validação combinada falhou:', {
          url: req.url,
          method: req.method,
          errors: errorDetails
        });

        return res.status(400).json({
          success: false,
          message: 'Dados inválidos',
          errors: errorDetails
        });
      }

      logger.error('Erro na validação combinada:', error);
      return res.status(500).json({
        success: false,
        message: 'Erro interno do servidor'
      });
    }
  };
}

/**
 * Função para validar dados manualmente
 * @param {Object} schema - Schema Zod
 * @param {Object} data - Dados para validar
 * @returns {Object} Dados validados
 * @throws {z.ZodError} Erro de validação
 */
function validateData(schema, data) {
  return schema.parse(data);
}

/**
 * Função para validar dados com tratamento de erro
 * @param {Object} schema - Schema Zod
 * @param {Object} data - Dados para validar
 * @returns {Object} Resultado da validação
 */
function validateDataSafe(schema, data) {
  try {
    const validated = schema.parse(data);
    return { success: true, data: validated };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const errorDetails = error.errors.map(err => ({
        field: err.path.join('.'),
        message: err.message,
        code: err.code
      }));
      
      return { success: false, errors: errorDetails };
    }
    
    return { success: false, errors: [{ message: 'Erro interno de validação' }] };
  }
}

/**
 * Middleware para validar resposta
 * @param {Object} schema - Schema Zod para validar resposta
 * @returns {Function} Middleware function
 */
function validateResponse(schema) {
  return (req, res, next) => {
    const originalSend = res.send;
    
    res.send = function(data) {
      try {
        // Apenas validar se for JSON
        if (res.get('Content-Type')?.includes('application/json')) {
          const jsonData = typeof data === 'string' ? JSON.parse(data) : data;
          schema.parse(jsonData);
        }
        
        return originalSend.call(this, data);
      } catch (error) {
        if (error instanceof z.ZodError) {
          logger.error('Resposta não atende ao schema:', {
            url: req.url,
            method: req.method,
            errors: error.errors,
            data: data
          });
        }
        
        return originalSend.call(this, data);
      }
    };
    
    next();
  };
}

/**
 * Schema para validação de paginação
 */
const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});

/**
 * Schema para validação de IDs numéricos
 */
const idSchema = z.object({
  id: z.coerce.number().int().positive()
});

/**
 * Schema para validação de IDs de string
 */
const stringIdSchema = z.object({
  id: z.string().min(1)
});

module.exports = {
  validateBody,
  validateQuery,
  validateParams,
  validateHeaders,
  validate,
  validateData,
  validateDataSafe,
  validateResponse,
  paginationSchema,
  idSchema,
  stringIdSchema
};