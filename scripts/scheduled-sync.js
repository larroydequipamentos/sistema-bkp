#!/usr/bin/env node

/**
 * Script de Sincronização Agendada
 * 
 * Este script executa a sincronização de contadores de mensagens não lidas
 * em intervalos regulares para manter a consistência dos dados.
 * 
 * Uso: node scripts/scheduled-sync.js
 */

const { syncUnreadCounts } = require('./sync-unread-counts');

class ScheduledSync {
  constructor(intervalMinutes = 30) {
    this.intervalMinutes = intervalMinutes;
    this.isRunning = false;
    this.intervalId = null;
  }

  start() {
    if (this.isRunning) {
      console.log('⚠️ Sincronização agendada já está rodando');
      return;
    }

    console.log(`🕐 Iniciando sincronização agendada a cada ${this.intervalMinutes} minutos`);
    this.isRunning = true;

    // Executar imediatamente
    this.runSync();

    // Agendar execuções regulares
    this.intervalId = setInterval(() => {
      this.runSync();
    }, this.intervalMinutes * 60 * 1000);
  }

  stop() {
    if (!this.isRunning) {
      console.log('⚠️ Sincronização agendada não está rodando');
      return;
    }

    console.log('🛑 Parando sincronização agendada');
    this.isRunning = false;

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  async runSync() {
    const timestamp = new Date().toLocaleString('pt-BR');
    console.log(`\n🔄 [${timestamp}] Executando sincronização agendada...`);

    try {
      const success = await syncUnreadCounts();
      
      if (success) {
        console.log(`✅ [${timestamp}] Sincronização agendada concluída com sucesso`);
      } else {
        console.log(`⚠️ [${timestamp}] Sincronização agendada concluída com avisos`);
      }
    } catch (error) {
      console.error(`❌ [${timestamp}] Erro na sincronização agendada:`, error.message);
    }
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      intervalMinutes: this.intervalMinutes,
      nextRun: this.isRunning ? new Date(Date.now() + this.intervalMinutes * 60 * 1000) : null
    };
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const intervalMinutes = process.argv[2] ? parseInt(process.argv[2]) : 30;
  const scheduler = new ScheduledSync(intervalMinutes);

  // Iniciar sincronização agendada
  scheduler.start();

  // Tratar sinais de parada
  process.on('SIGINT', () => {
    console.log('\n🛑 Recebido SIGINT, parando sincronização agendada...');
    scheduler.stop();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\n🛑 Recebido SIGTERM, parando sincronização agendada...');
    scheduler.stop();
    process.exit(0);
  });

  // Mostrar status a cada 5 minutos
  setInterval(() => {
    const status = scheduler.getStatus();
    if (status.isRunning) {
      console.log(`📊 Status: Rodando (próxima execução: ${status.nextRun.toLocaleString('pt-BR')})`);
    }
  }, 5 * 60 * 1000);
}

module.exports = { ScheduledSync };

