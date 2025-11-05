/**
 * Testes de integração para endpoints de health check
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../../server';

describe('Health Check Endpoints', () => {
  beforeAll(async () => {
    // Setup global para testes de integração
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
      ]
    };
  });

  afterAll(async () => {
    // Cleanup
    global.waProcessManager = null;
  });

  describe('GET /api/status/readyz', () => {
    it('deve retornar status 200 quando sistema está saudável', async () => {
      const response = await request(app)
        .get('/api/status/readyz')
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          database: true,
          redis: true,
          whatsapp: {
            instances: expect.any(Array),
            totalInstances: expect.any(Number),
            readyInstances: expect.any(Number),
            connectedInstances: expect.any(Number),
            qrPendingInstances: expect.any(Number),
            errorInstances: expect.any(Number)
          },
          healthy: true,
          uptime: expect.any(String)
        }
      });
    });

    it('deve incluir informações das instâncias WhatsApp', async () => {
      const response = await request(app)
        .get('/api/status/readyz')
        .expect(200);

      expect(response.body.data.whatsapp.instances).toHaveLength(1);
      expect(response.body.data.whatsapp.instances[0]).toMatchObject({
        id: 'main',
        status: 'ready',
        connected: true,
        qrPending: false,
        errors: 0,
        messageCount: 10
      });
    });

    it('deve retornar status 503 quando instâncias não estão prontas', async () => {
      // Mock de instâncias não prontas
      global.waProcessManager.getInstancesStatus = () => [
        {
          id: 'main',
          status: 'connecting',
          connected: false,
          qrPending: true,
          errors: 0,
          messageCount: 0,
          uptime: 1000,
          lastHealthCheck: new Date(),
          pid: 12345,
          restartCount: 0
        }
      ];

      const response = await request(app)
        .get('/api/status/readyz')
        .expect(503);

      expect(response.body.success).toBe(false);
      expect(response.body.data.healthy).toBe(false);
    });
  });

  describe('GET /api/status/database', () => {
    it('deve retornar status do banco de dados', async () => {
      const response = await request(app)
        .get('/api/status/database')
        .set('Authorization', 'Bearer test-token')
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          connected: true,
          filename: expect.any(String),
          size: expect.any(String),
          tables: expect.any(Number),
          lastCheck: expect.any(String)
        }
      });
    });
  });

  describe('GET /api/status/system', () => {
    it('deve retornar estatísticas do sistema', async () => {
      const response = await request(app)
        .get('/api/status/system')
        .set('Authorization', 'Bearer test-token')
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          conversations: expect.any(Number),
          messages: expect.any(Number),
          flows: expect.any(Number),
          automation_active: expect.any(Boolean),
          automation_sequences: expect.any(Number),
          server: {
            uptime: expect.any(String),
            nodeVersion: expect.any(String),
            platform: expect.any(String),
            memory: {
              used: expect.any(String),
              total: expect.any(String)
            }
          },
          lastUpdate: expect.any(String)
        }
      });
    });
  });

  describe('GET /api/status/redis', () => {
    it('deve retornar status do Redis', async () => {
      const response = await request(app)
        .get('/api/status/redis')
        .set('Authorization', 'Bearer test-token')
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        data: {
          connected: expect.any(Boolean),
          memory: expect.any(Object),
          keys: expect.any(Number),
          uptime: expect.any(Number)
        }
      });
    });
  });
});

