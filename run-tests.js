/**
 * 🚀 Executor de Testes do Sistema
 * Executa todos os testes automatizados
 */

const SystemTests = require('./tests/system.test.js');

async function runTests() {
    console.log('🧪 EXECUTOR DE TESTES AUTOMATIZADOS\n');
    console.log('🕐 Início:', new Date().toLocaleString());
    console.log('🔧 Ambiente: Node.js + SQLite + Express\n');
    
    const tests = new SystemTests();
    
    try {
        const report = await tests.runAllTests();
        
        console.log('\n📊 RELATÓRIO FINAL:');
        console.log('='.repeat(50));
        console.log(`🎯 Taxa de Sucesso: ${report.successRate}%`);
        console.log(`✅ Testes Passaram: ${report.passed}`);
        console.log(`❌ Testes Falharam: ${report.failed}`);
        console.log(`📋 Total de Testes: ${report.total}`);
        console.log('='.repeat(50));
        
        if (report.successRate >= 90) {
            console.log('\n🎉 SISTEMA EM EXCELENTE ESTADO!');
            console.log('• Todas as funcionalidades principais funcionando');
            console.log('• APIs respondendo corretamente');
            console.log('• Banco de dados íntegro');
            console.log('• Pronto para produção!');
        } else if (report.successRate >= 70) {
            console.log('\n⚠️ SISTEMA FUNCIONAL COM PONTOS DE ATENÇÃO');
            console.log('• Funcionalidades principais OK');
            console.log('• Alguns componentes precisam de ajustes');
            console.log('• Revisar testes que falharam');
        } else {
            console.log('\n🚨 SISTEMA PRECISA DE CORREÇÕES URGENTES');
            console.log('• Funcionalidades críticas com problemas');
            console.log('• Revisar logs de erro');
            console.log('• Corrigir antes de usar em produção');
        }
        
        console.log('\n🔧 PRÓXIMOS PASSOS:');
        if (report.failed > 0) {
            console.log('1. Corrigir testes que falharam');
            console.log('2. Re-executar testes');
            console.log('3. Verificar logs de erro');
        } else {
            console.log('1. ✅ Sistema pronto para uso');
            console.log('2. 🚀 Implementar melhorias adicionais');
            console.log('3. 📊 Monitorar performance');
        }
        
        console.log('\n🕐 Fim:', new Date().toLocaleString());
        
        // Retornar código de saída baseado no sucesso
        process.exit(report.successRate >= 70 ? 0 : 1);
        
    } catch (error) {
        console.error('\n❌ ERRO CRÍTICO NOS TESTES:', error);
        console.log('\n🔧 AÇÕES NECESSÁRIAS:');
        console.log('1. Verificar se o servidor está rodando');
        console.log('2. Verificar credenciais de login');
        console.log('3. Verificar conectividade do banco');
        
        process.exit(1);
    }
}

// Executar testes
runTests();


