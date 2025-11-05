/**
 * Middleware para configuração do Swagger/OpenAPI
 * @fileoverview Configuração do Swagger UI e ReDoc para documentação da API
 */

const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const fs = require('fs');
const path = require('path');
const YAML = require('js-yaml');
// const logger = require('../utils/logger');
const logger = console;

/**
 * Carregar especificação OpenAPI do arquivo YAML
 * @returns {Object} Especificação OpenAPI
 */
function loadOpenAPISpec() {
  try {
    const specPath = path.join(__dirname, '../docs/openapi.yaml');
    
    if (!fs.existsSync(specPath)) {
      logger.warn('Arquivo openapi.yaml não encontrado, usando especificação padrão');
      return getDefaultOpenAPISpec();
    }

    const fileContents = fs.readFileSync(specPath, 'utf8');
    const spec = YAML.load(fileContents);
    
    // Adicionar informações dinâmicas
    spec.info.version = process.env.npm_package_version || '1.0.0';
    spec.servers = [
      {
        url: `http://localhost:${process.env.PORT || 4000}`,
        description: 'Servidor de desenvolvimento'
      }
    ];

    logger.info('Especificação OpenAPI carregada com sucesso');
    return spec;
  } catch (error) {
    logger.error('Erro ao carregar especificação OpenAPI:', error);
    return getDefaultOpenAPISpec();
  }
}

/**
 * Especificação OpenAPI padrão (fallback)
 * @returns {Object} Especificação OpenAPI básica
 */
function getDefaultOpenAPISpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'WhatsApp Multi-User API',
      description: 'Sistema de multi-usuários para WhatsApp usando um único número',
      version: '1.0.0',
      contact: {
        name: 'Diego',
        email: 'diego@larroyd.ind.br'
      }
    },
    servers: [
      {
        url: `http://localhost:${process.env.PORT || 4000}`,
        description: 'Servidor de desenvolvimento'
      }
    ],
    paths: {},
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    }
  };
}

/**
 * Configurações do Swagger UI
 */
const swaggerUiOptions = {
  customCss: `
    .swagger-ui .topbar { display: none; }
    .swagger-ui .info .title { color: #3b82f6; }
    .swagger-ui .scheme-container { background: #f8fafc; padding: 15px; border-radius: 8px; }
    .swagger-ui .btn.authorize { background-color: #3b82f6; border-color: #3b82f6; }
    .swagger-ui .btn.authorize:hover { background-color: #2563eb; border-color: #2563eb; }
    .swagger-ui .auth-wrapper .auth-btn-wrapper .btn-done { background-color: #10b981; border-color: #10b981; }
    .swagger-ui .auth-wrapper .auth-btn-wrapper .btn-done:hover { background-color: #059669; border-color: #059669; }
  `,
  customSiteTitle: 'WhatsApp Multi-User API Documentation',
  customfavIcon: '/favicon.ico',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: true,
    filter: true,
    tryItOutEnabled: true,
    requestInterceptor: (req) => {
      // Adicionar headers de segurança
      req.headers['X-Requested-With'] = 'XMLHttpRequest';
      return req;
    },
    responseInterceptor: (res) => {
      // Log de respostas para debugging
      logger.debug('Swagger UI response:', {
        url: res.url,
        status: res.status,
        statusText: res.statusText
      });
      return res;
    }
  }
};

/**
 * Configurações do ReDoc
 */
const redocOptions = {
  title: 'WhatsApp Multi-User API Documentation',
  theme: {
    colors: {
      primary: {
        main: '#3b82f6'
      }
    },
    typography: {
      fontSize: '14px',
      lineHeight: '1.5em',
      code: {
        fontSize: '13px',
        fontFamily: 'Consolas, Monaco, "Andale Mono", "Ubuntu Mono", monospace'
      },
      headings: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontWeight: '600'
      }
    },
    spacing: {
      unit: 5,
      sectionHorizontal: 40,
      sectionVertical: 40
    },
    breakpoints: {
      medium: '50rem',
      large: '85rem',
      xlarge: '120rem'
    },
    schema: {
      linesColor: '#e2e8f0',
      defaultDetailsWidth: '50%',
      typeNameColor: '#64748b',
      typeTitleColor: '#1e293b',
      requireLabelColor: '#dc2626',
      labelsTextSize: '0.9em',
      nestingSpacing: '1em',
      arrow: {
        size: '1.2em',
        color: '#64748b'
      }
    },
    rightPanel: {
      backgroundColor: '#f8fafc',
      width: '40%',
      textColor: '#374151'
    }
  },
  hideDownloadButton: false,
  hideHostname: false,
  hideLoading: false,
  nativeScrollbars: false,
  pathInMiddlePanel: false,
  requiredPropsFirst: true,
  scrollYOffset: 0,
  showExtensions: false,
  sortPropsAlphabetically: false,
  suppressWarnings: false,
  ungroupTags: false,
  expandSingleSchemaField: false,
  menuToggle: true,
  jsonSampleExpandLevel: 2
};

/**
 * Middleware para Swagger UI
 * @param {Object} app - Express app
 */
function setupSwaggerUI(app) {
  const spec = loadOpenAPISpec();
  
  // Endpoint para JSON da especificação
  app.get('/api/docs.json', (req, res) => {
    try {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET');
      res.json(spec);
    } catch (error) {
      logger.error('Erro ao servir docs.json:', error);
      res.status(500).json({ error: 'Erro ao carregar especificação' });
    }
  });

  // Swagger UI
  app.use('/api/docs', swaggerUi.serve);
  app.get('/api/docs', swaggerUi.setup(spec, swaggerUiOptions));

  logger.info('Swagger UI configurado em /api/docs');
}

/**
 * Middleware para ReDoc
 * @param {Object} app - Express app
 */
function setupReDoc(app) {
  const spec = loadOpenAPISpec();
  
  // ReDoc
  app.get('/api/redoc', (req, res) => {
    try {
      const redocHtml = `
        <!DOCTYPE html>
        <html>
          <head>
            <title>WhatsApp Multi-User API - ReDoc</title>
            <meta charset="utf-8"/>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <link href="https://fonts.googleapis.com/css?family=Inter:300,400,700,900" rel="stylesheet">
            <style>
              body {
                margin: 0;
                padding: 0;
              }
              .redoc-container {
                font-family: 'Inter', system-ui, sans-serif;
              }
            </style>
          </head>
          <body>
            <div id="redoc-container"></div>
            <script src="https://cdn.jsdelivr.net/npm/redoc@2.1.3/bundles/redoc.standalone.js"></script>
            <script>
              Redoc.init(${JSON.stringify(spec)}, ${JSON.stringify(redocOptions)}, document.getElementById('redoc-container'));
            </script>
          </body>
        </html>
      `;
      
      res.setHeader('Content-Type', 'text/html');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(redocHtml);
    } catch (error) {
      logger.error('Erro ao servir ReDoc:', error);
      res.status(500).send('Erro ao carregar ReDoc');
    }
  });

  logger.info('ReDoc configurado em /api/redoc');
}

/**
 * Middleware para documentação da API
 * @param {Object} app - Express app
 */
function setupAPIDocumentation(app) {
  try {
    setupSwaggerUI(app);
    setupReDoc(app);
    
    // Endpoint de informações da documentação
    app.get('/api/docs/info', (req, res) => {
      const spec = loadOpenAPISpec();
      res.json({
        success: true,
        data: {
          title: spec.info.title,
          version: spec.info.version,
          description: spec.info.description,
          endpoints: {
            swaggerUI: '/api/docs',
            redoc: '/api/redoc',
            openapiJson: '/api/docs.json'
          },
          contact: spec.info.contact,
          servers: spec.servers
        }
      });
    });

    logger.info('✅ Documentação da API configurada com sucesso');
    logger.info('📖 Swagger UI: http://localhost:' + (process.env.PORT || 4000) + '/api/docs');
    logger.info('📖 ReDoc: http://localhost:' + (process.env.PORT || 4000) + '/api/redoc');
    logger.info('📄 OpenAPI JSON: http://localhost:' + (process.env.PORT || 4000) + '/api/docs.json');
    
  } catch (error) {
    logger.error('❌ Erro ao configurar documentação da API:', error);
  }
}

module.exports = {
  setupAPIDocumentation,
  setupSwaggerUI,
  setupReDoc,
  loadOpenAPISpec,
  swaggerUiOptions,
  redocOptions
};
