/**
 * Script de backup MinIO
 * @fileoverview Backup automatizado do MinIO usando mc (MinIO Client) e lifecycle policies
 */

const AWS = require('aws-sdk');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
// const logger = require('../utils/logger');
const logger = console;

class MinIOBackup {
  constructor() {
    this.backupDir = process.env.MINIO_BACKUP_DIR || './backups/minio';
    this.retentionDays = parseInt(process.env.MINIO_BACKUP_RETENTION_DAYS) || 30;
    
    // Configurações do MinIO
    this.endpoint = process.env.S3_ENDPOINT || 'http://localhost:9000';
    this.accessKey = process.env.S3_ACCESS_KEY || 'minioadmin';
    this.secretKey = process.env.S3_SECRET_KEY || 'minioadmin';
    this.bucket = process.env.S3_BUCKET || 'wa-media';
    this.region = process.env.S3_REGION || 'us-east-1';
    this.useSSL = process.env.S3_USE_SSL === 'true';
    
    // Configurações do MinIO container (se usando Docker)
    this.containerName = process.env.MINIO_CONTAINER_NAME || 'wa-minio';
    this.useDocker = process.env.MINIO_USE_DOCKER === 'true';
    
    // Criar diretório de backup se não existir
    this.ensureBackupDirectory();
    
    // Configurar cliente S3
    this.s3 = new AWS.S3({
      endpoint: this.endpoint,
      accessKeyId: this.accessKey,
      secretAccessKey: this.secretKey,
      region: this.region,
      s3ForcePathStyle: true,
      signatureVersion: 'v4',
      sslEnabled: this.useSSL
    });
  }

  /**
   * Garantir que o diretório de backup existe
   */
  ensureBackupDirectory() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
      logger.info(`Diretório de backup MinIO criado: ${this.backupDir}`);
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
   * @param {string} type - Tipo do backup (metadata, objects, full)
   * @returns {string} Nome do arquivo
   */
  generateBackupFilename(type = 'metadata') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    
    return `minio_${type}_${timestamp}.json`;
  }

  /**
   * Verificar se o MinIO está acessível
   * @returns {Promise<boolean>} Se está acessível
   */
  async checkMinIOAccess() {
    try {
      await this.s3.listBuckets().promise();
      logger.info('MinIO está acessível');
      return true;
    } catch (error) {
      logger.error(`MinIO não está acessível: ${error.message}`);
      return false;
    }
  }

  /**
   * Backup de metadados do bucket
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupMetadata() {
    const filename = this.generateBackupFilename('metadata');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup de metadados MinIO: ${filename}`);
    
    try {
      const startTime = Date.now();
      
      // Verificar acesso
      if (!(await this.checkMinIOAccess())) {
        throw new Error('MinIO não está acessível');
      }
      
      // Listar objetos do bucket
      const objects = [];
      let continuationToken = null;
      
      do {
        const params = {
          Bucket: this.bucket,
          MaxKeys: 1000
        };
        
        if (continuationToken) {
          params.ContinuationToken = continuationToken;
        }
        
        const result = await this.s3.listObjectsV2(params).promise();
        
        if (result.Contents) {
          for (const obj of result.Contents) {
            objects.push({
              Key: obj.Key,
              Size: obj.Size,
              LastModified: obj.LastModified,
              ETag: obj.ETag,
              StorageClass: obj.StorageClass
            });
          }
        }
        
        continuationToken = result.NextContinuationToken;
        
      } while (continuationToken);
      
      // Obter informações do bucket
      const bucketInfo = await this.s3.headBucket({ Bucket: this.bucket }).promise();
      
      // Criar metadados
      const metadata = {
        bucket: this.bucket,
        endpoint: this.endpoint,
        backupDate: new Date().toISOString(),
        objectCount: objects.length,
        totalSize: objects.reduce((sum, obj) => sum + obj.Size, 0),
        objects: objects,
        bucketInfo: bucketInfo
      };
      
      // Salvar metadados
      fs.writeFileSync(outputFile, JSON.stringify(metadata, null, 2));
      
      const duration = Date.now() - startTime;
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup de metadados concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'metadata',
        objectCount: objects.length,
        totalSize: metadata.totalSize,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup de metadados: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'metadata',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Backup de objetos específicos
   * @param {Array} keys - Lista de chaves para backup
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupObjects(keys = []) {
    const filename = this.generateBackupFilename('objects');
    const outputFile = path.join(this.backupDir, filename);
    
    logger.info(`Iniciando backup de objetos MinIO: ${filename}`);
    
    try {
      const startTime = Date.now();
      
      if (!(await this.checkMinIOAccess())) {
        throw new Error('MinIO não está acessível');
      }
      
      // Se não especificadas, obter todas as chaves
      if (keys.length === 0) {
        const metadata = await this.backupMetadata();
        if (!metadata.success) {
          throw new Error('Não foi possível obter lista de objetos');
        }
        keys = metadata.objectCount > 0 ? 
          JSON.parse(fs.readFileSync(metadata.path, 'utf8')).objects.map(obj => obj.Key) : [];
      }
      
      const backupResults = {
        bucket: this.bucket,
        endpoint: this.endpoint,
        backupDate: new Date().toISOString(),
        objects: []
      };
      
      let downloaded = 0;
      let totalSize = 0;
      
      for (const key of keys) {
        try {
          // Baixar objeto
          const params = {
            Bucket: this.bucket,
            Key: key
          };
          
          const result = await this.s3.getObject(params).promise();
          
          // Salvar objeto localmente
          const objectPath = path.join(this.backupDir, 'objects', key);
          const objectDir = path.dirname(objectPath);
          
          if (!fs.existsSync(objectDir)) {
            fs.mkdirSync(objectDir, { recursive: true });
          }
          
          fs.writeFileSync(objectPath, result.Body);
          
          backupResults.objects.push({
            key,
            size: result.ContentLength,
            lastModified: result.LastModified,
            etag: result.ETag,
            contentType: result.ContentType,
            localPath: objectPath
          });
          
          totalSize += result.ContentLength;
          downloaded++;
          
          if (downloaded % 10 === 0) {
            logger.info(`Baixados ${downloaded}/${keys.length} objetos`);
          }
          
        } catch (error) {
          logger.warn(`Erro ao baixar objeto ${key}: ${error.message}`);
          backupResults.objects.push({
            key,
            error: error.message
          });
        }
      }
      
      // Salvar informações do backup
      backupResults.downloadedCount = downloaded;
      backupResults.totalSize = totalSize;
      fs.writeFileSync(outputFile, JSON.stringify(backupResults, null, 2));
      
      const duration = Date.now() - startTime;
      const stats = fs.statSync(outputFile);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup de objetos concluído: ${filename} (${sizeMB}MB em ${duration}ms)`);
      
      return {
        success: true,
        filename,
        path: outputFile,
        size: stats.size,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'objects',
        downloadedCount: downloaded,
        totalObjects: keys.length,
        totalSize,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup de objetos: ${error.message}`);
      return {
        success: false,
        error: error.message,
        filename,
        type: 'objects',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Configurar política de lifecycle
   * @returns {Promise<Object>} Resultado da configuração
   */
  async setupLifecyclePolicy() {
    logger.info('Configurando política de lifecycle do MinIO');
    
    try {
      const lifecycleConfig = {
        Rules: [
          {
            ID: 'wa-media-backup-policy',
            Status: 'Enabled',
            Filter: {
              Prefix: ''
            },
            Transitions: [
              {
                Days: 7,
                StorageClass: 'STANDARD_IA'
              },
              {
                Days: 30,
                StorageClass: 'GLACIER'
              }
            ],
            Expiration: {
              Days: parseInt(this.retentionDays) * 2 // Manter por 2x o período de backup
            },
            NoncurrentVersionExpiration: {
              NoncurrentDays: 7
            }
          }
        ]
      };
      
      const params = {
        Bucket: this.bucket,
        LifecycleConfiguration: lifecycleConfig
      };
      
      await this.s3.putBucketLifecycleConfiguration(params).promise();
      
      logger.info('Política de lifecycle configurada com sucesso');
      
      return {
        success: true,
        message: 'Política de lifecycle configurada',
        config: lifecycleConfig
      };
      
    } catch (error) {
      logger.error(`Erro ao configurar política de lifecycle: ${error.message}`);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Backup usando MinIO Client (mc)
   * @returns {Promise<Object>} Resultado do backup
   */
  async backupUsingMC() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backupPath = path.join(this.backupDir, 'mc-backup', timestamp);
    
    logger.info(`Iniciando backup MinIO usando mc: ${backupPath}`);
    
    try {
      const startTime = Date.now();
      
      // Criar diretório de backup
      if (!fs.existsSync(backupPath)) {
        fs.mkdirSync(backupPath, { recursive: true });
      }
      
      let command;
      
      if (this.useDocker) {
        // Usar mc via Docker
        command = `docker run --rm --network host minio/mc:latest ` +
                  `mirror https://${this.accessKey}:${this.secretKey}@${this.endpoint.replace('http://', '').replace('https://', '')}/${this.bucket} ${backupPath}`;
      } else {
        // Usar mc local
        command = `mc mirror https://${this.accessKey}:${this.secretKey}@${this.endpoint.replace('http://', '').replace('https://', '')}/${this.bucket} ${backupPath}`;
      }
      
      await this.execCommand(command);
      
      // Calcular tamanho total
      const totalSize = this.calculateDirectorySize(backupPath);
      const duration = Date.now() - startTime;
      const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);
      
      logger.info(`Backup via mc concluído: ${sizeMB}MB em ${duration}ms`);
      
      return {
        success: true,
        path: backupPath,
        size: totalSize,
        sizeMB: parseFloat(sizeMB),
        duration,
        type: 'mc',
        method: this.useDocker ? 'docker' : 'local',
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      logger.error(`Erro no backup via mc: ${error.message}`);
      return {
        success: false,
        error: error.message,
        path: backupPath,
        type: 'mc',
        method: this.useDocker ? 'docker' : 'local',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Calcular tamanho de diretório
   * @param {string} dirPath - Caminho do diretório
   * @returns {number} Tamanho em bytes
   */
  calculateDirectorySize(dirPath) {
    let totalSize = 0;
    
    function calculateSize(itemPath) {
      const stats = fs.statSync(itemPath);
      
      if (stats.isDirectory()) {
        const items = fs.readdirSync(itemPath);
        for (const item of items) {
          calculateSize(path.join(itemPath, item));
        }
      } else {
        totalSize += stats.size;
      }
    }
    
    calculateSize(dirPath);
    return totalSize;
  }

  /**
   * Limpar backups antigos
   * @returns {Promise<Object>} Resultado da limpeza
   */
  async cleanupOldBackups() {
    logger.info(`Limpando backups MinIO com mais de ${this.retentionDays} dias`);
    
    try {
      const files = fs.readdirSync(this.backupDir);
      const now = Date.now();
      const cutoffTime = now - (this.retentionDays * 24 * 60 * 60 * 1000);
      
      let deletedCount = 0;
      let deletedSize = 0;
      
      // Limpar arquivos JSON
      for (const file of files) {
        if (file.startsWith('minio_') && file.endsWith('.json')) {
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
      
      // Limpar diretórios mc-backup
      const mcBackupDir = path.join(this.backupDir, 'mc-backup');
      if (fs.existsSync(mcBackupDir)) {
        const dirs = fs.readdirSync(mcBackupDir);
        
        for (const dir of dirs) {
          const dirPath = path.join(mcBackupDir, dir);
          const stats = fs.statSync(dirPath);
          
          if (stats.isDirectory() && stats.mtime.getTime() < cutoffTime) {
            const dirSize = this.calculateDirectorySize(dirPath);
            deletedSize += dirSize;
            
            // Remover diretório recursivamente
            this.removeDirectoryRecursive(dirPath);
            deletedCount++;
            logger.debug(`Diretório de backup antigo removido: ${dir}`);
          }
        }
      }
      
      const deletedSizeMB = (deletedSize / (1024 * 1024)).toFixed(2);
      
      logger.info(`Limpeza concluída: ${deletedCount} itens removidos (${deletedSizeMB}MB liberados)`);
      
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
   * Remover diretório recursivamente
   * @param {string} dirPath - Caminho do diretório
   */
  removeDirectoryRecursive(dirPath) {
    if (fs.existsSync(dirPath)) {
      fs.readdirSync(dirPath).forEach((file) => {
        const curPath = path.join(dirPath, file);
        if (fs.lstatSync(curPath).isDirectory()) {
          this.removeDirectoryRecursive(curPath);
        } else {
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(dirPath);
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
        if (file.startsWith('minio_') && file.endsWith('.json')) {
          const filePath = path.join(this.backupDir, file);
          const stats = fs.statSync(filePath);
          
          // Extrair informações do nome do arquivo
          const match = file.match(/minio_(.+?)_(.+?)\.(.+)/);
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
   * Executar backup completo
   * @returns {Promise<Object>} Resultado completo
   */
  async runFullBackup() {
    logger.info('Iniciando processo completo de backup MinIO');
    
    const results = {
      timestamp: new Date().toISOString(),
      metadata: null,
      cleanup: null,
      lifecycle: null,
      summary: {
        success: false,
        totalSize: 0,
        duration: 0
      }
    };
    
    const startTime = Date.now();
    
    try {
      // Backup de metadados
      results.metadata = await this.backupMetadata();
      
      if (results.metadata.success) {
        // Configurar política de lifecycle
        results.lifecycle = await this.setupLifecyclePolicy();
        
        // Limpar backups antigos
        results.cleanup = await this.cleanupOldBackups();
        
        results.summary.success = true;
        results.summary.totalSize = results.metadata.size;
        
        logger.info('Processo completo de backup MinIO concluído com sucesso');
      } else {
        logger.error('Backup MinIO falhou');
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
  const backup = new MinIOBackup();
  
  async function main() {
    try {
      if (args.includes('--help') || args.includes('-h')) {
        console.log('Uso: node scripts/backup-minio.js [opções]');
        console.log('');
        console.log('Opções:');
        console.log('  --metadata   Backup de metadados (padrão)');
        console.log('  --objects    Backup de objetos');
        console.log('  --mc         Backup usando MinIO Client');
        console.log('  --lifecycle  Configurar política de lifecycle');
        console.log('  --cleanup    Limpar backups antigos');
        console.log('  --list       Listar backups disponíveis');
        console.log('  --help       Mostrar esta ajuda');
        return;
      }
      
      if (args.includes('--list')) {
        const backups = backup.listBackups();
        console.log('Backups MinIO disponíveis:');
        console.table(backups);
        return;
      }
      
      if (args.includes('--cleanup')) {
        const result = await backup.cleanupOldBackups();
        console.log('Limpeza de backups:', result);
        return;
      }
      
      if (args.includes('--lifecycle')) {
        const result = await backup.setupLifecyclePolicy();
        console.log('Configuração de lifecycle:', result);
        return;
      }
      
      if (args.includes('--objects')) {
        const result = await backup.backupObjects();
        console.log('Backup de objetos:', result);
        return;
      }
      
      if (args.includes('--mc')) {
        const result = await backup.backupUsingMC();
        console.log('Backup via mc:', result);
        return;
      }
      
      // Backup de metadados (padrão)
      const result = await backup.runFullBackup();
      console.log('Resultado do backup:', JSON.stringify(result, null, 2));
      
    } catch (error) {
      console.error('Erro:', error.message);
      process.exit(1);
    }
  }
  
  main();
}

module.exports = MinIOBackup;
