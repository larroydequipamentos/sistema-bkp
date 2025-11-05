/**
 * Testes unitários para o serviço de idempotência
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IdempotencyService } from '../../../services/idempotency';

// Mock do Redis
const mockRedis = {
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  exists: vi.fn(),
  expire: vi.fn()
};

// Mock do logger
const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
};

describe('IdempotencyService', () => {
  let idempotencyService;

  beforeEach(() => {
    vi.clearAllMocks();
    idempotencyService = new IdempotencyService(mockRedis, mockLogger);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('generateKey', () => {
    it('deve gerar chave baseada em método, URL e corpo', () => {
      const key = idempotencyService.generateKey('POST', '/api/messages', { content: 'test' });
      
      expect(key).toMatch(/^idempotency:/);
      expect(key).toContain('POST');
      expect(key).toContain('/api/messages');
    });

    it('deve gerar chaves diferentes para corpos diferentes', () => {
      const key1 = idempotencyService.generateKey('POST', '/api/messages', { content: 'test1' });
      const key2 = idempotencyService.generateKey('POST', '/api/messages', { content: 'test2' });
      
      expect(key1).not.toBe(key2);
    });

    it('deve gerar chaves diferentes para URLs diferentes', () => {
      const key1 = idempotencyService.generateKey('POST', '/api/messages', { content: 'test' });
      const key2 = idempotencyService.generateKey('POST', '/api/users', { content: 'test' });
      
      expect(key1).not.toBe(key2);
    });
  });

  describe('checkDuplicate', () => {
    it('deve retornar null se chave não existe', async () => {
      mockRedis.get.mockResolvedValue(null);
      
      const result = await idempotencyService.checkDuplicate('test-key');
      
      expect(result).toBeNull();
      expect(mockRedis.get).toHaveBeenCalledWith('test-key');
    });

    it('deve retornar dados se chave existe', async () => {
      const cachedData = { id: '123', status: 'processed' };
      mockRedis.get.mockResolvedValue(JSON.stringify(cachedData));
      
      const result = await idempotencyService.checkDuplicate('test-key');
      
      expect(result).toEqual(cachedData);
      expect(mockRedis.get).toHaveBeenCalledWith('test-key');
    });

    it('deve tratar erro de JSON inválido', async () => {
      mockRedis.get.mockResolvedValue('invalid-json');
      
      const result = await idempotencyService.checkDuplicate('test-key');
      
      expect(result).toBeNull();
      expect(mockLogger.warn).toHaveBeenCalled();
    });
  });

  describe('storeResult', () => {
    it('deve armazenar resultado com TTL', async () => {
      const data = { id: '123', status: 'processed' };
      mockRedis.set.mockResolvedValue('OK');
      mockRedis.expire.mockResolvedValue(1);
      
      await idempotencyService.storeResult('test-key', data, 3600);
      
      expect(mockRedis.set).toHaveBeenCalledWith('test-key', JSON.stringify(data));
      expect(mockRedis.expire).toHaveBeenCalledWith('test-key', 3600);
    });

    it('deve usar TTL padrão se não especificado', async () => {
      const data = { id: '123', status: 'processed' };
      mockRedis.set.mockResolvedValue('OK');
      mockRedis.expire.mockResolvedValue(1);
      
      await idempotencyService.storeResult('test-key', data);
      
      expect(mockRedis.expire).toHaveBeenCalledWith('test-key', 3600);
    });
  });

  describe('processRequest', () => {
    it('deve processar requisição nova', async () => {
      const key = 'test-key';
      const processor = vi.fn().mockResolvedValue({ id: '123', status: 'processed' });
      
      mockRedis.get.mockResolvedValue(null);
      mockRedis.set.mockResolvedValue('OK');
      mockRedis.expire.mockResolvedValue(1);
      
      const result = await idempotencyService.processRequest(key, processor);
      
      expect(processor).toHaveBeenCalled();
      expect(result).toEqual({ id: '123', status: 'processed' });
      expect(mockRedis.set).toHaveBeenCalled();
    });

    it('deve retornar resultado em cache se já processado', async () => {
      const key = 'test-key';
      const cachedData = { id: '123', status: 'processed' };
      const processor = vi.fn();
      
      mockRedis.get.mockResolvedValue(JSON.stringify(cachedData));
      
      const result = await idempotencyService.processRequest(key, processor);
      
      expect(processor).not.toHaveBeenCalled();
      expect(result).toEqual(cachedData);
    });

    it('deve tratar erro no processamento', async () => {
      const key = 'test-key';
      const processor = vi.fn().mockRejectedValue(new Error('Processing failed'));
      
      mockRedis.get.mockResolvedValue(null);
      
      await expect(idempotencyService.processRequest(key, processor)).rejects.toThrow('Processing failed');
      expect(processor).toHaveBeenCalled();
    });
  });

  describe('cleanup', () => {
    it('deve remover chave do cache', async () => {
      mockRedis.del.mockResolvedValue(1);
      
      await idempotencyService.cleanup('test-key');
      
      expect(mockRedis.del).toHaveBeenCalledWith('test-key');
    });

    it('deve tratar erro na remoção', async () => {
      mockRedis.del.mockRejectedValue(new Error('Redis error'));
      
      await expect(idempotencyService.cleanup('test-key')).rejects.toThrow('Redis error');
    });
  });
});

