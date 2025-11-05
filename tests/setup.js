/**
 * Setup global para testes
 * Configura ambiente de teste e mocks necessários
 */

import { beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { jest } from '@jest/globals';

// Configurar variáveis de ambiente para teste
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error'; // Reduzir logs durante testes
process.env.ENABLE_METRICS = 'false';
process.env.ENABLE_RATE_LIMITING = 'false';
process.env.ENABLE_AUDIT_LOGS = 'false';
process.env.REDIS_URL = 'redis://localhost:6379/test';
process.env.DB_PATH = ':memory:'; // Usar banco em memória para testes
process.env.WHATSAPP_SESSION_PATH = './test-sessions';
process.env.MAX_WHATSAPP_INSTANCES = '1';
process.env.WA_PROCESS_TIMEOUT = '10000';
process.env.WA_HEALTH_CHECK_INTERVAL = '5000';

// Mock do logger para evitar spam nos testes
global.mockLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  child: jest.fn(() => global.mockLogger),
  request: jest.fn(() => global.mockLogger),
  logRequest: jest.fn(),
  logError: jest.fn(),
  logServerStart: jest.fn(),
  logWhatsAppInit: jest.fn(),
  socket: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  }
};

// Mock do Redis
global.mockRedis = {
  connect: jest.fn(() => Promise.resolve(true)),
  disconnect: jest.fn(() => Promise.resolve()),
  isConnected: jest.fn(() => true),
  get: jest.fn(() => Promise.resolve(null)),
  set: jest.fn(() => Promise.resolve('OK')),
  del: jest.fn(() => Promise.resolve(1)),
  exists: jest.fn(() => Promise.resolve(0)),
  expire: jest.fn(() => Promise.resolve(1)),
  getStats: jest.fn(() => Promise.resolve({
    connected: true,
    memory: { used: '1MB', peak: '2MB' },
    keys: 0,
    uptime: 1000
  }))
};

// Mock do WhatsApp Service
global.mockWhatsAppService = {
  initialize: jest.fn(() => Promise.resolve()),
  getStatus: jest.fn(() => ({
    connected: true,
    ready: true,
    phoneNumber: '5511999999999',
    qrCode: null,
    state: 'ready'
  })),
  sendMessage: jest.fn(() => Promise.resolve({
    success: true,
    message: { id: 'test-msg-123' }
  })),
  disconnect: jest.fn(() => Promise.resolve()),
  reconnect: jest.fn(() => Promise.resolve())
};

// Mock do WebSocket
global.mockIO = {
  emit: jest.fn(),
  to: jest.fn(() => global.mockIO),
  in: jest.fn(() => global.mockIO),
  engine: {
    clientsCount: 1
  }
};

// Setup global antes de todos os testes
beforeAll(async () => {
  // Mock de módulos que fazem I/O
  jest.doMock('../utils/logger', () => ({
    logger: global.mockLogger
  }));

  jest.doMock('../lib/redis', () => ({
    default: global.mockRedis,
    redisClient: global.mockRedis
  }));

  jest.doMock('../services/whatsapp', () => ({
    default: global.mockWhatsAppService,
    ensureReady: jest.fn(() => Promise.resolve(true))
  }));

  // Configurar global.io
  global.io = global.mockIO;

  // Configurar global.whatsappService
  global.whatsappService = global.mockWhatsAppService;

  console.log('🧪 Setup de testes concluído');
});

// Cleanup após todos os testes
afterAll(async () => {
  // Limpar mocks
  jest.clearAllMocks();
  jest.resetAllMocks();
  
  console.log('🧹 Cleanup de testes concluído');
});

// Setup antes de cada teste
beforeEach(() => {
  // Reset de mocks antes de cada teste
  jest.clearAllMocks();
});

// Cleanup após cada teste
afterEach(() => {
  // Limpar estado global se necessário
  if (global.waProcessManager) {
    global.waProcessManager = null;
  }
});

// Utilitários para testes
global.testUtils = {
  // Criar dados de teste
  createTestUser: () => ({
    id: 1,
    username: 'test@example.com',
    email: 'test@example.com',
    role: 'admin',
    tenant_id: '00000000-0000-0000-0000-000000000000'
  }),

  createTestConversation: () => ({
    id: 1,
    user_id: 1,
    contact_number: '5511999999999',
    contact_name: 'Test Contact',
    conversation_type: 'individual',
    created_at: new Date(),
    updated_at: new Date()
  }),

  createTestMessage: () => ({
    id: 1,
    conversation_id: 1,
    user_id: 1,
    message_id: 'test-msg-123',
    content: 'Test message',
    message_type: 'text',
    is_from_user: true,
    timestamp: new Date(),
    status: 'sent'
  }),

  // Mock de requisição HTTP
  createMockRequest: (overrides = {}) => ({
    method: 'GET',
    url: '/api/test',
    headers: {},
    body: {},
    user: global.testUtils.createTestUser(),
    ...overrides
  }),

  // Mock de resposta HTTP
  createMockResponse: () => {
    const res = {
      status: jest.fn(() => res),
      json: jest.fn(() => res),
      send: jest.fn(() => res),
      end: jest.fn(() => res)
    };
    return res;
  },

  // Aguardar com timeout
  waitFor: (condition, timeout = 5000) => {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const check = () => {
        if (condition()) {
          resolve();
        } else if (Date.now() - start > timeout) {
          reject(new Error('Timeout waiting for condition'));
        } else {
          setTimeout(check, 10);
        }
      };
      check();
    });
  }
};

export {};

