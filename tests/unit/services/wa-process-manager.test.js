/**
 * Testes unitários para o gerenciador de processos WhatsApp
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import WAProcessManager from '../../../services/wa-process-manager';

// Mock do child_process
vi.mock('child_process', () => ({
  spawn: vi.fn()
}));

// Mock do fs
vi.mock('fs', () => ({
  existsSync: vi.fn(() => false),
  mkdirSync: vi.fn()
}));

// Mock do logger
const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
};

// Mock do dbUtils
const mockDbUtils = {
  get: vi.fn(),
  run: vi.fn()
};

describe('WAProcessManager', () => {
  let processManager;
  let mockChildProcess;

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Mock do processo filho
    mockChildProcess = {
      pid: 12345,
      send: vi.fn(),
      on: vi.fn(),
      kill: vi.fn(),
      killed: false,
      stdout: { on: vi.fn() },
      stderr: { on: vi.fn() }
    };

    // Mock do spawn
    const { spawn } = await import('child_process');
    spawn.mockReturnValue(mockChildProcess);

    // Mock do fs
    const fs = await import('fs');
    fs.existsSync.mockReturnValue(false);
    fs.mkdirSync.mockImplementation(() => {});

    // Mock do logger
    vi.doMock('../../../utils/logger', () => ({
      logger: mockLogger
    }));

    // Mock do dbUtils
    vi.doMock('../../../database/database', () => ({
      dbUtils: mockDbUtils
    }));

    processManager = new WAProcessManager();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('startInstance', () => {
    it('deve iniciar nova instância', async () => {
      const instanceId = 'test-instance';
      
      // Mock de resposta do processo
      mockChildProcess.on.mockImplementation((event, callback) => {
        if (event === 'message') {
          // Simular resposta de ready
          setTimeout(() => {
            callback({ type: 'ready', instanceId });
          }, 10);
        }
      });

      const result = await processManager.startInstance(instanceId);

      expect(result).toBeDefined();
      expect(result.id).toBe(instanceId);
      expect(result.process).toBe(mockChildProcess);
      expect(processManager.processes.has(instanceId)).toBe(true);
    });

    it('deve falhar se instância já existe', async () => {
      const instanceId = 'test-instance';
      
      // Adicionar instância existente
      processManager.processes.set(instanceId, { id: instanceId });

      await expect(processManager.startInstance(instanceId))
        .rejects.toThrow(`Instância ${instanceId} já está rodando`);
    });

    it('deve falhar se máximo de instâncias atingido', async () => {
      // Configurar máximo de 1 instância
      processManager.maxInstances = 1;
      processManager.processes.set('existing', { id: 'existing' });

      await expect(processManager.startInstance('new-instance'))
        .rejects.toThrow('Máximo de 1 instâncias atingido');
    });
  });

  describe('stopInstance', () => {
    it('deve parar instância existente', async () => {
      const instanceId = 'test-instance';
      const processInfo = {
        id: instanceId,
        process: mockChildProcess,
        status: 'ready'
      };
      
      processManager.processes.set(instanceId, processInfo);

      // Mock de resposta do processo
      mockChildProcess.on.mockImplementation((event, callback) => {
        if (event === 'exit') {
          setTimeout(() => {
            callback(0);
          }, 10);
        }
      });

      await processManager.stopInstance(instanceId);

      expect(mockChildProcess.send).toHaveBeenCalledWith({ type: 'shutdown' });
      expect(processManager.processes.has(instanceId)).toBe(false);
    });

    it('deve falhar se instância não existe', async () => {
      await expect(processManager.stopInstance('nonexistent'))
        .rejects.toThrow('Instância nonexistent não encontrada');
    });
  });

  describe('getInstancesStatus', () => {
    it('deve retornar status de todas as instâncias', () => {
      const processInfo1 = {
        id: 'instance1',
        status: 'ready',
        errorCount: 0,
        messageCount: 5,
        startedAt: new Date(Date.now() - 60000),
        lastHealthCheck: new Date(),
        process: { pid: 12345 },
        restartCount: 0
      };

      const processInfo2 = {
        id: 'instance2',
        status: 'qr_needed',
        errorCount: 2,
        messageCount: 0,
        startedAt: new Date(Date.now() - 30000),
        lastHealthCheck: new Date(),
        process: { pid: 12346 },
        restartCount: 1
      };

      processManager.processes.set('instance1', processInfo1);
      processManager.processes.set('instance2', processInfo2);

      const status = processManager.getInstancesStatus();

      expect(status).toHaveLength(2);
      expect(status[0]).toMatchObject({
        id: 'instance1',
        status: 'ready',
        connected: true,
        qrPending: false,
        errors: 0,
        messageCount: 5
      });
      expect(status[1]).toMatchObject({
        id: 'instance2',
        status: 'qr_needed',
        connected: false,
        qrPending: true,
        errors: 2,
        messageCount: 0
      });
    });
  });

  describe('getInstanceStatus', () => {
    it('deve retornar status de instância específica', () => {
      const processInfo = {
        id: 'test-instance',
        status: 'ready',
        errorCount: 0,
        messageCount: 10,
        startedAt: new Date(Date.now() - 120000),
        lastHealthCheck: new Date(),
        process: { pid: 12345 },
        restartCount: 0
      };

      processManager.processes.set('test-instance', processInfo);

      const status = processManager.getInstanceStatus('test-instance');

      expect(status).toMatchObject({
        id: 'test-instance',
        status: 'ready',
        connected: true,
        qrPending: false,
        errors: 0,
        messageCount: 10
      });
    });

    it('deve retornar null se instância não existe', () => {
      const status = processManager.getInstanceStatus('nonexistent');
      expect(status).toBeNull();
    });
  });

  describe('sendMessage', () => {
    it('deve enviar mensagem via instância', async () => {
      const instanceId = 'test-instance';
      const messageData = { jid: 'test@c.us', content: 'Hello' };
      
      const processInfo = {
        id: instanceId,
        status: 'ready',
        process: mockChildProcess
      };

      processManager.processes.set(instanceId, processInfo);

      // Mock de resposta do processo
      mockChildProcess.on.mockImplementation((event, callback) => {
        if (event === 'message') {
          setTimeout(() => {
            callback({
              messageId: 'msg-123',
              success: true,
              result: { waMsgId: 'wa-123' }
            });
          }, 10);
        }
      });

      const result = await processManager.sendMessage(instanceId, messageData);

      expect(mockChildProcess.send).toHaveBeenCalledWith({
        type: 'sendMessage',
        messageId: expect.any(String),
        data: messageData
      });
      expect(result).toEqual({ waMsgId: 'wa-123' });
    });

    it('deve falhar se instância não existe', async () => {
      await expect(processManager.sendMessage('nonexistent', {}))
        .rejects.toThrow('Instância nonexistent não encontrada');
    });

    it('deve falhar se instância não está pronta', async () => {
      const instanceId = 'test-instance';
      const processInfo = {
        id: instanceId,
        status: 'connecting',
        process: mockChildProcess
      };

      processManager.processes.set(instanceId, processInfo);

      await expect(processManager.sendMessage(instanceId, {}))
        .rejects.toThrow(`Instância ${instanceId} não está pronta`);
    });
  });

  describe('getOptimizedChromiumFlags', () => {
    it('deve retornar flags otimizadas', () => {
      const flags = processManager.getOptimizedChromiumFlags();

      expect(flags).toContain('--no-sandbox');
      expect(flags).toContain('--disable-setuid-sandbox');
      expect(flags).toContain('--disable-dev-shm-usage');
      expect(flags).toContain('--disable-gpu');
      expect(flags).toContain('--no-first-run');
      expect(flags).toContain('--no-zygote');
    });

    it('deve adaptar flags baseado no ambiente', () => {
      process.env.NODE_ENV = 'production';
      
      const flags = processManager.getOptimizedChromiumFlags();

      expect(flags).toContain('--disable-extensions');
      expect(flags).toContain('--disable-plugins');
    });
  });
});

