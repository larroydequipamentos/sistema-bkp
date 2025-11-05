#!/usr/bin/env node

/**
 * Script de seed do banco de dados
 * @fileoverview Popula o banco com dados iniciais
 */

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { logger } = require('../utils/logger');

const prisma = new PrismaClient();

/**
 * Criar usuário administrador padrão
 */
async function createAdminUser() {
  logger.info('Criando usuário administrador...');
  
  const hashedPassword = await bcrypt.hash('admin123', 10);
  
  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      email: 'admin@whatsapp-multiuser.com',
      passwordHash: hashedPassword,
      phoneNumber: '+5511999999999',
      isActive: true,
    },
  });

  logger.info(`Usuário administrador criado: ${admin.username}`);
  return admin;
}

/**
 * Criar instância principal
 */
async function createMainInstance() {
  logger.info('Criando instância principal...');
  
  const instance = await prisma.instance.upsert({
    where: { phone: 'main' },
    update: {},
    create: {
      phone: 'main',
      status: 'DISCONNECTED',
    },
  });

  logger.info(`Instância principal criada: ${instance.phone}`);
  return instance;
}

/**
 * Criar configurações padrão do sistema
 */
async function createSystemConfigs() {
  logger.info('Criando configurações do sistema...');
  
  const configs = [
    {
      key: 'whatsapp_connected',
      value: 'false',
      description: 'Status da conexão do WhatsApp',
    },
    {
      key: 'whatsapp_phone',
      value: '',
      description: 'Número do WhatsApp conectado',
    },
    {
      key: 'max_users',
      value: '100',
      description: 'Número máximo de usuários permitidos',
    },
    {
      key: 'session_timeout',
      value: '86400',
      description: 'Timeout da sessão em segundos',
    },
    {
      key: 'app_version',
      value: '1.0.0',
      description: 'Versão da aplicação',
    },
    {
      key: 'database_migrated',
      value: 'true',
      description: 'Indica se a migração do banco foi realizada',
    },
  ];

  for (const config of configs) {
    await prisma.systemConfig.upsert({
      where: { key: config.key },
      update: { value: config.value },
      create: config,
    });
  }

  logger.info(`${configs.length} configurações do sistema criadas`);
}

/**
 * Criar fluxos padrão
 */
async function createDefaultFlows() {
  logger.info('Criando fluxos padrão...');
  
  const flows = [
    {
      id: 'welcome-flow',
      nome: 'Fluxo de Boas-vindas',
      categoria: 'Atendimento',
      descricao: 'Fluxo inicial para novos contatos',
      passos: JSON.stringify([
        { step: 1, message: 'Olá! Bem-vindo ao nosso atendimento.' },
        { step: 2, message: 'Como posso ajudá-lo hoje?' },
        { step: 3, message: 'Aguardo sua resposta.' },
      ]),
    },
    {
      id: 'support-flow',
      nome: 'Fluxo de Suporte',
      categoria: 'Suporte',
      descricao: 'Fluxo para atendimento de suporte técnico',
      passos: JSON.stringify([
        { step: 1, message: 'Olá! Sou do suporte técnico.' },
        { step: 2, message: 'Qual é o problema que você está enfrentando?' },
        { step: 3, message: 'Vou analisar e retornar em breve.' },
      ]),
    },
  ];

  for (const flow of flows) {
    await prisma.flow.upsert({
      where: { id: flow.id },
      update: {},
      create: flow,
    });
  }

  logger.info(`${flows.length} fluxos padrão criados`);
}

/**
 * Criar sequências de automação padrão
 */
async function createDefaultSequences() {
  logger.info('Criando sequências de automação padrão...');
  
  const sequences = [
    {
      nome: 'Sequência de Boas-vindas',
      categoria: 'Atendimento',
      descricao: 'Sequência automática para novos contatos',
      mensagem: 'Olá! Bem-vindo ao nosso atendimento. Como posso ajudá-lo?',
      intervalo: 1,
      ativo: true,
      flowId: 'welcome-flow',
      stepOrder: 1,
    },
    {
      nome: 'Follow-up de Vendas',
      categoria: 'Vendas',
      descricao: 'Sequência de follow-up para leads de vendas',
      mensagem: 'Olá! Gostaria de saber mais sobre nossos produtos?',
      intervalo: 3,
      ativo: true,
      stepOrder: 1,
    },
  ];

  for (const sequence of sequences) {
    await prisma.automationSequence.create({
      data: sequence,
    });
  }

  logger.info(`${sequences.length} sequências de automação criadas`);
}

/**
 * Criar intervalos padrão
 */
async function createDefaultIntervals() {
  logger.info('Criando intervalos padrão...');
  
  const intervals = [
    { categoriaAtual: 'Gourmet', novaCategoria: 'Gourmet - Enviado', dias: 3 },
    { categoriaAtual: 'Pizza', novaCategoria: 'Pizza - Enviado', dias: 2 },
    { categoriaAtual: 'Vapor', novaCategoria: 'Vapor - Enviado', dias: 3 },
    { categoriaAtual: 'Home', novaCategoria: 'Home - Enviado', dias: 1 },
    { categoriaAtual: 'Amassadeira', novaCategoria: 'Amassadeira - Enviado', dias: 2 },
  ];

  for (const interval of intervals) {
    await prisma.intervalo.create({
      data: interval,
    });
  }

  logger.info(`${intervals.length} intervalos padrão criados`);
}

/**
 * Executar seed completo
 */
async function runSeed() {
  try {
    logger.info('🌱 Iniciando seed do banco de dados...');
    
    await createAdminUser();
    await createMainInstance();
    await createSystemConfigs();
    await createDefaultFlows();
    await createDefaultSequences();
    await createDefaultIntervals();

    logger.info('✅ Seed concluído com sucesso!');
    
    // Estatísticas finais
    const userCount = await prisma.user.count();
    const instanceCount = await prisma.instance.count();
    const configCount = await prisma.systemConfig.count();
    const flowCount = await prisma.flow.count();
    const sequenceCount = await prisma.automationSequence.count();
    const intervalCount = await prisma.intervalo.count();

    logger.info('📊 Dados criados:');
    logger.info(`  - Usuários: ${userCount}`);
    logger.info(`  - Instâncias: ${instanceCount}`);
    logger.info(`  - Configurações: ${configCount}`);
    logger.info(`  - Fluxos: ${flowCount}`);
    logger.info(`  - Sequências: ${sequenceCount}`);
    logger.info(`  - Intervalos: ${intervalCount}`);

  } catch (error) {
    logger.error('❌ Erro durante o seed:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  runSeed();
}

module.exports = { runSeed };
