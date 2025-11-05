/**
 * Testes de integração para rotas de instâncias WhatsApp
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../../server';

describe('WA Instances API', () => {
  let authToken;

  beforeAll(async () => {
    // Mock do gerenciador de processos
    global.waProcessManager = {
      getInstancesStatus: () => [
        {
          id: 'main',
          status: 'ready',
          connected: true,
          qrPending: false,
          errors: 0,
          messageCount: 10,
          uptime: 60000,
          lastHealthCheck: new Date(),
          pid: 12345,
          restartCount: 0
        }
      ],
      getInstanceStatus: (id) => {
        if (id === 'main') {
          return {
            id: 'main',
            status: 'ready',
            connected: true,
            qrPending: false,
            errors: 0,
            messageCount: 10,
            uptime: 60000,
            lastHealthCheck: new Date(),
            pid: 12345,
            restartCount: 0
          };
        }
        return null;
      },
      startInstance: vi.fn().mockResolvedValue({
        id: 'test-instance',
        process: { pid: 12346 },
        status: 'starting',
        startedAt: new Date()
      }),
      stopInstance: vi.fn().mockResolvedValue(),
      sendMessage: vi.fn().mockResolvedValue({
        success: true,
        waMsgId: 'wa-123',
        clientMsgId: 'msg-123'
      })
    };

    // Mock de token de autenticação
    authToken = 'Bearer test-admin-token';
  });

  afterAll(async () => {
    global.waProcessManager = null;
  });

  describe('GET /api/wa-instances', () => {
    it('deve listar todas as instâncias', async () => {
      const response = await request(app)
        .get('/api/wa-instances')
        .set('Authorization', authToken)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          instances: expect.any(Array),
          total: expect.any(Number),
          ready: expect.any(Number),
          errors: expect.any(Number)
        }
      });

      expect(response.body.data.instances).toHaveLength(1);
      expect(response.body.data.instances[0]).toMatchObject({
        id: 'main',
        status: 'ready',
        connected: true,
        qrPending: false,
        errors: 0,
        messageCount: 10
      });
    });

    it('deve retornar 503 se gerenciador não disponível', async () => {
      global.waProcessManager = null;

      const response = await request(app)
        .get('/api/wa-instances')
        .set('Authorization', authToken)
        .expect(503);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('não disponível');

      // Restaurar mock
      global.waProcessManager = {
        getInstancesStatus: () => []
      };
    });
  });

  describe('GET /api/wa-instances/:id', () => {
    it('deve retornar status de instância específica', async () => {
      const response = await request(app)
        .get('/api/wa-instances/main')
        .set('Authorization', authToken)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          id: 'main',
          status: 'ready',
          connected: true,
          qrPending: false,
          errors: 0,
          messageCount: 10
        }
      });
    });

    it('deve retornar 404 se instância não existe', async () => {
      const response = await request(app)
        .get('/api/wa-instances/nonexistent')
        .set('Authorization', authToken)
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('não encontrada');
    });
  });

  describe('POST /api/wa-instances', () => {
    it('deve criar nova instância', async () => {
      const response = await request(app)
        .post('/api/wa-instances')
        .set('Authorization', authToken)
        .send({
          instanceId: 'test-instance',
          config: {}
        })
        .expect(201);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          id: 'test-instance',
          status: 'starting',
          pid: 12346
        },
        message: 'Instância test-instance criada com sucesso'
      });

      expect(global.waProcessManager.startInstance).toHaveBeenCalledWith(
        'test-instance',
        {}
      );
    });

    it('deve retornar 400 se ID não fornecido', async () => {
      const response = await request(app)
        .post('/api/wa-instances')
        .set('Authorization', authToken)
        .send({})
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('obrigatório');
    });
  });

  describe('DELETE /api/wa-instances/:id', () => {
    it('deve parar instância existente', async () => {
      const response = await request(app)
        .delete('/api/wa-instances/main')
        .set('Authorization', authToken)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        message: 'Instância main parada com sucesso'
      });

      expect(global.waProcessManager.stopInstance).toHaveBeenCalledWith('main');
    });

    it('deve retornar 404 se instância não existe', async () => {
      global.waProcessManager.getInstanceStatus = () => null;

      const response = await request(app)
        .delete('/api/wa-instances/nonexistent')
        .set('Authorization', authToken)
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('não encontrada');
    });
  });

  describe('POST /api/wa-instances/:id/send', () => {
    it('deve enviar mensagem via instância', async () => {
      const messageData = {
        jid: '5511999999999@c.us',
        content: 'Test message'
      };

      const response = await request(app)
        .post('/api/wa-instances/main/send')
        .set('Authorization', authToken)
        .send(messageData)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          success: true,
          waMsgId: 'wa-123',
          clientMsgId: 'msg-123'
        },
        message: 'Mensagem enviada com sucesso'
      });

      expect(global.waProcessManager.sendMessage).toHaveBeenCalledWith(
        'main',
        messageData
      );
    });

    it('deve retornar 400 se dados obrigatórios não fornecidos', async () => {
      const response = await request(app)
        .post('/api/wa-instances/main/send')
        .set('Authorization', authToken)
        .send({})
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('obrigatórios');
    });

    it('deve enviar mídia se fornecida', async () => {
      const messageData = {
        jid: '5511999999999@c.us',
        media: '/path/to/file.jpg',
        caption: 'Test image'
      };

      const response = await request(app)
        .post('/api/wa-instances/main/send')
        .set('Authorization', authToken)
        .send(messageData)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(global.waProcessManager.sendMessage).toHaveBeenCalledWith(
        'main',
        messageData
      );
    });
  });

  describe('GET /api/wa-instances/:id/logs', () => {
    it('deve retornar logs da instância', async () => {
      const response = await request(app)
        .get('/api/wa-instances/main/logs')
        .set('Authorization', authToken)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          logs: expect.any(Array),
          total: expect.any(Number),
          hasMore: expect.any(Boolean)
        }
      });

      expect(response.body.data.logs).toHaveLength(2);
      expect(response.body.data.logs[0]).toMatchObject({
        timestamp: expect.any(String),
        level: 'info',
        message: expect.any(String),
        instanceId: 'main'
      });
    });

    it('deve suportar paginação', async () => {
      const response = await request(app)
        .get('/api/wa-instances/main/logs?limit=1&offset=0')
        .set('Authorization', authToken)
        .expect(200);

      expect(response.body.data.logs).toHaveLength(1);
      expect(response.body.data.hasMore).toBe(true);
    });
  });
});

