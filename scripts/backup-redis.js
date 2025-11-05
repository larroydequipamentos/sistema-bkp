/**
 * Script de backup Redis
 * @fileoverview Backup automatizado do Redis usando snapshots RDB e BGSAVE
 */

const Redis = require('ioredis');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
// const logger = require('../utils/logger');
const logger = console;

class RedisBackup {
  constructor() {
    this.backupDir = process.env.REDIS_BACKUP_DIR || './backups/redis';
    this.retentionDays = parseInt(process.env.REDIS_BACKUP_RETENTION_DAYS) || 7;
    this.compression = process.env.REDIS_BACKUP_COMPRESSION !== 'false';
    
    // Configurações do Redis
    this.host = process.env.REDIS_HOST || 'localhost';
    this.port = parseInt(process.env.REDIS_PORT) || 6379;
    this.password = process.env.REDIS_PASSWORD || null;
    this.db = parseInt(process.env.REDIS_DB) || 0;
    
    // Configurações do Redis container (se usando Docker)
    this.containerName = process.env.REDIS_CONTAINER_NAME || 'wa-redis';
    this.useDocker = process.env.REDIS_USE_DOCKER === 'true';
    
    // Criar diretório de backup se não existir
    this.ensureBackupDirectory();
    
    // Conectar ao Redis
    this.redis = new Redis({
      host: this.host,
      port: this.port,
      password: this.password,
      db: this.db,
      retryDelayOnFailover: 100,
      maxRetriesPerRequest: 3,
      lazyConnect: true
    });
  }

  /**
   * Garantir que o diretório de backup existe
   */
  ensureBackupDirectory() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
      logger.info(`Diretório de backup Redis criado: ${this.backupDir}`);
    }
  }

  /**
   * Executar comando com Promise
   * @param {string} command - Comando a ser executado
   * @param {Object} options - Opções do exec
   * @returns {Promise} Resultado do comando
   */
  execCommand(command, options = {}) {
    return new Promise((resolve, reject) => {
      logger.debug(`Executando comando: ${command}`);
      
      exec(command, options, (error, stdout, stderr) => {
        if (error) {
          logger.error(`Erro ao executar comando: ${error.message}`);
          reject(error);
          return;
        }
        
        if (stderr) {
          logger.warn(`Stderr: ${stderr}`);
        }
        
        resolve({ stdout, stderr });
      });
    });
  }

  /**
   * Gerar nome do arquivo de backup
   * @param {string} type - Tipo do backup (rdb, aof, keys)
   * @returns {string} Nome do arquivo
   */
  generateBackupFilename(type = 'rdb') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const extension = type === 'keys' ? 'json' : 'rdb';
    const compression = this.compression && type !== 'keys' ? '.gz' : '';
    
    return `redis_${type}_${timestamp}.${extension}${compression}`;
  }

  /**
   * Conectar ao Redis
   * @returns {Promise<void>}
   */
  async connect() {
    try {
      await this.redis.connect();
      logger.info(`Conectado ao Redis em ${this.host}:${this.port}`);
    } catch (error) {
      logger.error(`Erro ao conectar ao Redis: ${error.message}`);
      throw error;
    }
  }

  /**
   * Desconectar do Redis
   */
  async disconnect() {
    try {
      await this.redis.disconnect();
      logger.info('Desconectado do Redis');
    } catch (error) {
      logger.error(`Erro ao desconectar do Redis: ${error.message}`);
    }
  }

  /**
   * Obter informações do Redis
   * @returns {Promise<Object>} Informações do Redis
   */
  async getRedisInfo() {
    try {
      const info = await this.redis.info();
      const parsed = {};
      
      info.split('\r\n').forEach(line => {
        if (line && !line.startsWith('#')) {
          const [key, value] = line.split(':');
          if (key && value) {
            parsed[key] = value;
          }
        }
      });
      
      return parsed;
    } catch (error) {
      logger.error(`Erro ao obter informações do Redis: ${error.message}`);
      throw error;
    }
  }

  /**
   * Backup RDB usando BGSAVE
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupRDB() {
    const filename = this.generateBackupFilename('rdb');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup RDB do Redis: ${filename}`);
    
    try {
      await this.connect();
      
      // Verificar se o Redis está funcionando
      await this.redis.ping();
      
      // Executar BGSAVE
      logger.info('Executando BGSAVE...');
      const startTime = Date.now();
      
      const result = await this.redis.bgsave();
      logger.info(`BGSAVE iniciado: ${result}`);
      
      // Aguardar o backup ser concluído
      let attempts = 0;
      const maxAttempts = 60; // 5 minutos máximo
      
      while (attempts < maxAttempts) {
        const info = await this.getRedisInfo();
        
        if (info.rdb_bgsave_in_progress === '0') {
          logger.info('BGSAVE concluído');
          break;
        }
        
        if (attempts % 10 === 0) {
          logger.info(`Aguardando BGSAVE... (${attempts}s)`);
        }
        
        await new Promise(resolve => setTimeout(resolve, 1000));
        attempts++;
      }
      
      if (attempts >= maxAttempts) {
        throw new Error('Timeout no BGSAVE');
      }
      
      // Copiar arquivo RDB
      const rdbPath = await this.getRDBPath();
      if (!rdbPath || !fs.existsSync(rdbPath)) {
        throw new Error('Arquivo RDB não encontrado');
      }
      
      // Copiar arquivo
      fs.copyFileSync(rdbPath, outputFile);
      
      // Comprimir se necessário
      if (this.compression) {
        await this.compressFile(outputFile);
      }
      
      const duration = Date.now() - startTime;
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup RDB concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'rdb',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup RDB: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'rdb',
        timestamp: new Date().toISOString()
      };
    } finally {
      await this.disconnect();
    }
  }

  /**
   * Obter caminho do arquivo RDB
   * @returns {Promise<string>} Caminho do arquivo RDB
   */
  async getRDBPath() {
    try {
      if (this.useDocker) {
        // Usar Docker para obter o arquivo RDB
        const command = `docker exec ${this.containerName} redis-cli CONFIG GET dir`;
        const { stdout } = await this.execCommand(command);
        
        const dirMatch = stdout.match(/dir\n(.+)/);
        if (!dirMatch) {
          throw new Error('Não foi possível obter diretório do Redis');
        }
        
        const redisDir = dirMatch[1].trim();
        return `${redisDir}/dump.rdb`;
      } else {
        // Redis local
        const config = await this.redis.config('get', 'dir');
        const redisDir = config[1];
        return `${redisDir}/dump.rdb`;
      }
    } catch (error) {
      logger.error(`Erro ao obter caminho do RDB: ${error.message}`);
      return null;
    }
  }

  /**
   * Backup usando Docker (cópia direta do container)
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupRDBDocker() {
    const filename = this.generateBackupFilename('rdb');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup RDB via Docker: ${filename}`);
    
    try {
      const startTime = Date.now();
      
      // Copiar arquivo RDB do container
      const command = `docker cp ${this.containerName}:/data/dump.rdb "${outputFile}"`;
      await this.execCommand(command);
      
      // Verificar se o arquivo foi copiado
      if (!fs.existsSync(outputFile)) {
        throw new Error('Arquivo RDB não foi copiado do container');
      }
      
      // Comprimir se necessário
      if (this.compression) {
        await this.compressFile(outputFile);
      }
      
      const duration = Date.now() - startTime;
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup RDB via Docker concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'rdb',
        method: 'docker',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup RDB via Docker: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'rdb',
        method: 'docker',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Backup de todas as chaves como JSON
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupKeys() {
    const filename = this.generateBackupFilename('keys');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup de chaves Redis: ${filename}`);
    
    try {
      await this.connect();
      
      const startTime = Date.now();
      
      // Obter todas as chaves
      const keys = await this.redis.keys('*');
      logger.info(`Encontradas ${keys.length} chaves`);
      
      // Obter dados de todas as chaves
      const data = {};
      let processed = 0;
      
      for (const key of keys) {
        try {
          const type = await this.redis.type(key);
          let value;
          
          switch (type) {
            case 'string':
              value = await this.redis.get(key);
              break;
            case 'list':
              value = await this.redis.lrange(key, 0, -1);
              break;
            case 'set':
              value = await this.redis.smembers(key);
              break;
            case 'zset':
              value = await this.redis.zrange(key, 0, -1, 'WITHSCORES');
              break;
            case 'hash':
              value = await this.redis.hgetall(key);
              break;
            default:
              value = `[${type}]`;
          }
          
          data[key] = {
            type,
            value,
            ttl: await this.redis.ttl(key)
          };
          
          processed++;
          
          if (processed % 100 === 0) {
            logger.info(`Processadas ${processed}/${keys.length} chaves`);
          }
          
        } catch (error) {
          logger.warn(`Erro ao processar chave ${key}: ${error.message}`);
          data[key] = { type: 'error', value: error.message };
        }
      }
      
      // Salvar arquivo JSON
      fs.writeFileSync(outputFile, JSON.stringify(data, null, 2));
      
      const duration = Date.now() - startTime;
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup de chaves concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'keys',
        keyCount: keys.length,
        processed,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup de chaves: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'keys',
        timestamp: new Date().toISOString()
      };
    } finally {
      await this.disconnect();
    }
  }

  /**
   * Comprimir arquivo
   * @param {string} filePath - Caminho do arquivo
   */
  async compressFile(filePath) {
    try {
      const command = `gzip "${filePath}"`;
      await this.execCommand(command);
      logger.debug(`Arquivo comprimido: ${filePath}.gz`);
    } catch (error) {
      logger.error(`Erro ao comprimir arquivo: ${error.message}`);
      throw error;
    }
  }

  /**
   * Limpar backups antigos
   * @returns {Promise<Object>} Resultado da limpeza
   */
  async cleanupOldBackups() {
    logger.info(`Limpando backups Redis com mais de ${this.retentionDays} dias`);
    
    try {
      const files = fs.readdirSync(this.backupDir);
      const now = Date.now();
      const cutoffTime = now - (this.retentionDays * 24 * 60 * 60 * 1000);
      
      let deletedCount = 0;
      let deletedSize = 0;
      
      for (const file of files) {
        if (file.startsWith('redis_')) {
          const filePath = path.join(this.backupDir, file);
          const stats = fs.statSync(filePath);
          
          if (stats.mtime.getTime() < cutoffTime) {
            deletedSize += stats.size;
            fs.unlinkSync(filePath);
            deletedCount++;
            logger.debug(`Backup antigo removido: ${file}`);
          }
        }
      }
      
      const deletedSizeMB = (deletedSize / (1024 * 1024)).toFixed(2);
      
      logger.info(`Limpeza concluída: ${deletedCount} arquivos removidos (${deletedSizeMB}MB liberados)`);
      
      return {
        success: true,
        deletedCount,
        deletedSize,
        deletedSizeMB: parseFloat(deletedSizeMB),
        retentionDays: this.retentionDays
      };
      
    } catch (error) {
      logger.error(`Erro na limpeza de backups: ${error.message}`);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Listar backups disponíveis
   * @returns {Array} Lista de backups
   */
  listBackups() {
    try {
      const files = fs.readdirSync(this.backupDir);
      const backups = [];
      
      for (const file of files) {
        if (file.startsWith('redis_')) {
          const filePath = path.join(this.backupDir, file);
          const stats = fs.statSync(filePath);
          
          // Extrair informações do nome do arquivo
          const match = file.match(/redis_(.+?)_(.+?)\.(.+)/);
          if (match) {
            const [, type, timestamp, extension] = match;
            
            backups.push({
              filename: file,
              type,
              timestamp: timestamp.replace(/-/g, ':').replace('T', ' '),
              size: stats.size,
              sizeMB: parseFloat((stats.size / (1024 * 1024)).toFixed(2)),
              created: stats.birthtime,
              modified: stats.mtime
            });
          }
        }
      }
      
      return backups.sort((a, b) => b.modified - a.modified);
      
    } catch (error) {
      logger.error(`Erro ao listar backups: ${error.message}`);
      return [];
    }
  }

  /**
   * Verificar integridade do backup
   * @param {string} filename - Nome do arquivo de backup
   * @returns {Promise<Object>} Resultado da verificação
   */
  async verifyBackup(filename) {
    const filePath = path.join(this.backupDir, filename);
    
    if (!fs.existsSync(filePath)) {
      return {
        success: false,
        error: 'Arquivo de backup não encontrado'
      };
    }
    
    try {
      const stats = fs.statSync(filePath);
      
      if (stats.size === 0) {
        return {
          success: false,
          error: 'Arquivo de backup está vazio'
        };
      }
      
      let isValid = false;
      
      if (filename.endsWith('.rdb') || filename.endsWith('.rdb.gz')) {
        // Verificar arquivo RDB
        const buffer = Buffer.alloc(Math.min(1024, stats.size));
        const fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buffer, 0, buffer.length, 0);
        fs.closeSync(fd);
        
        const content = buffer.toString('hex', 0, Math.min(5, buffer.length));
        isValid = content.startsWith('5245444953'); // "REDIS" em hex
      } else if (filename.endsWith('.json')) {
        // Verificar arquivo JSON
        const content = fs.readFileSync(filePath, 'utf8');
        JSON.parse(content); // Se não der erro, é JSON válido
        isValid = true;
      }
      
      return {
        success: isValid,
        filename,
        size: stats.size,
        sizeMB: parseFloat((stats.size / (1024 * 1024)).toFixed(2)),
        valid: isValid,
        error: isValid ? null : 'Arquivo não parece ser um backup válido do Redis'
      };
      
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Executar backup completo
   * @returns {Promise<Object>} Resultado completo
   */
  async runFullBackup() {
    logger.info('Iniciando processo completo de backup Redis');
    
    const results = {
      timestamp: new Date().toISOString(),
      rdb: null,
      cleanup: null,
      summary: {
        success: false,
        totalSize: 0,
        duration: 0
      }
    };
    
    const startTime = Date.now();
    
    try {
      // Executar backup RDB
      if (this.useDocker) {
        results.rdb = await this.backupRDBDocker();
      } else {
        results.rdb = await this.backupRDB();
      }
      
      if (results.rdb.success) {
        // Limpar backups antigos
        results.cleanup = await this.cleanupOldBackups();
        
        results.summary.success = true;
        results.summary.totalSize = results.rdb.size;
        
        logger.info('Processo completo de backup Redis concluído com sucesso');
      } else {
        logger.error('Backup Redis falhou');
      }
      
    } catch (error) {
      logger.error(`Erro no processo de backup: ${error.message}`);
      results.summary.error = error.message;
    }
    
    results.summary.duration = Date.now() - startTime;
    
    return results;
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const args = process.argv.slice(2);
  const backup = new RedisBackup();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/backup-redis.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --rdb       Backup RDB (padrão)');
        console.log('  --keys      Backup de chaves como JSON');
        console.log('  --docker    Backup via Docker');
        console.log('  --cleanup   Limpar backups antigos');
        console.log('  --list      Listar backups disponíveis');
        console.log('  --verify    Verificar integridade dos backups');
        console.log('  --help      Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--list')) {
        const backups = backup.listBackups();
        console.log('Backups Redis disponíveis:');
        console.table(backups);
        return;
      }
      
      if (args.includes('--verify')) {
        const backups = backup.listBackups();
        console.log('Verificando integridade dos backups...');
        
        for (const backupFile of backups.slice(0, 5)) {
          const result = await backup.verifyBackup(backupFile.filename);
          console.log(`${backupFile.filename}: ${result.success ? '✅ Válido' : '❌ Inválido'}`);
        }
        return;
      }
      
      if (args.includes('--cleanup')) {
        const result = await backup.cleanupOldBackups();
        console.log('Limpeza de backups:', result);
        return;
      }
      
      if (args.includes('--keys')) {
        const result = await backup.backupKeys();
        console.log('Backup de chaves:', result);
        return;
      }
      
      if (args.includes('--docker')) {
        const result = await backup.backupRDBDocker();
        console.log('Backup RDB via Docker:', result);
        return;
      }
      
      // Backup RDB (padrão)
      const result = await backup.runFullBackup();
      console.log('Resultado do backup:', JSON.stringify(result, null, 2));
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = RedisBackup;
