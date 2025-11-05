const path = require('path');
const fs = require('fs');

console.log('\n🔍 TESTE DE DOWNLOAD NO DOCKER\n');
console.log('='.repeat(60));

// Testar caminho de upload
const uploadPath = process.env.UPLOAD_PATH || '/app/public/media';
console.log(`\n📁 Caminho configurado: ${uploadPath}`);
console.log(`📁 UPLOAD_PATH env: ${process.env.UPLOAD_PATH || 'NÃO DEFINIDO'}`);
console.log(`📁 __dirname: ${__dirname}`);

// Verificar se existe
console.log(`\n📋 Verificando pasta...`);
if (fs.existsSync(uploadPath)) {
  console.log(`✅ Pasta existe!`);
  
  try {
    const stats = fs.statSync(uploadPath);
    console.log(`   É diretório: ${stats.isDirectory() ? 'SIM' : 'NÃO'}`);
    console.log(`   Permissões: ${(stats.mode & parseInt('777', 8)).toString(8)}`);
    
    // Testar escrita
    console.log(`\n📝 Testando escrita...`);
    const testFileName = `test_docker_${Date.now()}.txt`;
    const testFilePath = path.join(uploadPath, testFileName);
    
    fs.writeFileSync(testFilePath, 'Teste de escrita no Docker');
    console.log(`✅ Arquivo criado: ${testFileName}`);
    
    const fileStats = fs.statSync(testFilePath);
    console.log(`   Tamanho: ${fileStats.size} bytes`);
    
    // Ler conteúdo
    const content = fs.readFileSync(testFilePath, 'utf8');
    console.log(`   Conteúdo: ${content}`);
    
    // Limpar
    fs.unlinkSync(testFilePath);
    console.log(`✅ Arquivo removido`);
    
    console.log(`\n✅✅✅ TESTE PASSADO! Download funcionará no Docker!`);
    
  } catch (error) {
    console.error(`❌ Erro ao testar:`, error.message);
    console.error(`❌ Stack:`, error.stack);
  }
  
  // Contar arquivos existentes
  try {
    const files = fs.readdirSync(uploadPath);
    console.log(`\n📦 Arquivos existentes na pasta: ${files.length}`);
  } catch (err) {
    console.error(`❌ Erro ao listar arquivos:`, err.message);
  }
  
} else {
  console.log(`❌ Pasta NÃO existe!`);
  console.log(`⚠️ Tentando criar...`);
  
  try {
    fs.mkdirSync(uploadPath, { recursive: true });
    console.log(`✅ Pasta criada com sucesso!`);
  } catch (err) {
    console.error(`❌ Erro ao criar pasta:`, err.message);
  }
}

console.log('\n' + '='.repeat(60));
console.log('\n✅ Teste concluído!\n');

