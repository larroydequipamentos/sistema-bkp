/**
 * Script para Executar Testes de Carga
 * @fileoverview Script principal para executar todos os tipos de teste de carga
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

class LoadTestRunner {
  constructor() {
    this.baseUrl = process.env.BASE_URL || 'http://localhost:4000';
    this.authToken = process.env.AUTH_TOKEN || '';
    this.reportsDir = path.join(__dirname, 'reports');
    this.scenariosDir = path.join(__dirname, 'scenarios');
    
    // Garantir que o diretório de relatórios existe
    if (!fs.existsSync(this.reportsDir)) {
      fs.mkdirSync(this.reportsDir, { recursive: true });
    }
  }

  /**
   * Verificar se k6 está instalado
   */
  checkK6Installation() {
    try {
      execSync('k6 version', { stdio: 'pipe' });
      console.log('✅ k6 está instalado');
      return true;
    } catch (error) {
      console.log('❌ k6 não está instalado');
      console.log('📥 Para instalar k6:');
      console.log('   Windows: choco install k6');
      console.log('   macOS: brew install k6');
      console.log('   Linux: https://k6.io/docs/getting-started/installation/');
      return false;
    }
  }

  /**
   * Verificar se a aplicação está acessível
   */
  checkApplicationHealth() {
    try {
      const axios = require('axios');
      const response = axios.get(`${this.baseUrl}/api/health/healthz`, { timeout: 5000 });
      console.log('✅ Aplicação está acessível');
      return true;
    } catch (error) {
      console.log('❌ Aplicação não está acessível');
      console.log(`   URL: ${this.baseUrl}`);
      console.log(`   Erro: ${error.message}`);
      return false;
    }
  }

  /**
   * Executar teste de carga
   */
  runTest(scenario, outputFile) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const reportFile = path.join(this.reportsDir, `${outputFile}_${timestamp}.json`);
    const summaryFile = path.join(this.reportsDir, `${outputFile}_${timestamp}_summary.txt`);
    
    console.log(`🚀 Executando teste: ${scenario}`);
    console.log(`📊 Relatório: ${reportFile}`);
    
    try {
      const command = `k6 run --out json=${reportFile} --env BASE_URL=${this.baseUrl} --env AUTH_TOKEN=${this.authToken} ${scenario}`;
      
      console.log(`💻 Comando: ${command}`);
      
      const output = execSync(command, { 
        encoding: 'utf8',
        stdio: 'pipe',
        cwd: this.scenariosDir
      });
      
      // Salvar resumo do teste
      const summary = `
Teste de Carga: ${scenario}
Data: ${new Date().toISOString()}
URL Base: ${this.baseUrl}
Token: ${this.authToken ? 'Configurado' : 'Não configurado'}

Saída do k6:
${output}
      `;
      
      fs.writeFileSync(summaryFile, summary);
      
      console.log('✅ Teste concluído com sucesso');
      console.log(`📄 Resumo salvo em: ${summaryFile}`);
      
      return { success: true, reportFile, summaryFile, output };
      
    } catch (error) {
      console.log('❌ Erro ao executar teste:');
      console.log(error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Executar teste básico de mensagens
   */
  runBasicMessagesTest() {
    console.log('\n📨 === TESTE BÁSICO DE MENSAGENS ===');
    return this.runTest('basic-messages.js', 'basic_messages');
  }

  /**
   * Executar teste com mídia
   */
  runMediaTest() {
    console.log('\n📸 === TESTE COM MÍDIA ===');
    return this.runTest('messages-with-media.js', 'messages_with_media');
  }

  /**
   * Executar teste de volume
   */
  runVolumeTest() {
    console.log('\n📊 === TESTE DE VOLUME ===');
    return this.runTest('volume-test.js', 'volume_test');
  }

  /**
   * Executar teste de stress
   */
  runStressTest() {
    console.log('\n🔥 === TESTE DE STRESS ===');
    return this.runTest('stress-test.js', 'stress_test');
  }

  /**
   * Executar todos os testes
   */
  runAllTests() {
    console.log('🚀 === EXECUTANDO TODOS OS TESTES DE CARGA ===');
    
    const results = [];
    
    // Verificar pré-requisitos
    if (!this.checkK6Installation()) {
      return { success: false, error: 'k6 não está instalado' };
    }
    
    if (!this.checkApplicationHealth()) {
      return { success: false, error: 'Aplicação não está acessível' };
    }
    
    // Executar testes em sequência
    results.push(this.runBasicMessagesTest());
    
    // Aguardar entre testes
    console.log('⏳ Aguardando 30 segundos entre testes...');
    execSync('timeout 30', { stdio: 'pipe' });
    
    results.push(this.runMediaTest());
    
    console.log('⏳ Aguardando 30 segundos entre testes...');
    execSync('timeout 30', { stdio: 'pipe' });
    
    results.push(this.runVolumeTest());
    
    console.log('⏳ Aguardando 30 segundos entre testes...');
    execSync('timeout 30', { stdio: 'pipe' });
    
    results.push(this.runStressTest());
    
    // Resumo final
    const successful = results.filter(r => r.success).length;
    const total = results.length;
    
    console.log(`\n🏁 === RESUMO FINAL ===`);
    console.log(`✅ Testes bem-sucedidos: ${successful}/${total}`);
    console.log(`📁 Relatórios salvos em: ${this.reportsDir}`);
    
    return { success: successful === total, results };
  }

  /**
   * Gerar relatório consolidado
   */
  generateConsolidatedReport() {
    console.log('\n📊 === GERANDO RELATÓRIO CONSOLIDADO ===');
    
    const reportFiles = fs.readdirSync(this.reportsDir)
      .filter(file => file.endsWith('.json'))
      .map(file => path.join(this.reportsDir, file));
    
    if (reportFiles.length === 0) {
      console.log('❌ Nenhum relatório encontrado');
      return;
    }
    
    const consolidatedReport = {
      timestamp: new Date().toISOString(),
      baseUrl: this.baseUrl,
      totalTests: reportFiles.length,
      reports: []
    };
    
    reportFiles.forEach(file => {
      try {
        const content = fs.readFileSync(file, 'utf8');
        const lines = content.trim().split('\n');
        const data = lines.map(line => JSON.parse(line));
        
        consolidatedReport.reports.push({
          file: path.basename(file),
          data: data
        });
        
        console.log(`✅ Processado: ${path.basename(file)}`);
      } catch (error) {
        console.log(`❌ Erro ao processar ${file}: ${error.message}`);
      }
    });
    
    const consolidatedFile = path.join(this.reportsDir, `consolidated_report_${Date.now()}.json`);
    fs.writeFileSync(consolidatedFile, JSON.stringify(consolidatedReport, null, 2));
    
    console.log(`📄 Relatório consolidado salvo em: ${consolidatedFile}`);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const args = process.argv.slice(2);
  const runner = new LoadTestRunner();
  
  async function main() {
    if (args.includes('--help') || args.includes('-h')) {
      console.log('Uso: node load-tests/run-load-tests.js [opções]');
      console.log('');
      console.log('Opções:');
      console.log('  --basic        Executar teste básico de mensagens');
      console.log('  --media        Executar teste com mídia');
      console.log('  --volume       Executar teste de volume');
      console.log('  --stress       Executar teste de stress');
      console.log('  --all          Executar todos os testes');
      console.log('  --report       Gerar relatório consolidado');
      console.log('  --check        Verificar pré-requisitos');
      console.log('  --help         Mostrar esta ajuda');
      return;
    }
    
    if (args.includes('--check')) {
      runner.checkK6Installation();
      runner.checkApplicationHealth();
      return;
    }
    
    if (args.includes('--basic')) {
      runner.runBasicMessagesTest();
      return;
    }
    
    if (args.includes('--media')) {
      runner.runMediaTest();
      return;
    }
    
    if (args.includes('--volume')) {
      runner.runVolumeTest();
      return;
    }
    
    if (args.includes('--stress')) {
      runner.runStressTest();
      return;
    }
    
    if (args.includes('--report')) {
      runner.generateConsolidatedReport();
      return;
    }
    
    if (args.includes('--all')) {
      runner.runAllTests();
      return;
    }
    
    // Padrão: executar teste básico
    runner.runBasicMessagesTest();
  }
  
  main().catch(console.error);
}

module.exports = LoadTestRunner;

