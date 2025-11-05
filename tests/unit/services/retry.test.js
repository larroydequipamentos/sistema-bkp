/**
 * Testes unitários para o serviço de retry
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  isTransient, 
  isFatalError, 
  isSessionClosedError, 
  isTimeoutError,
  is429,
  backoffMs, 
  sleep 
} from '../../../services/retry';

describe('Retry Service', () => {
  describe('isTransient', () => {
    it('deve identificar erros transitórios corretamente', () => {
      const transientErrors = [
        new Error('ECONNRESET'),
        new Error('ETIMEDOUT'),
        new Error('ENOTFOUND'),
        new Error('ECONNREFUSED'),
        new Error('Network error'),
        new Error('Timeout'),
        new Error('Rate limit exceeded')
      ];

      transientErrors.forEach(error => {
        expect(isTransient(error)).toBe(true);
      });
    });

    it('não deve identificar erros fatais como transitórios', () => {
      const fatalErrors = [
        new Error('Invalid credentials'),
        new Error('Permission denied'),
        new Error('Not found'),
        new Error('Validation error')
      ];

      fatalErrors.forEach(error => {
        expect(isTransient(error)).toBe(false);
      });
    });
  });

  describe('isFatalError', () => {
    it('deve identificar erros fatais corretamente', () => {
      const fatalErrors = [
        new Error('Invalid credentials'),
        new Error('Permission denied'),
        new Error('Not found'),
        new Error('Validation error'),
        new Error('Unauthorized'),
        new Error('Forbidden')
      ];

      fatalErrors.forEach(error => {
        expect(isFatalError(error)).toBe(true);
      });
    });

    it('não deve identificar erros transitórios como fatais', () => {
      const transientErrors = [
        new Error('ECONNRESET'),
        new Error('ETIMEDOUT'),
        new Error('Network error')
      ];

      transientErrors.forEach(error => {
        expect(isFatalError(error)).toBe(false);
      });
    });
  });

  describe('isSessionClosedError', () => {
    it('deve identificar erros de sessão fechada', () => {
      const sessionErrors = [
        new Error('Session closed'),
        new Error('Target closed'),
        new Error('Protocol error'),
        new Error('Connection closed'),
        new Error('WebSocket closed')
      ];

      sessionErrors.forEach(error => {
        expect(isSessionClosedError(error)).toBe(true);
      });
    });

    it('não deve identificar outros erros como sessão fechada', () => {
      const otherErrors = [
        new Error('Invalid credentials'),
        new Error('Network error'),
        new Error('Timeout')
      ];

      otherErrors.forEach(error => {
        expect(isSessionClosedError(error)).toBe(false);
      });
    });
  });

  describe('isTimeoutError', () => {
    it('deve identificar erros de timeout', () => {
      const timeoutErrors = [
        new Error('Timeout'),
        new Error('ETIMEDOUT'),
        new Error('Request timeout'),
        new Error('Operation timeout')
      ];

      timeoutErrors.forEach(error => {
        expect(isTimeoutError(error)).toBe(true);
      });
    });
  });

  describe('is429', () => {
    it('deve identificar erros 429 (Too Many Requests)', () => {
      const rateLimitErrors = [
        new Error('429 Too Many Requests'),
        new Error('Rate limit exceeded'),
        new Error('Too many requests'),
        new Error('HTTP 429')
      ];

      rateLimitErrors.forEach(error => {
        expect(is429(error)).toBe(true);
      });
    });
  });

  describe('backoffMs', () => {
    it('deve calcular backoff exponencial corretamente', () => {
      expect(backoffMs(0)).toBe(1000); // 1s
      expect(backoffMs(1)).toBe(2000); // 2s
      expect(backoffMs(2)).toBe(4000); // 4s
      expect(backoffMs(3)).toBe(8000); // 8s
      expect(backoffMs(4)).toBe(16000); // 16s
    });

    it('deve ter limite máximo de 30 segundos', () => {
      expect(backoffMs(10)).toBe(30000); // 30s max
      expect(backoffMs(20)).toBe(30000); // 30s max
    });
  });

  describe('sleep', () => {
    it('deve aguardar o tempo especificado', async () => {
      const start = Date.now();
      await sleep(100);
      const end = Date.now();
      
      expect(end - start).toBeGreaterThanOrEqual(90); // Tolerância de 10ms
      expect(end - start).toBeLessThan(200);
    });

    it('deve aguardar 0ms se não especificado', async () => {
      const start = Date.now();
      await sleep(0);
      const end = Date.now();
      
      expect(end - start).toBeLessThan(50);
    });
  });
});

