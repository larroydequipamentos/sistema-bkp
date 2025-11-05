/**
 * Rotas de Backup e Restore
 * @fileoverview Endpoints para gerenciar backups e restore
 */

const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const BackupScheduler = require('../services/backupScheduler');
const PostgreSQLBackup = require('../scripts/backup-postgres');
const RedisBackup = require('../scripts/backup-redis');
const MinIOBackup = require('../scripts/backup-minio');
const logger = require('../utils/logger');

// Instanciar serviços
const backupScheduler = new BackupScheduler();
const postgresBackup = new PostgreSQLBackup();
const redisBackup = new RedisBackup();
const minioBackup = new MinIOBackup();

/**
 * GET /api/backups/status
 * Status dos backups e agendador
 */
router.get('/status', authenticateToken, requireAdmin, (req, res) => {
  try {
    const status = backupScheduler.getStatus();
    
    res.json({
      success: true,
      data: status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao obter status dos backups:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/health
 * Health check dos backups
 */
router.get('/health', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const health = await backupScheduler.checkBackupHealth();
    
    res.json({
      success: true,
      data: health,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao verificar saúde dos backups:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/logs
 * Logs dos backups
 */
router.get('/logs', authenticateToken, requireAdmin, (req, res) => {
  try {
    const lines = parseInt(req.query.lines) || 100;
    const logs = backupScheduler.getLogs(lines);
    
    res.json({
      success: true,
      data: {
        logs,
        totalLines: logs.length,
        requestedLines: lines
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao obter logs dos backups:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * POST /api/backups/run
 * Executar backup manual
 */
router.post('/run', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { service = 'all' } = req.body;
    
    logger.info(`Backup manual solicitado: ${service}`, { user: req.user.username });
    
    const result = await backupScheduler.runManualBackup(service);
    
    res.json({
      success: true,
      message: `Backup ${service} executado`,
      data: result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao executar backup manual:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao executar backup',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/postgres
 * Listar backups PostgreSQL
 */
router.get('/postgres', authenticateToken, requireAdmin, (req, res) => {
  try {
    const backups = postgresBackup.listBackups();
    
    res.json({
      success: true,
      data: {
        backups,
        count: backups.length,
        totalSize: backups.reduce((sum, backup) => sum + backup.size, 0)
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao listar backups PostgreSQL:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/redis
 * Listar backups Redis
 */
router.get('/redis', authenticateToken, requireAdmin, (req, res) => {
  try {
    const backups = redisBackup.listBackups();
    
    res.json({
      success: true,
      data: {
        backups,
        count: backups.length,
        totalSize: backups.reduce((sum, backup) => sum + backup.size, 0)
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao listar backups Redis:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/minio
 * Listar backups MinIO
 */
router.get('/minio', authenticateToken, requireAdmin, (req, res) => {
  try {
    const backups = minioBackup.listBackups();
    
    res.json({
      success: true,
      data: {
        backups,
        count: backups.length,
        totalSize: backups.reduce((sum, backup) => sum + backup.size, 0)
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao listar backups MinIO:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * POST /api/backups/verify
 * Verificar integridade dos backups
 */
router.post('/verify', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { service, filename } = req.body;
    
    let result;
    
    switch (service) {
      case 'postgres':
        result = await postgresBackup.verifyBackup(filename);
        break;
      case 'redis':
        result = await redisBackup.verifyBackup(filename);
        break;
      case 'minio':
        result = { success: false, message: 'Verificação de MinIO não implementada' };
        break;
      default:
        return res.status(400).json({
          success: false,
          message: 'Serviço inválido. Use: postgres, redis, minio'
        });
    }
    
    res.json({
      success: true,
      data: result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao verificar backup:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * POST /api/backups/cleanup
 * Executar limpeza de backups antigos
 */
router.post('/cleanup', authenticateToken, requireAdmin, async (req, res) => {
  try {
    logger.info('Limpeza de backups solicitada', { user: req.user.username });
    
    const result = await backupScheduler.executeCleanup();
    
    res.json({
      success: true,
      message: 'Limpeza de backups executada',
      data: result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro na limpeza de backups:', error);
    res.status(500).json({
      success: false,
      message: 'Erro na limpeza de backups',
      error: error.message
    });
  }
});

/**
 * POST /api/backups/scheduler/start
 * Iniciar agendador de backups
 */
router.post('/scheduler/start', authenticateToken, requireAdmin, (req, res) => {
  try {
    backupScheduler.start();
    
    logger.info('Agendador de backups iniciado', { user: req.user.username });
    
    res.json({
      success: true,
      message: 'Agendador de backups iniciado',
      data: backupScheduler.getStatus(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao iniciar agendador:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao iniciar agendador',
      error: error.message
    });
  }
});

/**
 * POST /api/backups/scheduler/stop
 * Parar agendador de backups
 */
router.post('/scheduler/stop', authenticateToken, requireAdmin, (req, res) => {
  try {
    backupScheduler.stop();
    
    logger.info('Agendador de backups parado', { user: req.user.username });
    
    res.json({
      success: true,
      message: 'Agendador de backups parado',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao parar agendador:', error);
    res.status(500).json({
      success: false,
      message: 'Erro ao parar agendador',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/scheduler/status
 * Status do agendador de backups
 */
router.get('/scheduler/status', authenticateToken, requireAdmin, (req, res) => {
  try {
    const status = backupScheduler.getStatus();
    
    res.json({
      success: true,
      data: status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao obter status do agendador:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

/**
 * GET /api/backups/stats
 * Estatísticas dos backups
 */
router.get('/stats', authenticateToken, requireAdmin, (req, res) => {
  try {
    const postgresBackups = postgresBackup.listBackups();
    const redisBackups = redisBackup.listBackups();
    const minioBackups = minioBackup.listBackups();
    
    const stats = {
      postgres: {
        count: postgresBackups.length,
        totalSize: postgresBackups.reduce((sum, backup) => sum + backup.size, 0),
        latestBackup: postgresBackups[0]?.modified || null
      },
      redis: {
        count: redisBackups.length,
        totalSize: redisBackups.reduce((sum, backup) => sum + backup.size, 0),
        latestBackup: redisBackups[0]?.modified || null
      },
      minio: {
        count: minioBackups.length,
        totalSize: minioBackups.reduce((sum, backup) => sum + backup.size, 0),
        latestBackup: minioBackups[0]?.modified || null
      },
      total: {
        count: postgresBackups.length + redisBackups.length + minioBackups.length,
        totalSize: postgresBackups.reduce((sum, backup) => sum + backup.size, 0) +
                  redisBackups.reduce((sum, backup) => sum + backup.size, 0) +
                  minioBackups.reduce((sum, backup) => sum + backup.size, 0)
      }
    };
    
    // Converter bytes para MB
    Object.keys(stats).forEach(service => {
      if (stats[service].totalSize) {
        stats[service].totalSizeMB = parseFloat((stats[service].totalSize / (1024 * 1024)).toFixed(2));
      }
    });
    
    res.json({
      success: true,
      data: stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Erro ao obter estatísticas dos backups:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

module.exports = router;

