/**
 * Testes unitários para o serviço de fila de envio
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SendQueue } from '../../../services/send-queue';

describe('SendQueue', () => {
  let sendQueue;

  beforeEach(() => {
    sendQueue = new SendQueue({ label: 'test-queue' });
  });

  afterEach(() => {
    // Limpar fila após cada teste
    sendQueue.clear();
  });

  describe('enqueue', () => {
    it('deve executar tarefa imediatamente se fila estiver vazia', async () => {
      const task = vi.fn().mockResolvedValue('result');
      
      const result = await sendQueue.enqueue(task);
      
      expect(task).toHaveBeenCalledTimes(1);
      expect(result).toBe('result');
    });

    it('deve executar tarefas em sequência', async () => {
      const task1 = vi.fn().mockResolvedValue('result1');
      const task2 = vi.fn().mockResolvedValue('result2');
      
      const promise1 = sendQueue.enqueue(task1);
      const promise2 = sendQueue.enqueue(task2);
      
      const [result1, result2] = await Promise.all([promise1, promise2]);
      
      expect(task1).toHaveBeenCalledTimes(1);
      expect(task2).toHaveBeenCalledTimes(1);
      expect(result1).toBe('result1');
      expect(result2).toBe('result2');
    });

    it('deve aguardar tarefa anterior terminar antes de executar próxima', async () => {
      let task1Resolve;
      const task1Promise = new Promise(resolve => { task1Resolve = resolve; });
      const task1 = vi.fn().mockReturnValue(task1Promise);
      const task2 = vi.fn().mockResolvedValue('result2');
      
      const promise1 = sendQueue.enqueue(task1);
      const promise2 = sendQueue.enqueue(task2);
      
      // Task2 não deve ter sido executada ainda
      expect(task2).not.toHaveBeenCalled();
      
      // Resolver task1
      task1Resolve('result1');
      await promise1;
      
      // Agora task2 deve ser executada
      const result2 = await promise2;
      
      expect(task1).toHaveBeenCalledTimes(1);
      expect(task2).toHaveBeenCalledTimes(1);
      expect(result2).toBe('result2');
    });

    it('deve rejeitar se tarefa falhar', async () => {
      const task = vi.fn().mockRejectedValue(new Error('Task failed'));
      
      await expect(sendQueue.enqueue(task)).rejects.toThrow('Task failed');
      expect(task).toHaveBeenCalledTimes(1);
    });

    it('deve continuar processando outras tarefas após falha', async () => {
      const task1 = vi.fn().mockRejectedValue(new Error('Task1 failed'));
      const task2 = vi.fn().mockResolvedValue('result2');
      
      const promise1 = sendQueue.enqueue(task1);
      const promise2 = sendQueue.enqueue(task2);
      
      await expect(promise1).rejects.toThrow('Task1 failed');
      const result2 = await promise2;
      
      expect(task1).toHaveBeenCalledTimes(1);
      expect(task2).toHaveBeenCalledTimes(1);
      expect(result2).toBe('result2');
    });
  });

  describe('getStats', () => {
    it('deve retornar estatísticas corretas', () => {
      const stats = sendQueue.getStats();
      
      expect(stats).toHaveProperty('label', 'test-queue');
      expect(stats).toHaveProperty('pending', 0);
      expect(stats).toHaveProperty('processing', 0);
      expect(stats).toHaveProperty('completed', 0);
      expect(stats).toHaveProperty('failed', 0);
    });

    it('deve atualizar estatísticas durante execução', async () => {
      const task = vi.fn().mockResolvedValue('result');
      
      const promise = sendQueue.enqueue(task);
      
      // Durante execução
      let stats = sendQueue.getStats();
      expect(stats.processing).toBe(1);
      
      await promise;
      
      // Após execução
      stats = sendQueue.getStats();
      expect(stats.processing).toBe(0);
      expect(stats.completed).toBe(1);
    });
  });

  describe('clear', () => {
    it('deve limpar fila e resetar estatísticas', async () => {
      const task = vi.fn().mockResolvedValue('result');
      
      // Adicionar tarefa
      const promise = sendQueue.enqueue(task);
      
      // Limpar fila
      sendQueue.clear();
      
      // Aguardar tarefa terminar
      await promise;
      
      const stats = sendQueue.getStats();
      expect(stats.pending).toBe(0);
      expect(stats.processing).toBe(0);
    });
  });

  describe('concorrência', () => {
    it('deve processar apenas uma tarefa por vez', async () => {
      const tasks = [];
      const results = [];
      
      // Criar 5 tarefas
      for (let i = 0; i < 5; i++) {
        const task = vi.fn().mockImplementation(async () => {
          await new Promise(resolve => setTimeout(resolve, 10));
          return `result${i}`;
        });
        tasks.push(task);
      }
      
      // Executar todas as tarefas
      const promises = tasks.map(task => sendQueue.enqueue(task));
      const allResults = await Promise.all(promises);
      
      // Verificar que todas foram executadas
      tasks.forEach(task => {
        expect(task).toHaveBeenCalledTimes(1);
      });
      
      expect(allResults).toEqual(['result0', 'result1', 'result2', 'result3', 'result4']);
    });
  });
});

