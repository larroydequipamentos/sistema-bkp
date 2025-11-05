/**
 * Script de Backup Completo
 * @fileoverview Executa backup de todos os serviços (PostgreSQL, Redis, MinIO)
 */

const PostgreSQLBackup = require('./backup-postgres');
const RedisBackup = require('./backup-redis');
const MinIOBackup = require('./backup-minio');
// const logger = require('../utils/logger');
const logger = console;

class CompleteBackup {
  constructor() {
    this.postgresBackup = new PostgreSQLBackup();
    this.redisBackup = new RedisBackup();
    this.minioBackup = new MinIOBackup();
  }

  /**
   * Executar backup completo de todos os serviços
   * @returns {Promise<Object>} Resultado do backup completo
   */
  async runCompleteBackup() {
    logger.info('🔄 Iniciando backup completo de todos os serviços');
    
    const results = {
      timestamp: new Date().toISOString(),
      services: {
        postgres: null,
        redis: null,
        minio: null
      },
      summary: {
        success: false,
        totalDuration: 0,
        totalSize: 0,
        successCount: 0,
        errorCount: 0
      }
    };
    
    const startTime = Date.now();
    
    try {
      // Executar backups em paralelo
      const [postgresResult, redisResult, minioResult] = await Promise.allSettled([
        this.postgresBackup.runFullBackup(),
        this.redisBackup.runFullBackup(),
        this.minioBackup.runFullBackup()
      ]);
      
      // Processar resultados
      results.services.postgres = postgresResult.status === 'fulfilled' ? postgresResult.value : { error: postgresResult.reason };
      results.services.redis = redisResult.status === 'fulfilled' ? redisResult.value : { error: redisResult.reason };
      results.services.minio = minioResult.status === 'fulfilled' ? minioResult.value : { error: minioResult.reason };
      
      // Calcular estatísticas
      Object.values(results.services).forEach(service => {
        if (service && service.summary && service.summary.success) {
          results.summary.successCount++;
          results.summary.totalSize += service.summary.totalSize || 0;
        } else {
          results.summary.errorCount++;
        }
      });
      
      results.summary.success = results.summary.errorCount === 0;
      results.summary.totalDuration = Date.now() - startTime;
      
      if (results.summary.success) {
        logger.info('✅ Backup completo concluído com sucesso', {
          duration: results.summary.totalDuration,
          totalSize: results.summary.totalSize
        });
      } else {
        logger.warn('⚠️ Backup completo concluído com erros', {
          duration: results.summary.totalDuration,
          successCount: results.summary.successCount,
          errorCount: results.summary.errorCount
        });
      }
      
    } catch (error) {
      logger.error('❌ Erro no backup completo:', error);
      results.summary.error = error.message;
    }
    
    return results;
  }

  /**
   * Executar limpeza de backups antigos
   * @returns {Promise<Object>} Resultado da limpeza
   */
  async runCleanup() {
    logger.info('🧹 Iniciando limpeza de backups antigos');
    
    const results = {
      timestamp: new Date().toISOString(),
      services: {},
      summary: {
        success: false,
        totalDeleted: 0,
        totalSize: 0
      }
    };
    
    try {
      const [postgresCleanup, redisCleanup, minioCleanup] = await Promise.allSettled([
        this.postgresBackup.cleanupOldBackups(),
        this.redisBackup.cleanupOldBackups(),
        this.minioBackup.cleanupOldBackups()
      ]);
      
      results.services.postgres = postgresCleanup.status === 'fulfilled' ? postgresCleanup.value : { error: postgresCleanup.reason };
      results.services.redis = redisCleanup.status === 'fulfilled' ? redisCleanup.value : { error: redisCleanup.reason };
      results.services.minio = minioCleanup.status === 'fulfilled' ? minioCleanup.value : { error: minioCleanup.reason };
      
      // Calcular totais
      Object.values(results.services).forEach(service => {
        if (service && service.success) {
          results.summary.totalDeleted += service.deletedCount || 0;
          results.summary.totalSize += service.deletedSize || 0;
        }
      });
      
      results.summary.success = true;
      
      logger.info('✅ Limpeza concluída', {
        totalDeleted: results.summary.totalDeleted,
        totalSize: results.summary.totalSize
      });
      
    } catch (error) {
      logger.error('❌ Erro na limpeza:', error);
      results.summary.error = error.message;
    }
    
    return results;
  }

  /**
   * Verificar saúde dos backups
   * @returns {Promise<Object>} Status de saúde
   */
  async checkHealth() {
    logger.info('🔍 Verificando saúde dos backups');
    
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
        status: postgresAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning',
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
        status: redisAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning',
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
        status: minioAge < 24 * 60 * 60 * 1000 ? 'healthy' : 'warning',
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
      
      logger.info(`✅ Verificação de saúde concluída: ${health.overall}`);
      
    } catch (error) {
      logger.error('❌ Erro na verificação de saúde:', error);
      health.overall = 'error';
      health.error = error.message;
    }
    
    return health;
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const args = process.argv.slice(2);
  const backup = new CompleteBackup();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/backup-all.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --backup    Executar backup completo (padrão)');
        console.log('  --cleanup   Executar limpeza de backups antigos');
        console.log('  --health    Verificar saúde dos backups');
        console.log('  --help      Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--cleanup')) {
        const result = await backup.runCleanup();
        console.log('Resultado da limpeza:', JSON.stringify(result, null, 2));
        return;
      }
      
      if (args.includes('--health')) {
        const result = await backup.checkHealth();
        console.log('Status de saúde:', JSON.stringify(result, null, 2));
        return;
      }
      
      // Backup completo (padrão)
      const result = await backup.runCompleteBackup();
      console.log('Resultado do backup completo:', JSON.stringify(result, null, 2));
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = CompleteBackup;
