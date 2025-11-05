const cron = require('node-cron');
const { exec } = require('child_process');
const path = require('path');

class AutoSyncService {
  constructor() {
    this.isRunning = false;
    this.lastSync = null;
    this.syncInterval = null;
  }

  // Iniciar sincronização automática
  start() {
    if (this.isRunning) {
      console.log('⚠️ Sincronização automática já está rodando');
      return;
    }

    this.isRunning = true;
    console.log('🚀 Iniciando sincronização automática...');

    // Sincronizar a cada 5 minutos
    this.syncInterval = cron.schedule('*/5 * * * *', () => {
      this.performSync();
    });

    // Sincronizar imediatamente
    this.performSync();

    console.log('✅ Sincronização automática iniciada (a cada 5 minutos)');
  }

  // Parar sincronização automática
  stop() {
    if (!this.isRunning) {
      console.log('⚠️ Sincronização automática não está rodando');
      return;
    }

    this.isRunning = false;
    if (this.syncInterval) {
      this.syncInterval.destroy();
      this.syncInterval = null;
    }

    console.log('✅ Sincronização automática parada');
  }

  // Executar sincronização
  async performSync() {
    try {
      console.log('🔄 Executando sincronização automática...');
      
      // Executar script de correção de contadores
      await this.runScript('manual-sync.js', 'fix-counters');
      
      // Executar sincronização da última semana
      await this.runScript('manual-sync.js', 'sync-week');
      
      this.lastSync = new Date();
      console.log(`✅ Sincronização automática concluída em ${this.lastSync.toLocaleString('pt-BR')}`);
      
    } catch (error) {
      console.error('❌ Erro na sincronização automática:', error.message);
    }
  }

  // Executar script
  runScript(scriptName, command) {
    return new Promise((resolve, reject) => {
      const scriptPath = path.join(__dirname, scriptName);
      const fullCommand = `node "${scriptPath}" ${command}`;
      
      exec(fullCommand, (error, stdout, stderr) => {
        if (error) {
          console.error(`❌ Erro ao executar ${scriptName} ${command}:`, error.message);
          reject(error);
          return;
        }
        
        if (stderr) {
          console.log(`⚠️ ${scriptName} ${command} - stderr:`, stderr);
        }
        
        resolve(stdout);
      });
    });
  }

  // Obter status
  getStatus() {
    return {
      isRunning: this.isRunning,
      lastSync: this.lastSync,
      nextSync: this.syncInterval ? 'A cada 5 minutos' : 'Não agendado'
    };
  }
}

// Função principal
async function main() {
  const command = process.argv[2];
  const autoSync = new AutoSyncService();
  
  console.log('🤖 Sincronização Automática WhatsApp');
  console.log('====================================');
  
  switch (command) {
    case 'start':
      autoSync.start();
      
      // Manter o processo rodando
      process.on('SIGINT', () => {
        console.log('\n🛑 Parando sincronização automática...');
        autoSync.stop();
        process.exit(0);
      });
      
      // Mostrar status a cada minuto
      setInterval(() => {
        const status = autoSync.getStatus();
        console.log(`📊 Status: ${status.isRunning ? 'Rodando' : 'Parado'} | Última sync: ${status.lastSync ? status.lastSync.toLocaleString('pt-BR') : 'Nunca'}`);
      }, 60000);
      
      break;
      
    case 'stop':
      autoSync.stop();
      process.exit(0);
      break;
      
    case 'status':
      const status = autoSync.getStatus();
      console.log('📊 Status da Sincronização Automática:');
      console.log(`  - Rodando: ${status.isRunning ? 'Sim' : 'Não'}`);
      console.log(`  - Última sincronização: ${status.lastSync ? status.lastSync.toLocaleString('pt-BR') : 'Nunca'}`);
      console.log(`  - Próxima sincronização: ${status.nextSync}`);
      break;
      
    case 'sync-now':
      console.log('🔄 Executando sincronização manual...');
      await autoSync.performSync();
      break;
      
    default:
      console.log('Comandos disponíveis:');
      console.log('  node auto-sync.js start     - Iniciar sincronização automática');
      console.log('  node auto-sync.js stop      - Parar sincronização automática');
      console.log('  node auto-sync.js status    - Verificar status');
      console.log('  node auto-sync.js sync-now  - Executar sincronização manual');
      break;
  }
}

main().catch(console.error);
