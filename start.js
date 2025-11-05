// Configurar variáveis de ambiente se não existirem
if (!process.env.PORT) process.env.PORT = '3000';
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'whatsapp_multiuser_secret_key_2024_very_secure';
if (!process.env.DB_PATH) process.env.DB_PATH = './database/whatsapp_multiuser.db';
if (!process.env.WHATSAPP_SESSION_PATH) process.env.WHATSAPP_SESSION_PATH = './sessions';
if (!process.env.UPLOAD_PATH) process.env.UPLOAD_PATH = './uploads';

const { initializeDatabase } = require('./scripts/init-database');

async function start() {
    console.log('🚀 Iniciando WhatsApp Multi-Usuário...');
    console.log('📋 Configurações:');
    console.log(`   - Porta: ${process.env.PORT}`);
    console.log(`   - Banco: ${process.env.DB_PATH}`);
    console.log(`   - Sessões: ${process.env.WHATSAPP_SESSION_PATH}`);
    
    try {
        // Inicializar banco de dados
        console.log('📊 Inicializando banco de dados...');
        await initializeDatabase();
        
        // Iniciar servidor
        console.log('🌐 Iniciando servidor...');
        require('./server.js');
        
    } catch (error) {
        console.error('❌ Erro ao iniciar aplicação:', error);
        process.exit(1);
    }
}

start();
