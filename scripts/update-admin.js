const { db, dbUtils } = require('../database/database');
const bcrypt = require('bcryptjs');

async function updateAdmin() {
  console.log('🔄 Atualizando usuário admin...');
  
  try {
    // Buscar usuário admin atual
    const admin = await dbUtils.get('SELECT * FROM users WHERE email = ?', ['diego@larroyd.ind.br']);
    
    if (!admin) {
      console.log('❌ Usuário admin não encontrado');
      return;
    }
    
    console.log('📧 Usuário admin encontrado:', admin.username, admin.email);
    
    // Atualizar username para o email
    const newUsername = 'diego@larroyd.ind.br';
    
    // Verificar se já está atualizado
    if (admin.username === newUsername) {
      console.log('✅ Usuário admin já está atualizado');
      return;
    }
    
    // Atualizar username
    await dbUtils.run(
      'UPDATE users SET username = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [newUsername, admin.id]
    );
    
    console.log('✅ Usuário admin atualizado com sucesso!');
    console.log('📧 Login: diego@larroyd.ind.br');
    console.log('🔑 Senha: 123123');
    
  } catch (error) {
    console.error('❌ Erro ao atualizar admin:', error.message);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  updateAdmin().then(() => {
    process.exit(0);
  }).catch(error => {
    console.error('Erro:', error);
    process.exit(1);
  });
}

module.exports = { updateAdmin };

