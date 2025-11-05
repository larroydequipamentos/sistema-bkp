#!/usr/bin/env node

/**
 * Script para executar migrações do banco de dados
 * Uso: node scripts/run-migration.js [nome-da-migração]
 */

const fs = require('fs');
const path = require('path');
const { dbUtils } = require('../database/database');
const logger = require('../utils/logger');

async function runMigration(migrationName) {
  try {
    const migrationPath = path.join(__dirname, '..', 'database', 'migrations', migrationName);
    
    if (!fs.existsSync(migrationPath)) {
      throw new Error(`Migração não encontrada: ${migrationPath}`);
    }

    logger.info(`Iniciando migração: ${migrationName}`);
    
    const migrationSQL = fs.readFileSync(migrationPath, 'utf8');
    
    // Executar migração
    await dbUtils.run(migrationSQL);
    
    logger.info(`Migração ${migrationName} executada com sucesso`);
    
    // Registrar migração executada
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    await dbUtils.run(
      'INSERT INTO migrations (name) VALUES (?) ON CONFLICT (name) DO NOTHING',
      [migrationName]
    );
    
    logger.info('Migração registrada na tabela migrations');
    
  } catch (error) {
    logger.error('Erro ao executar migração', {
      migration: migrationName,
      error: error.message,
      stack: error.stack
    });
    throw error;
  }
}

async function listMigrations() {
  try {
    const migrationsDir = path.join(__dirname, '..', 'database', 'migrations');
    const files = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql'))
      .sort();
    
    console.log('Migrações disponíveis:');
    files.forEach((file, index) => {
      console.log(`${index + 1}. ${file}`);
    });
    
    return files;
  } catch (error) {
    logger.error('Erro ao listar migrações', { error: error.message });
    throw error;
  }
}

async function checkMigrationStatus() {
  try {
    // Verificar se tabela de migrações existe
    const tableExists = await dbUtils.get(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'migrations'
      )
    `);
    
    if (!tableExists.exists) {
      console.log('Nenhuma migração foi executada ainda');
      return [];
    }
    
    const executedMigrations = await dbUtils.all(`
      SELECT name, executed_at 
      FROM migrations 
      ORDER BY executed_at ASC
    `);
    
    console.log('Migrações executadas:');
    executedMigrations.forEach((migration, index) => {
      console.log(`${index + 1}. ${migration.name} - ${migration.executed_at}`);
    });
    
    return executedMigrations;
  } catch (error) {
    logger.error('Erro ao verificar status das migrações', { error: error.message });
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  
  try {
    switch (command) {
      case 'list':
        await listMigrations();
        break;
        
      case 'status':
        await checkMigrationStatus();
        break;
        
      case 'run':
        const migrationName = args[1];
        if (!migrationName) {
          console.error('Nome da migração é obrigatório');
          console.log('Uso: node scripts/run-migration.js run <nome-da-migração>');
          process.exit(1);
        }
        await runMigration(migrationName);
        break;
        
      case 'run-all':
        const migrations = await listMigrations();
        for (const migration of migrations) {
          await runMigration(migration);
        }
        break;
        
      default:
        console.log('Comandos disponíveis:');
        console.log('  list     - Listar migrações disponíveis');
        console.log('  status   - Verificar status das migrações');
        console.log('  run      - Executar migração específica');
        console.log('  run-all  - Executar todas as migrações');
        console.log('');
        console.log('Exemplos:');
        console.log('  node scripts/run-migration.js list');
        console.log('  node scripts/run-migration.js run 001_add_tenant_support.sql');
        console.log('  node scripts/run-migration.js run-all');
        break;
    }
  } catch (error) {
    console.error('Erro:', error.message);
    process.exit(1);
  } finally {
    // Fechar conexão com o banco
    if (dbUtils.close) {
      await dbUtils.close();
    }
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  runMigration,
  listMigrations,
  checkMigrationStatus
};
