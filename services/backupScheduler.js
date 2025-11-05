/**
 * Serviço de Agendamento de Backups
 * @fileoverview Sistema de agendamento automatizado de backups usando node-cron
 */

const cron = require('node-cron');
const PostgreSQLBackup = require('../scripts/backup-postgres');
const RedisBackup = require('../scripts/backup-redis');
const MinIOBackup = require('../scripts/backup-minio');
// Usar console.log temporariamente para evitar erro
const logger = console;
const fs = require('fs');
const path = require('path');

class BackupScheduler {
  constructor() {
    this.jobs = new Map();
    this.isEnabled = process.env.ENABLE_BACKUP_SCHEDULER !== 'false';
    this.logFile = process.env.BACKUP_LOG_FILE || './logs/backup.log';
    
    // Configurações de horários
    this.schedules = {
      postgres: process.env.POSTGRES_BACKUP_SCHEDULE || '0 2 * * *', // Diário às 2h
      redis: process.env.REDIS_BACKUP_SCHEDULE || '0 2 * * *', // Diário às 2h
      minio: process.env.MINIO_BACKUP_SCHEDULE || '0 3 * * *', // Diário às 3h
      cleanup: process.env.BACKUP_CLEANUP_SCHEDULE || '0 4 * * 0' // Semanal aos domingos às 4h
    };
    
    // Criar diretório de logs se não existir
    this.ensureLogDirectory();
    
    // Instanciar classes de backup
    this.postgresBackup = new PostgreSQLBackup();
    this.redisBackup = new RedisBackup();
    this.minioBackup = new MinIOBackup();
  }

  /**
   * Garantir que o diretório de logs existe
   */
  ensureLogDirectory() {
    const logDir = path.dirname(this.logFile);
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
      logger.info(`Diretório de logs criado: ${logDir}`);
    }
  }

  /**
   * Log de backup
   * @param {string} level - Nível do log (info, warn, error)
   * @param {string} message - Mensagem do log
   * @param {Object} data - Dados adicionais
   */
  logBackup(level, message, data = {}) {
    const timestamp = new Date().toISOString();
    const logEntry = {
      timestamp,
      level,
      message,
      ...data
    };
    
    // Log no console
    logger[level](message, data);
    
    // Log no arquivo
    try {
      const logLine = JSON.stringify(logEntry) + '\n';
      fs.appendFileSync(this.logFile, logLine);
    } catch (error) {
      logger.error(`Erro ao escrever log de backup: ${error.message}`);
    }
  }

  /**
   * Executar backup PostgreSQL
   */
  async executePostgreSQLBackup() {
    const startTime = Date.now();
    this.logBackup('info', 'Iniciando backup agendado do PostgreSQL');
    
    try {
      const result = await this.postgresBackup.runFullBackup();
      const duration = Date.now() - startTime;
      
      if (result.summary.success) {
        this.logBackup('info', 'Backup PostgreSQL concluído com sucesso', {
          duration,
          size: result.summary.totalSize,
          filename: result.backup?.filename
        });
      } else {
        this.logBackup('error', 'Backup PostgreSQL falhou', {
          duration,
          error: result.summary.error
        });
      }
      
      return result;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logBackup('error', 'Erro no backup PostgreSQL', {
        duration,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Executar backup Redis
   */
  async executeRedisBackup() {
    const startTime = Date.now();
    this.logBackup('info', 'Iniciando backup agendado do Redis');
    
    try {
      const result = await this.redisBackup.runFullBackup();
      const duration = Date.now() - startTime;
      
      if (result.summary.success) {
        this.logBackup('info', 'Backup Redis concluído com sucesso', {
          duration,
          size: result.summary.totalSize,
          filename: result.rdb?.filename
        });
      } else {
        this.logBackup('error', 'Backup Redis falhou', {
          duration,
          error: result.summary.error
        });
      }
      
      return result;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logBackup('error', 'Erro no backup Redis', {
        duration,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Executar backup MinIO
   */
  async executeMinIOBackup() {
    const startTime = Date.now();
    this.logBackup('info', 'Iniciando backup agendado do MinIO');
    
    try {
      const result = await this.minioBackup.runFullBackup();
      const duration = Date.now() - startTime;
      
      if (result.summary.success) {
        this.logBackup('info', 'Backup MinIO concluído com sucesso', {
          duration,
          size: result.summary.totalSize,
          filename: result.metadata?.filename
        });
      } else {
        this.logBackup('error', 'Backup MinIO falhou', {
          duration,
          error: result.summary.error
        });
      }
      
      return result;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logBackup('error', 'Erro no backup MinIO', {
        duration,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Executar limpeza de backups antigos
   */
  async executeCleanup() {
    const startTime = Date.now();
    this.logBackup('info', 'Iniciando limpeza de backups antigos');
    
    try {
      const results = await Promise.allSettled([
        this.postgresBackup.cleanupOldBackups(),
        this.redisBackup.cleanupOldBackups(),
        this.minioBackup.cleanupOldBackups()
      ]);
      
      const duration = Date.now() - startTime;
      let totalDeleted = 0;
      let totalSize = 0;
      
      results.forEach((result, index) => {
        const service = ['PostgreSQL', 'Redis', 'MinIO'][index];
        
        if (result.status === 'fulfilled' && result.value.success) {
          totalDeleted += result.value.deletedCount;
          totalSize += result.value.deletedSize;
          this.logBackup('info', `Limpeza ${service} concluída`, result.value);
        } else {
          const error = result.status === 'rejected' ? result.reason : result.value.error;
          this.logBackup('error', `Erro na limpeza ${service}`, { error });
        }
      });
      
      this.logBackup('info', 'Limpeza de backups concluída', {
        duration,
        totalDeleted,
        totalSizeMB: parseFloat((totalSize / (1024 * 1024)).toFixed(2))
      });
      
      return {
        success: true,
        totalDeleted,
        totalSize,
        duration
      };
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logBackup('error', 'Erro na limpeza de backups', {
        duration,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Executar backup completo de todos os serviços
   */
  async executeFullBackup() {
    const startTime = Date.now();
    this.logBackup('info', 'Iniciando backup completo de todos os serviços');
    
    try {
      const results = await Promise.allSettled([
        this.executePostgreSQLBackup(),
        this.executeRedisBackup(),
        this.executeMinIOBackup()
      ]);
      
      const duration = Date.now() - startTime;
      let successCount = 0;
      let totalSize = 0;
      
      results.forEach((result, index) => {
        const service = ['PostgreSQL', 'Redis', 'MinIO'][index];
        
        if (result.status === 'fulfilled' && result.value.summary?.success) {
          successCount++;
          totalSize += result.value.summary.totalSize || 0;
          this.logBackup('info', `Backup ${service} concluído com sucesso`);
        } else {
          const error = result.status === 'rejected' ? result.reason : result.value.summary?.error;
          this.logBackup('error', `Backup ${service} falhou`, { error });
        }
      });
      
      this.logBackup('info', 'Backup completo finalizado', {
        duration,
        successCount,
        totalServices: results.length,
        totalSizeMB: parseFloat((totalSize / (1024 * 1024)).toFixed(2))
      });
      
      return {
        success: successCount === results.length,
        duration,
        successCount,
        totalServices: results.length,
        totalSize,
        results
      };
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logBackup('error', 'Erro no backup completo', {
        duration,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Iniciar agendador de backups
   */
  start() {
    if (!this.isEnabled) {
      logger.info('Agendador de backups desabilitado');
      return;
    }
    
    logger.info('Iniciando agendador de backups');
    
    // Backup PostgreSQL
    const postgresJob = cron.schedule(this.schedules.postgres, async () => {
      try {
        await this.executePostgreSQLBackup();
      } catch (error) {
        this.logBackup('error', 'Erro no job PostgreSQL', { error: error.message });
      }
    }, {
      scheduled: false,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    });
    
    // Backup Redis
    const redisJob = cron.schedule(this.schedules.redis, async () => {
      try {
        await this.executeRedisBackup();
      } catch (error) {
        this.logBackup('error', 'Erro no job Redis', { error: error.message });
      }
    }, {
      scheduled: false,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    });
    
    // Backup MinIO
    const minioJob = cron.schedule(this.schedules.minio, async () => {
      try {
        await this.executeMinIOBackup();
      } catch (error) {
        this.logBackup('error', 'Erro no job MinIO', { error: error.message });
      }
    }, {
      scheduled: false,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    });
    
    // Limpeza de backups antigos
    const cleanupJob = cron.schedule(this.schedules.cleanup, async () => {
      try {
        await this.executeCleanup();
      } catch (error) {
        this.logBackup('error', 'Erro no job de limpeza', { error: error.message });
      }
    }, {
      scheduled: false,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    });
    
    // Armazenar jobs
    this.jobs.set('postgres', postgresJob);
    this.jobs.set('redis', redisJob);
    this.jobs.set('minio', minioJob);
    this.jobs.set('cleanup', cleanupJob);
    
    // Iniciar todos os jobs
    this.jobs.forEach((job, name) => {
      job.start();
      logger.info(`Job de backup ${name} iniciado - Schedule: ${this.schedules[name]}`);
    });
    
    this.logBackup('info', 'Agendador de backups iniciado', {
      schedules: this.schedules,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    });
  }

  /**
   * Parar agendador de backups
   */
  stop() {
    logger.info('Parando agendador de backups');
    
    this.jobs.forEach((job, name) => {
      job.stop();
      logger.info(`Job de backup ${name} parado`);
    });
    
    this.jobs.clear();
    this.logBackup('info', 'Agendador de backups parado');
  }

  /**
   * Obter status dos jobs
   * @returns {Object} Status dos jobs
   */
  getStatus() {
    const status = {
      enabled: this.isEnabled,
      jobs: {},
      schedules: this.schedules,
      timezone: process.env.BACKUP_TIMEZONE || 'America/Sao_Paulo'
    };
    
    this.jobs.forEach((job, name) => {
      status.jobs[name] = {
        running: job.running,
        nextExecution: job.nextDate()?.toISO() || null
      };
    });
    
    return status;
  }

  /**
   * Executar backup manual
   * @param {string} service - Serviço para backup (postgres, redis, minio, all)
   * @returns {Promise<Object>} Resultado do backup
   */
  async runManualBackup(service = 'all') {
    this.logBackup('info', `Executando backup manual: ${service}`);
    
    switch (service.toLowerCase()) {
      case 'postgres':
        return await this.executePostgreSQLBackup();
      
      case 'redis':
        return await this.executeRedisBackup();
      
      case 'minio':
        return await this.executeMinIOBackup();
      
      case 'cleanup':
        return await this.executeCleanup();
      
      case 'all':
      default:
        return await this.executeFullBackup();
    }
  }

  /**
   * Obter logs de backup
   * @param {number} lines - Número de linhas para retornar
   * @returns {Array} Logs de backup
   */
  getLogs(lines = 100) {
    try {
      if (!fs.existsSync(this.logFile)) {
        return [];
      }
      
      const content = fs.readFileSync(this.logFile, 'utf8');
      const logLines = content.trim().split('\n');
      
      return logLines
        .slice(-lines)
        .map(line => {
          try {
            return JSON.parse(line);
          } catch {
            return { message: line, timestamp: new Date().toISOString() };
          }
        });
      
    } catch (error) {
      logger.error(`Erro ao ler logs de backup: ${error.message}`);
      return [];
    }
  }

  /**
   * Verificar saúde dos backups
   * @returns {Promise<Object>} Status de saúde
   */
  async checkBackupHealth() {
    const health = {
      timestamp: new Date().toISOString(),
      services: {},
      overall: 'healthy'
    };
    
    try {
      // Verificar PostgreSQL
      const postgresBackups = this.postgresBackup.listBackups();
      const lastPostgresBackup = postgresBackups[0];
      const postgresAge = lastPostgresBackup ? 
        Date.now() - new Date(lastPostgresBackup.modified).getTime() : Infinity;
      
      health.services.postgres = {
        status: postgresAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning', // 24h
        lastBackup: lastPostgresBackup?.modified || null,
        backupAge: postgresAge,
        backupCount: postgresBackups.length
      };
      
      // Verificar Redis
      const redisBackups = this.redisBackup.listBackups();
      const lastRedisBackup = redisBackups[0];
      const redisAge = lastRedisBackup ? 
        Date.now() - new Date(lastRedisBackup.modified).getTime() : Infinity;
      
      health.services.redis = {
        status: redisAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning', // 24h
        lastBackup: lastRedisBackup?.modified || null,
        backupAge: redisAge,
        backupCount: redisBackups.length
      };
      
      // Verificar MinIO
      const minioBackups = this.minioBackup.listBackups();
      const lastMinioBackup = minioBackups[0];
      const minioAge = lastMinioBackup ? 
        Date.now() - new Date(lastMinioBackup.modified).getTime() : Infinity;
      
      health.services.minio = {
        status: minioAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning', // 24h
        lastBackup: lastMinioBackup?.modified || null,
        backupAge: minioAge,
        backupCount: minioBackups.length
      };
      
      // Determinar status geral
      const statuses = Object.values(health.services).map(s => s.status);
      if (statuses.includes('unhealthy')) {
        health.overall = 'unhealthy';
      } else if (statuses.includes('warning')) {
        health.overall = 'warning';
      }
      
    } catch (error) {
      health.overall = 'error';
      health.error = error.message;
    }
    
    return health;
  }
}

module.exports = BackupScheduler;

