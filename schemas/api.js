/**
 * Schemas Zod para validação e documentação da API
 * @fileoverview Schemas de validação usando Zod para todas as rotas da API
 */

const { z } = require('zod');

/**
 * Schemas de Usuário
 */
const UserSchema = z.object({
  id: z.number().int().positive(),
  username: z.string().min(3).max(50),
  email: z.string().email(),
  role: z.enum(['admin', 'agent', 'user']),
  phone_number: z.string().optional(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime().optional()
});

const CreateUserSchema = z.object({
  username: z.string().min(3).max(50),
  email: z.string().email(),
  password: z.string().min(6),
  phone_number: z.string().optional()
});

const UpdateUserSchema = z.object({
  username: z.string().min(3).max(50).optional(),
  email: z.string().email().optional(),
  phone_number: z.string().optional()
});

/**
 * Schemas de Autenticação
 */
const LoginSchema = z.object({
  username: z.string().optional(),
  email: z.string().email().optional(),
  password: z.string().min(1)
}).refine(data => data.username || data.email, {
  message: "Username ou email é obrigatório"
});

const AuthResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  data: z.object({
    user: UserSchema,
    token: z.string()
  })
});

/**
 * Schemas de Conversa
 */
const ConversationSchema = z.object({
  id: z.number().int().positive(),
  user_id: z.number().int().positive(),
  contact_name: z.string(),
  contact_number: z.string(),
  last_message: z.string().optional(),
  last_message_time: z.string().datetime().optional(),
  unread_count: z.number().int().min(0),
  pinned: z.boolean(),
  labels: z.array(z.string()).optional(),
  created_at: z.string().datetime()
});

const CreateConversationSchema = z.object({
  contact_name: z.string().min(1),
  contact_number: z.string().min(1),
  user_id: z.number().int().positive().optional()
});

/**
 * Schemas de Mensagem
 */
const MessageSchema = z.object({
  id: z.number().int().positive(),
  conversation_id: z.number().int().positive(),
  user_id: z.number().int().positive(),
  message_id: z.string(),
  content: z.string(),
  message_type: z.enum(['text', 'image', 'video', 'audio', 'document']),
  is_from_user: z.boolean(),
  timestamp: z.string().datetime(),
  status: z.enum(['pending', 'sent', 'delivered', 'read', 'error']),
  ack: z.number().int().min(0).max(3),
  media_url: z.string().optional(),
  media_filename: z.string().optional(),
  media_size: z.number().int().positive().optional(),
  media_mime_type: z.string().optional(),
  media_width: z.number().int().positive().optional(),
  media_height: z.number().int().positive().optional(),
  media_duration_sec: z.number().positive().optional(),
  created_at: z.string().datetime()
});

const SendMessageSchema = z.object({
  targetId: z.string().min(1),
  content: z.string().min(1),
  messageType: z.enum(['text', 'image', 'video', 'audio', 'document']).default('text'),
  isGroup: z.boolean().default(false),
  conversationId: z.number().int().positive().optional()
});

/**
 * Schemas de WhatsApp
 */
const WhatsAppStatusSchema = z.object({
  isReady: z.boolean(),
  status: z.enum(['disconnected', 'connecting', 'connected', 'qr_code', 'authenticated']),
  qrCode: z.string().optional(),
  lastSeen: z.string().datetime().optional(),
  phoneNumber: z.string().optional()
});

/**
 * Schemas de Mídia
 */
const MediaUploadSchema = z.object({
  file: z.any(), // File object from multer
  conversationId: z.number().int().positive().optional(),
  messageType: z.enum(['image', 'video', 'audio', 'document']).optional(),
  caption: z.string().optional()
});

const MediaResponseSchema = z.object({
  filename: z.string(),
  url: z.string(),
  size: z.number().int().positive(),
  mimeType: z.string(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSec: z.number().positive().optional()
});

/**
 * Schemas de Segurança
 */
const SecurityHeadersSchema = z.object({
  current: z.object({
    'content-security-policy': z.string().optional(),
    'strict-transport-security': z.string().optional(),
    'x-content-type-options': z.string().optional(),
    'x-frame-options': z.string().optional(),
    'x-xss-protection': z.string().optional(),
    'referrer-policy': z.string().optional(),
    'cross-origin-opener-policy': z.string().optional(),
    'cross-origin-resource-policy': z.string().optional(),
    'permissions-policy': z.string().optional()
  }),
  config: z.object({
    csp: z.object({
      directives: z.record(z.any())
    }),
    hsts: z.object({
      maxAge: z.number(),
      includeSubDomains: z.boolean(),
      preload: z.boolean().optional()
    })
  }),
  environment: z.object({
    nodeEnv: z.string(),
    corsOrigins: z.array(z.string()),
    isProduction: z.boolean()
  }),
  request: z.object({
    protocol: z.string(),
    secure: z.boolean(),
    host: z.string(),
    origin: z.string().optional(),
    referer: z.string().optional(),
    userAgent: z.string().optional(),
    forwardedProto: z.string().optional(),
    forwardedFor: z.string().optional()
  })
});

const SecurityTestSchema = z.object({
  cspTest: z.object({
    hasCSP: z.boolean(),
    cspValue: z.string().optional()
  }),
  hstsTest: z.object({
    hasHSTS: z.boolean(),
    hstsValue: z.string().optional()
  }),
  frameOptionsTest: z.object({
    hasFrameOptions: z.boolean(),
    frameOptionsValue: z.string().optional()
  }),
  noSniffTest: z.object({
    hasNoSniff: z.boolean(),
    noSniffValue: z.string().optional()
  }),
  xssProtectionTest: z.object({
    hasXSSProtection: z.boolean(),
    xssProtectionValue: z.string().optional()
  }),
  referrerPolicyTest: z.object({
    hasReferrerPolicy: z.boolean(),
    referrerPolicyValue: z.string().optional()
  }),
  securityScore: z.number().int().min(0).max(100)
});

/**
 * Schemas de Health Check
 */
const HealthCheckSchema = z.object({
  status: z.enum(['healthy', 'unhealthy', 'degraded']),
  timestamp: z.string().datetime(),
  uptime: z.number().positive(),
  checks: z.object({
    database: z.object({
      status: z.string(),
      responseTime: z.number().positive().optional()
    }),
    redis: z.object({
      status: z.string(),
      responseTime: z.number().positive().optional()
    }),
    whatsapp: z.object({
      status: z.string(),
      isReady: z.boolean().optional()
    })
  }).optional()
});

const ReadinessCheckSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  timestamp: z.string().datetime(),
  checks: z.object({
    database: z.object({
      status: z.string(),
      connected: z.boolean()
    }),
    redis: z.object({
      status: z.string(),
      connected: z.boolean()
    }),
    whatsapp: z.object({
      status: z.string(),
      connected: z.boolean()
    })
  })
});

/**
 * Schemas de Métricas
 */
const MetricsSchema = z.object({
  requests: z.object({
    total: z.number().int().min(0),
    success: z.number().int().min(0),
    error: z.number().int().min(0),
    averageResponseTime: z.number().positive()
  }),
  whatsapp: z.object({
    isConnected: z.boolean(),
    messagesSent: z.number().int().min(0),
    messagesReceived: z.number().int().min(0),
    lastActivity: z.string().datetime().optional()
  }),
  system: z.object({
    memory: z.object({
      used: z.number().positive(),
      total: z.number().positive(),
      percentage: z.number().min(0).max(100)
    }),
    cpu: z.object({
      usage: z.number().min(0).max(100)
    }),
    uptime: z.number().positive()
  })
});

/**
 * Schemas de Resposta Padrão
 */
const SuccessResponseSchema = z.object({
  success: z.literal(true),
  message: z.string(),
  data: z.any().optional()
});

const ErrorResponseSchema = z.object({
  success: z.literal(false),
  message: z.string(),
  error: z.string().optional(),
  details: z.any().optional()
});

/**
 * Schemas de Paginação
 */
const PaginationSchema = z.object({
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
  total: z.number().int().min(0).optional(),
  hasMore: z.boolean().optional()
});

const PaginatedResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(z.any()),
  pagination: PaginationSchema
});

/**
 * Exemplos para documentação
 */
const examples = {
  user: {
    id: 1,
    username: "diego",
    email: "diego@larroyd.ind.br",
    role: "admin",
    phone_number: "+5511999999999",
    created_at: "2024-01-01T00:00:00.000Z",
    updated_at: "2024-01-01T00:00:00.000Z"
  },
  
  conversation: {
    id: 1,
    user_id: 1,
    contact_name: "João Silva",
    contact_number: "5511999999999",
    last_message: "Olá! Como posso ajudá-lo?",
    last_message_time: "2024-01-01T12:00:00.000Z",
    unread_count: 3,
    pinned: false,
    labels: ["importante", "cliente"],
    created_at: "2024-01-01T00:00:00.000Z"
  },
  
  message: {
    id: 1,
    conversation_id: 1,
    user_id: 1,
    message_id: "3EB0C767D26A1B5A0C8A",
    content: "Olá! Como posso ajudá-lo?",
    message_type: "text",
    is_from_user: true,
    timestamp: "2024-01-01T12:00:00.000Z",
    status: "sent",
    ack: 3,
    created_at: "2024-01-01T00:00:00.000Z"
  },
  
  whatsappStatus: {
    isReady: true,
    status: "connected",
    lastSeen: "2024-01-01T12:00:00.000Z",
    phoneNumber: "+5511999999999"
  },
  
  securityHeaders: {
    current: {
      'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'",
      'x-frame-options': "DENY",
      'x-content-type-options': "nosniff"
    },
    config: {
      csp: {
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", "'unsafe-inline'"]
        }
      },
      hsts: {
        maxAge: 15552000,
        includeSubDomains: true
      }
    },
    environment: {
      nodeEnv: "development",
      corsOrigins: ["http://localhost:3000", "http://localhost:5173"],
      isProduction: false
    },
    request: {
      protocol: "http",
      secure: false,
      host: "localhost:4000",
      origin: "http://localhost:3000",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    }
  }
};

module.exports = {
  // Schemas principais
  UserSchema,
  CreateUserSchema,
  UpdateUserSchema,
  LoginSchema,
  AuthResponseSchema,
  ConversationSchema,
  CreateConversationSchema,
  MessageSchema,
  SendMessageSchema,
  WhatsAppStatusSchema,
  MediaUploadSchema,
  MediaResponseSchema,
  SecurityHeadersSchema,
  SecurityTestSchema,
  HealthCheckSchema,
  ReadinessCheckSchema,
  MetricsSchema,
  SuccessResponseSchema,
  ErrorResponseSchema,
  PaginationSchema,
  PaginatedResponseSchema,
  
  // Exemplos
  examples
};

