const { db, dbUtils } = require('../database/database');
const User = require('../models/User');

async function initializeDatabase() {
  console.log('🚀 Inicializando banco de dados...');
  
  try {
    // Criar usuários específicos
    const users = [
      {
        username: 'diego@larroyd.ind.br',
        email: 'diego@larroyd.ind.br',
        password: '123123',
        phone_number: null
      },
      {
        username: 'agente',
        email: 'vendas@larroyd.ind.br',
        password: '123123',
        phone_number: null
      },
      {
        username: 'agente1',
        email: 'vendas1@larroyd.ind.br',
        password: '123123',
        phone_number: null
      }
    ];

    console.log('👥 Criando usuários...');
    
    for (const userData of users) {
      try {
        // Verificar se usuário já existe
        const existingUser = await User.findByEmail(userData.email);
        
        if (existingUser) {
          console.log(`✅ Usuário ${userData.username} já existe`);
        } else {
          const user = await User.create(userData);
          console.log(`✅ Usuário ${user.username} criado com sucesso (ID: ${user.id})`);
        }
      } catch (error) {
        console.error(`❌ Erro ao criar usuário ${userData.username}:`, error.message);
      }
    }

    // Verificar configurações do sistema
    console.log('⚙️ Verificando configurações do sistema...');
    const configs = await dbUtils.all('SELECT * FROM system_config');
    console.log('Configurações do sistema:', configs);

    console.log('✅ Banco de dados inicializado com sucesso!');
    
  } catch (error) {
    console.error('❌ Erro ao inicializar banco de dados:', error);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  initializeDatabase();
}

module.exports = { initializeDatabase };
