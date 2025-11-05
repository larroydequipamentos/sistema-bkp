/**
 * Script de backup PostgreSQL
 * @fileoverview Backup automatizado do banco PostgreSQL usando pg_dump
 */

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
// const logger = require('../utils/logger');
const logger = console;

class PostgreSQLBackup {
  constructor() {
    this.backupDir = process.env.BACKUP_DIR || './backups/postgres';
    this.retentionDays = parseInt(process.env.POSTGRES_BACKUP_RETENTION_DAYS) || 30;
    this.compression = process.env.POSTGRES_BACKUP_COMPRESSION !== 'false';
    this.format = process.env.POSTGRES_BACKUP_FORMAT || 'custom'; // custom, plain, tar, directory
    
    // Configurações do PostgreSQL
    this.host = process.env.POSTGRES_HOST || 'localhost';
    this.port = process.env.POSTGRES_PORT || '5432';
    this.database = process.env.POSTGRES_DB || 'wa_multiuser';
    this.username = process.env.POSTGRES_USER || 'postgres';
    this.password = process.env.POSTGRES_PASSWORD || 'postgres';
    
    // Criar diretório de backup se não existir
    this.ensureBackupDirectory();
  }

  /**
   * Garantir que o diretório de backup existe
   */
  ensureBackupDirectory() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
      logger.info(`Diretório de backup criado: ${this.backupDir}`);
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
   * @param {string} type - Tipo do backup (full, schema, data)
   * @returns {string} Nome do arquivo
   */
  generateBackupFilename(type = 'full') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const extension = this.compression ? 'gz' : 'sql';
    const format = this.format === 'custom' ? 'backup' : 'sql';
    
    return `postgres_${type}_${timestamp}.${format}${this.compression ? '.gz' : ''}`;
  }

  /**
   * Construir comando pg_dump
   * @param {string} type - Tipo do backup
   * @param {string} outputFile - Arquivo de saída
   * @returns {string} Comando pg_dump
   */
  buildPgDumpCommand(type, outputFile) {
    let command = `pg_dump`;
    
    // Configurações de conexão
    command += ` --host=${this.host}`;
    command += ` --port=${this.port}`;
    command += ` --username=${this.username}`;
    command += ` --dbname=${this.database}`;
    
    // Configurações do backup
    command += ` --format=${this.format}`;
    command += ` --verbose`;
    command += ` --no-password`; // Usar variável de ambiente PGPASSWORD
    
    // Opções específicas por tipo
    switch (type) {
      case 'schema':
        command += ` --schema-only`;
        command += ` --no-owner`;
        command += ` --no-privileges`;
        break;
      case 'data':
        command += ` --data-only`;
        command += ` --no-owner`;
        command += ` --no-privileges`;
        break;
      case 'full':
      default:
        command += ` --clean`;
        command += ` --create`;
        command += ` --if-exists`;
        break;
    }
    
    // Excluir tabelas temporárias e de sistema
    command += ` --exclude-table=spatial_ref_sys`;
    command += ` --exclude-table-data=spatial_ref_sys`;
    
    // Saída
    command += ` --file="${outputFile}"`;
    
    return command;
  }

  /**
   * Executar backup completo
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupFull() {
    const filename = this.generateBackupFilename('full');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup completo do PostgreSQL: ${filename}`);
    
    try {
      const command = this.buildPgDumpCommand('full', outputFile);
      const env = { ...process.env, PGPASSWORD: this.password };
      
      const startTime = Date.now();
      await this.execCommand(command, { env });
      const duration = Date.now() - startTime;
      
      // Verificar se o arquivo foi criado
      if (!fs.existsSync(outputFile)) {
        throw new Error('Arquivo de backup não foi criado');
      }
      
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup completo concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'full',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup completo: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'full',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Executar backup apenas do schema
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupSchema() {
    const filename = this.generateBackupFilename('schema');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup do schema PostgreSQL: ${filename}`);
    
    try {
      const command = this.buildPgDumpCommand('schema', outputFile);
      const env = { ...process.env, PGPASSWORD: this.password };
      
      const startTime = Date.now();
      await this.execCommand(command, { env });
      const duration = Date.now() - startTime;
      
      if (!fs.existsSync(outputFile)) {
        throw new Error('Arquivo de backup do schema não foi criado');
      }
      
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup do schema concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'schema',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup do schema: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'schema',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Executar backup apenas dos dados
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupData() {
    const filename = this.generateBackupFilename('data');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup dos dados PostgreSQL: ${filename}`);
    
    try {
      const command = this.buildPgDumpCommand('data', outputFile);
      const env = { ...process.env, PGPASSWORD: this.password };
      
      const startTime = Date.now();
      await this.execCommand(command, { env });
      const duration = Date.now() - startTime;
      
      if (!fs.existsSync(outputFile)) {
        throw new Error('Arquivo de backup dos dados não foi criado');
      }
      
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup dos dados concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'data',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup dos dados: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'data',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Limpar backups antigos
   * @returns {Promise<Object>} Resultado da limpeza
   */
  async cleanupOldBackups() {
    logger.info(`Limpando backups PostgreSQL com mais de ${this.retentionDays} dias`);
    
    try {
      const files = fs.readdirSync(this.backupDir);
      const now = Date.now();
      const cutoffTime = now - (this.retentionDays * 24 * 60 * 60 * 1000);
      
      let deletedCount = 0;
      let deletedSize = 0;
      
      for (const file of files) {
        if (file.startsWith('postgres_')) {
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
        if (file.startsWith('postgres_')) {
          const filePath = path.join(this.backupDir, file);
          const stats = fs.statSync(filePath);
          
          // Extrair informações do nome do arquivo
          const match = file.match(/postgres_(.+?)_(.+?)\.(.+)/);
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
      // Verificar se é um arquivo válido do pg_dump
      const stats = fs.statSync(filePath);
      
      if (stats.size === 0) {
        return {
          success: false,
          error: 'Arquivo de backup está vazio'
        };
      }
      
      // Verificar se contém dados válidos do PostgreSQL
      const buffer = Buffer.alloc(Math.min(1024, stats.size));
      const fd = fs.openSync(filePath, 'r');
      fs.readSync(fd, buffer, 0, buffer.length, 0);
      fs.closeSync(fd);
      
      const content = buffer.toString('utf8', 0, buffer.length);
      
      let isValid = false;
      if (filename.endsWith('.backup') || filename.endsWith('.backup.gz')) {
        // Formato custom
        isValid = content.includes('PostgreSQL') || content.includes('pg_dump');
      } else {
        // Formato SQL
        isValid = content.includes('PostgreSQL database dump') || 
                 content.includes('-- PostgreSQL database dump');
      }
      
      return {
        success: isValid,
        filename,
        size: stats.size,
        sizeMB: parseFloat((stats.size / (1024 * 1024)).toFixed(2)),
        valid: isValid,
        error: isValid ? null : 'Arquivo não parece ser um backup válido do PostgreSQL'
      };
      
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Executar backup completo com limpeza
   * @returns {Promise<Object>} Resultado completo
   */
  async runFullBackup() {
    logger.info('Iniciando processo completo de backup PostgreSQL');
    
    const results = {
      timestamp: new Date().toISOString(),
      backup: null,
      cleanup: null,
      summary: {
        success: false,
        totalSize: 0,
        duration: 0
      }
    };
    
    const startTime = Date.now();
    
    try {
      // Executar backup completo
      results.backup = await this.backupFull();
      
      if (results.backup.success) {
        // Limpar backups antigos
        results.cleanup = await this.cleanupOldBackups();
        
        results.summary.success = true;
        results.summary.totalSize = results.backup.size;
        
        logger.info('Processo completo de backup PostgreSQL concluído com sucesso');
      } else {
        logger.error('Backup PostgreSQL falhou');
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
  const backup = new PostgreSQLBackup();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/backup-postgres.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --full      Backup completo (padrão)');
        console.log('  --schema    Backup apenas do schema');
        console.log('  --data      Backup apenas dos dados');
        console.log('  --cleanup   Limpar backups antigos');
        console.log('  --list      Listar backups disponíveis');
        console.log('  --verify    Verificar integridade dos backups');
        console.log('  --help      Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--list')) {
        const backups = backup.listBackups();
        console.log('Backups PostgreSQL disponíveis:');
        console.table(backups);
        return;
      }
      
      if (args.includes('--verify')) {
        const backups = backup.listBackups();
        console.log('Verificando integridade dos backups...');
        
        for (const backupFile of backups.slice(0, 5)) { // Verificar apenas os 5 mais recentes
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
      
      if (args.includes('--schema')) {
        const result = await backup.backupSchema();
        console.log('Backup do schema:', result);
        return;
      }
      
      if (args.includes('--data')) {
        const result = await backup.backupData();
        console.log('Backup dos dados:', result);
        return;
      }
      
      // Backup completo (padrão)
      const result = await backup.runFullBackup();
      console.log('Resultado do backup:', JSON.stringify(result, null, 2));
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = PostgreSQLBackup;
