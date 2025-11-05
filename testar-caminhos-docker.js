const path = require('path');
const fs = require('fs');

console.log('\n🔍 TESTANDO CAMINHOS NO DOCKER\n');
console.log('='.repeat(60));

// Testar caminhos
const caminhos = [
  {
    nome: 'Diretório atual',
    caminho: __dirname
  },
  {
    nome: 'public/media (relativo)',
    caminho: path.join(__dirname, '..', 'public', 'media')
  },
  {
    nome: 'public/media (absoluto)',
    caminho: '/app/public/media'
  },
  {
    nome: 'UPLOAD_PATH env',
    caminho: process.env.UPLOAD_PATH || 'NÃO DEFINIDO'
  }
];

caminhos.forEach(({ nome, caminho }) => {
  console.log(`\n📁 ${nome}:`);
  console.log(`   Caminho: ${caminho}`);
  
  if (caminho !== 'NÃO DEFINIDO') {
    try {
      const existe = fs.existsSync(caminho);
      console.log(`   Existe: ${existe ? '✅ SIM' : '❌ NÃO'}`);
      
      if (existe) {
        const stats = fs.statSync(caminho);
        console.log(`   É diretório: ${stats.isDirectory() ? '✅ SIM' : '❌ NÃO'}`);
        console.log(`   Permissões: ${(stats.mode & parseInt('777', 8)).toString(8)}`);
        
        if (stats.isDirectory()) {
          try {
            // Testar escrita
            const testFile = path.join(caminho, `test_${Date.now()}.txt`);
            fs.writeFileSync(testFile, 'test');
            fs.unlinkSync(testFile);
            console.log(`   Escrita: ✅ PERMITIDA`);
          } catch (err) {
            console.log(`   Escrita: ❌ NEGADA - ${err.message}`);
          }
          
          // Contar arquivos
          try {
            const files = fs.readdirSync(caminho);
            console.log(`   Arquivos: ${files.length}`);
          } catch (err) {
            console.log(`   Leitura: ❌ ERRO - ${err.message}`);
          }
        }
      } else {
        console.log(`   ⚠️ Tentando criar...`);
        try {
          fs.mkdirSync(caminho, { recursive: true });
          console.log(`   ✅ Criado com sucesso!`);
        } catch (err) {
          console.log(`   ❌ Erro ao criar: ${err.message}`);
        }
      }
    } catch (error) {
      console.log(`   ❌ ERRO: ${error.message}`);
    }
  }
});

console.log('\n' + '='.repeat(60));
console.log('\n✅ Teste concluído!\n');

