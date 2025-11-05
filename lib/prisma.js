/**
 * Cliente Prisma singleton
 * @fileoverview Configuração do cliente Prisma para PostgreSQL
 */

const { PrismaClient } = require('@prisma/client');
const { logger } = require('../utils/logger');

// Cliente Prisma singleton
let prisma;

/**
 * Obtém instância do cliente Prisma
 * @returns {PrismaClient} Instância do cliente Prisma
 */
function getPrismaClient() {
  if (!prisma) {
    prisma = new PrismaClient({
      log: [
        {
          emit: 'event',
          level: 'query',
        },
        {
          emit: 'event',
          level: 'error',
        },
        {
          emit: 'event',
          level: 'info',
        },
        {
          emit: 'event',
          level: 'warn',
        },
      ],
    });

    // Log de queries em desenvolvimento
    if (process.env.NODE_ENV === 'development') {
      prisma.$on('query', (e) => {
        logger.database.debug({
          query: e.query,
          params: e.params,
          duration: `${e.duration}ms`,
        }, 'Database query executed');
      });
    }

    // Log de erros
    prisma.$on('error', (e) => {
      logger.database.error({
        error: e.message,
        target: e.target,
      }, 'Database error');
    });

    // Log de informações
    prisma.$on('info', (e) => {
      logger.database.info({
        message: e.message,
        target: e.target,
      }, 'Database info');
    });

    // Log de warnings
    prisma.$on('warn', (e) => {
      logger.database.warn({
        message: e.message,
        target: e.target,
      }, 'Database warning');
    });
  }

  return prisma;
}

/**
 * Conecta ao banco de dados
 */
async function connect() {
  try {
    const client = getPrismaClient();
    await client.$connect();
    logger.database.info('Conectado ao PostgreSQL via Prisma');
  } catch (error) {
    logger.logError(error, { context: 'prisma_connect' });
    throw error;
  }
}

/**
 * Desconecta do banco de dados
 */
async function disconnect() {
  try {
    if (prisma) {
      await prisma.$disconnect();
      logger.database.info('Desconectado do PostgreSQL');
    }
  } catch (error) {
    logger.logError(error, { context: 'prisma_disconnect' });
    throw error;
  }
}

/**
 * Executa uma transação
 * @param {Function} callback - Função a ser executada na transação
 * @returns {Promise} Resultado da transação
 */
async function transaction(callback) {
  const client = getPrismaClient();
  return await client.$transaction(callback);
}

module.exports = {
  getPrismaClient,
  connect,
  disconnect,
  transaction,
};
