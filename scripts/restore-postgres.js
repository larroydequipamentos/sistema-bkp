/**
 * Script de restore PostgreSQL
 * @fileoverview Restauração automatizada de backups PostgreSQL
 */

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
// const logger = require('../utils/logger');
const logger = console;

class PostgreSQLRestore {
  constructor() {
    this.backupDir = process.env.BACKUP_DIR || './backups/postgres';
    
    // Configurações do PostgreSQL
    this.host = process.env.POSTGRES_HOST || 'localhost';
    this.port = process.env.POSTGRES_PORT || '5432';
    this.database = process.env.POSTGRES_DB || 'wa_multiuser';
    this.username = process.env.POSTGRES_USER || 'postgres';
    this.password = process.env.POSTGRES_PASSWORD || 'postgres';
    
    // Configurações de restore
    this.dropDatabase = process.env.POSTGRES_RESTORE_DROP_DB !== 'false';
    this.createDatabase = process.env.POSTGRES_RESTORE_CREATE_DB !== 'false';
    this.cleanRestore = process.env.POSTGRES_RESTORE_CLEAN !== 'false';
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
              modified: stats.mtime,
              fullPath: filePath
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
   * Verificar se o PostgreSQL está acessível
   * @returns {Promise<boolean>} Se está acessível
   */
  async checkPostgreSQLAccess() {
    try {
      const command = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d postgres -c "SELECT 1;"`;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      await this.execCommand(command, { env });
      logger.info('PostgreSQL está acessível');
      return true;
    } catch (error) {
      logger.error(`PostgreSQL não está acessível: ${error.message}`);
      return false;
    }
  }

  /**
   * Criar banco de dados
   * @returns {Promise<void>}
   */
  async createDatabase() {
    try {
      const command = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d postgres -c "CREATE DATABASE ${this.database};"`;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      await this.execCommand(command, { env });
      logger.info(`Banco de dados ${this.database} criado`);
    } catch (error) {
      if (error.message.includes('already exists')) {
        logger.info(`Banco de dados ${this.database} já existe`);
      } else {
        throw error;
      }
    }
  }

  /**
   * Remover banco de dados
   * @returns {Promise<void>}
   */
  async dropDatabase() {
    try {
      const command = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d postgres -c "DROP DATABASE IF EXISTS ${this.database};"`;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      await this.execCommand(command, { env });
      logger.info(`Banco de dados ${this.database} removido`);
    } catch (error) {
      logger.error(`Erro ao remover banco de dados: ${error.message}`);
      throw error;
    }
  }

  /**
   * Restaurar backup completo
   * @param {string} backupFile - Caminho do arquivo de backup
   * @returns {Promise<Object>} Resultado do restore
   */
  async restoreFull(backupFile) {
    logger.info(`Iniciando restore completo do PostgreSQL: ${backupFile}`);
    
    try {
      const startTime = Date.now();
      
      // Verificar se o arquivo existe
      if (!fs.existsSync(backupFile)) {
        throw new Error(`Arquivo de backup não encontrado: ${backupFile}`);
      }
      
      // Verificar acesso ao PostgreSQL
      if (!(await this.checkPostgreSQLAccess())) {
        throw new Error('PostgreSQL não está acessível');
      }
      
      // Remover banco se necessário
      if (this.dropDatabase) {
        await this.dropDatabase();
      }
      
      // Criar banco se necessário
      if (this.createDatabase) {
        await this.createDatabase();
      }
      
      // Determinar comando de restore
      let command;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      if (backupFile.endsWith('.backup') || backupFile.endsWith('.backup.gz')) {
        // Backup custom
        command = `pg_restore -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --verbose --no-password`;
        
        if (this.cleanRestore) {
          command += ' --clean --if-exists';
        }
        
        command += ` "${backupFile}"`;
      } else {
        // Backup SQL
        command = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password < "${backupFile}"`;
      }
      
      // Executar restore
      logger.info('Executando restore...');
      await this.execCommand(command, { env });
      
      const duration = Date.now() - startTime;
      
      // Verificar restore
      const verifyCommand = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password -c "\\dt"`;
      const verifyResult = await this.execCommand(verifyCommand, { env });
      
      logger.info(`Restore completo concluído em ${duration}ms`);
      
      return {
        success: true,
        backupFile,
        duration,
        verifyOutput: verifyResult.stdout,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no restore completo: ${error.message}`);
      return {
        success: false,
        error: error.message,
        backupFile,
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Restaurar apenas schema
   * @param {string} backupFile - Caminho do arquivo de backup
   * @returns {Promise<Object>} Resultado do restore
   */
  async restoreSchema(backupFile) {
    logger.info(`Iniciando restore do schema PostgreSQL: ${backupFile}`);
    
    try {
      const startTime = Date.now();
      
      if (!fs.existsSync(backupFile)) {
        throw new Error(`Arquivo de backup não encontrado: ${backupFile}`);
      }
      
      if (!(await this.checkPostgreSQLAccess())) {
        throw new Error('PostgreSQL não está acessível');
      }
      
      // Criar banco se necessário
      if (this.createDatabase) {
        await this.createDatabase();
      }
      
      const command = `pg_restore -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --schema-only --verbose --no-password "${backupFile}"`;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      await this.execCommand(command, { env });
      
      const duration = Date.now() - startTime;
      
      logger.info(`Restore do schema concluído em ${duration}ms`);
      
      return {
        success: true,
        backupFile,
        duration,
        type: 'schema',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no restore do schema: ${error.message}`);
      return {
        success: false,
        error: error.message,
        backupFile,
        type: 'schema',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Restaurar apenas dados
   * @param {string} backupFile - Caminho do arquivo de backup
   * @returns {Promise<Object>} Resultado do restore
   */
  async restoreData(backupFile) {
    logger.info(`Iniciando restore dos dados PostgreSQL: ${backupFile}`);
    
    try {
      const startTime = Date.now();
      
      if (!fs.existsSync(backupFile)) {
        throw new Error(`Arquivo de backup não encontrado: ${backupFile}`);
      }
      
      if (!(await this.checkPostgreSQLAccess())) {
        throw new Error('PostgreSQL não está acessível');
      }
      
      const command = `pg_restore -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --data-only --verbose --no-password "${backupFile}"`;
      const env = { ...process.env, PGPASSWORD: this.password };
      
      await this.execCommand(command, { env });
      
      const duration = Date.now() - startTime;
      
      logger.info(`Restore dos dados concluído em ${duration}ms`);
      
      return {
        success: true,
        backupFile,
        duration,
        type: 'data',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no restore dos dados: ${error.message}`);
      return {
        success: false,
        error: error.message,
        backupFile,
        type: 'data',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Restaurar backup mais recente
   * @param {string} type - Tipo do backup (full, schema, data)
   * @returns {Promise<Object>} Resultado do restore
   */
  async restoreLatest(type = 'full') {
    const backups = this.listBackups();
    const latestBackup = backups.find(backup => backup.type === type);
    
    if (!latestBackup) {
      throw new Error(`Nenhum backup ${type} encontrado`);
    }
    
    logger.info(`Restaurando backup mais recente: ${latestBackup.filename}`);
    
    switch (type) {
      case 'schema':
        return await this.restoreSchema(latestBackup.fullPath);
      case 'data':
        return await this.restoreData(latestBackup.fullPath);
      case 'full':
      default:
        return await this.restoreFull(latestBackup.fullPath);
    }
  }

  /**
   * Verificar integridade do banco após restore
   * @returns {Promise<Object>} Resultado da verificação
   */
  async verifyRestore() {
    try {
      const env = { ...process.env, PGPASSWORD: this.password };
      
      // Verificar tabelas
      const tablesCommand = `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password -c "SELECT tablename FROM pg_tables WHERE schemaname = 'public';"`;
      const tablesResult = await this.execCommand(tablesCommand, { env });
      
      // Contar registros em tabelas principais
      const countCommands = [
        `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password -c "SELECT COUNT(*) as users FROM users;"`,
        `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password -c "SELECT COUNT(*) as conversations FROM conversations;"`,
        `psql -h ${this.host} -p ${this.port} -U ${this.username} -d ${this.database} --no-password -c "SELECT COUNT(*) as messages FROM messages;"`
      ];
      
      const counts = {};
      for (const cmd of countCommands) {
        try {
          const result = await this.execCommand(cmd, { env });
          const match = result.stdout.match(/\s+(\d+)\s*/);
          if (match) {
            const tableName = cmd.match(/FROM (\w+);/)[1];
            counts[tableName] = parseInt(match[1]);
          }
        } catch (error) {
          logger.warn(`Erro ao contar registros: ${error.message}`);
        }
      }
      
      return {
        success: true,
        tables: tablesResult.stdout,
        counts,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      return {
        success: false,
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const args = process.argv.slice(2);
  const restore = new PostgreSQLRestore();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/restore-postgres.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --list              Listar backups disponíveis');
        console.log('  --latest [type]     Restaurar backup mais recente (full, schema, data)');
        console.log('  --file <path>       Restaurar arquivo específico');
        console.log('  --schema <path>     Restaurar apenas schema');
        console.log('  --data <path>       Restaurar apenas dados');
        console.log('  --verify            Verificar integridade após restore');
        console.log('  --help              Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--list')) {
        const backups = restore.listBackups();
        console.log('Backups PostgreSQL disponíveis:');
        console.table(backups);
        return;
      }
      
      if (args.includes('--verify')) {
        const result = await restore.verifyRestore();
        console.log('Verificação do restore:', result);
        return;
      }
      
      if (args.includes('--latest')) {
        const typeIndex = args.indexOf('--latest');
        const type = args[typeIndex + 1] || 'full';
        const result = await restore.restoreLatest(type);
        console.log('Resultado do restore:', result);
        return;
      }
      
      if (args.includes('--file')) {
        const fileIndex = args.indexOf('--file');
        const file = args[fileIndex + 1];
        if (!file) {
          console.error('Erro: Caminho do arquivo é obrigatório com --file');
          return;
        }
        const result = await restore.restoreFull(file);
        console.log('Resultado do restore:', result);
        return;
      }
      
      if (args.includes('--schema')) {
        const schemaIndex = args.indexOf('--schema');
        const file = args[schemaIndex + 1];
        if (!file) {
          console.error('Erro: Caminho do arquivo é obrigatório com --schema');
          return;
        }
        const result = await restore.restoreSchema(file);
        console.log('Resultado do restore:', result);
        return;
      }
      
      if (args.includes('--data')) {
        const dataIndex = args.indexOf('--data');
        const file = args[dataIndex + 1];
        if (!file) {
          console.error('Erro: Caminho do arquivo é obrigatório com --data');
          return;
        }
        const result = await restore.restoreData(file);
        console.log('Resultado do restore:', result);
        return;
      }
      
      // Restaurar backup mais recente por padrão
      const result = await restore.restoreLatest('full');
      console.log('Resultado do restore:', result);
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = PostgreSQLRestore;
