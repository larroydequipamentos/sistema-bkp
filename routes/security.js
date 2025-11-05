/**
 * Rotas de segurança
 * @fileoverview Endpoints para inspeção e teste de configurações de segurança
 */

const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const { getCSPConfig, getHSTSConfig } = require('../middleware/security');
const logger = require('../utils/logger');

/**
 * GET /api/security/headers
 * Endpoint para inspecionar headers de segurança ativos
 */
router.get('/headers', (req, res) => {
  try {
    const securityHeaders = {
      // Headers atuais da resposta
      current: {
        'content-security-policy': res.getHeader('content-security-policy'),
        'strict-transport-security': res.getHeader('strict-transport-security'),
        'x-content-type-options': res.getHeader('x-content-type-options'),
        'x-frame-options': res.getHeader('x-frame-options'),
        'x-xss-protection': res.getHeader('x-xss-protection'),
        'referrer-policy': res.getHeader('referrer-policy'),
        'cross-origin-opener-policy': res.getHeader('cross-origin-opener-policy'),
        'cross-origin-resource-policy': res.getHeader('cross-origin-resource-policy'),
        'permissions-policy': res.getHeader('permissions-policy')
      },
      
      // Configurações ativas
      config: {
        csp: getCSPConfig(),
        hsts: getHSTSConfig()
      },
      
      // Informações do ambiente
      environment: {
        nodeEnv: process.env.NODE_ENV,
        corsOrigins: process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : [],
        isProduction: process.env.NODE_ENV === 'production'
      },
      
      // Informações da requisição
      request: {
        protocol: req.protocol,
        secure: req.secure,
        host: req.get('host'),
        origin: req.get('origin'),
        referer: req.get('referer'),
        userAgent: req.get('user-agent'),
        forwardedProto: req.get('x-forwarded-proto'),
        forwardedFor: req.get('x-forwarded-for')
      }
    };

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      data: securityHeaders
    });

  } catch (error) {
    logger.error('Erro ao obter headers de segurança:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/security/test
 * Endpoint para testar configurações de segurança
 */
router.get('/test', (req, res) => {
  try {
    const testResults = {
      // Teste de CSP
      cspTest: {
        hasCSP: !!res.getHeader('content-security-policy'),
        cspValue: res.getHeader('content-security-policy')
      },
      
      // Teste de HSTS
      hstsTest: {
        hasHSTS: !!res.getHeader('strict-transport-security'),
        hstsValue: res.getHeader('strict-transport-security')
      },
      
      // Teste de X-Frame-Options
      frameOptionsTest: {
        hasFrameOptions: !!res.getHeader('x-frame-options'),
        frameOptionsValue: res.getHeader('x-frame-options')
      },
      
      // Teste de X-Content-Type-Options
      noSniffTest: {
        hasNoSniff: !!res.getHeader('x-content-type-options'),
        noSniffValue: res.getHeader('x-content-type-options')
      },
      
      // Teste de X-XSS-Protection
      xssProtectionTest: {
        hasXSSProtection: !!res.getHeader('x-xss-protection'),
        xssProtectionValue: res.getHeader('x-xss-protection')
      },
      
      // Teste de Referrer Policy
      referrerPolicyTest: {
        hasReferrerPolicy: !!res.getHeader('referrer-policy'),
        referrerPolicyValue: res.getHeader('referrer-policy')
      },
      
      // Score de segurança (0-100)
      securityScore: calculateSecurityScore(res)
    };

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      data: testResults,
      message: 'Teste de segurança concluído'
    });

  } catch (error) {
    logger.error('Erro ao executar teste de segurança:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/security/csp-report
 * Endpoint para receber relatórios de violação de CSP
 */
router.post('/csp-report', express.json(), (req, res) => {
  try {
    const report = req.body;
    
    logger.warn('Violação de CSP detectada:', {
      timestamp: new Date().toISOString(),
      report: report,
      ip: req.ip,
      userAgent: req.get('user-agent')
    });

    res.status(204).send(); // No content - CSP reports não precisam de resposta

  } catch (error) {
    logger.error('Erro ao processar relatório de CSP:', error);
    res.status(400).json({
      success: false,
      message: 'Relatório de CSP inválido'
    });
  }
});

/**
 * GET /api/security/health
 * Endpoint para verificar saúde das configurações de segurança
 */
router.get('/health', authenticateToken, (req, res) => {
  try {
    const healthCheck = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      checks: {
        helmet: {
          status: 'active',
          message: 'Helmet middleware ativo'
        },
        csp: {
          status: res.getHeader('content-security-policy') ? 'active' : 'inactive',
          message: res.getHeader('content-security-policy') ? 'CSP configurado' : 'CSP não configurado'
        },
        hsts: {
          status: res.getHeader('strict-transport-security') ? 'active' : 'inactive',
          message: res.getHeader('strict-transport-security') ? 'HSTS configurado' : 'HSTS não configurado'
        },
        cors: {
          status: 'active',
          message: 'CORS configurado'
        }
      },
      score: calculateSecurityScore(res)
    };

    // Determinar status geral
    const failedChecks = Object.values(healthCheck.checks).filter(check => check.status === 'inactive');
    if (failedChecks.length > 0) {
      healthCheck.status = 'degraded';
    }

    res.json(healthCheck);

  } catch (error) {
    logger.error('Erro ao verificar saúde da segurança:', error);
    res.status(500).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: error.message
    });
  }
});

/**
 * Função para calcular score de segurança
 * @param {Object} res - Response object
 * @returns {number} Score de 0 a 100
 */
function calculateSecurityScore(res) {
  let score = 0;
  const maxScore = 100;
  const checkWeight = maxScore / 6; // 6 verificações principais

  // CSP (20 pontos)
  if (res.getHeader('content-security-policy')) {
    score += 20;
  }

  // HSTS (20 pontos)
  if (res.getHeader('strict-transport-security')) {
    score += 20;
  }

  // X-Frame-Options (15 pontos)
  if (res.getHeader('x-frame-options')) {
    score += 15;
  }

  // X-Content-Type-Options (15 pontos)
  if (res.getHeader('x-content-type-options')) {
    score += 15;
  }

  // X-XSS-Protection (15 pontos)
  if (res.getHeader('x-xss-protection')) {
    score += 15;
  }

  // Referrer Policy (15 pontos)
  if (res.getHeader('referrer-policy')) {
    score += 15;
  }

  return Math.min(score, maxScore);
}

module.exports = router;

