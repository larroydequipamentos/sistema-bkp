const { dbUtils } = require('../database/database');

async function createSendJobsTable() {
    try {
        console.log('🔧 Criando tabela send_jobs...');
        
        // Criar tabela send_jobs
        await dbUtils.run(`
            CREATE TABLE IF NOT EXISTS send_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                instance_id VARCHAR(50) NOT NULL,
                jid VARCHAR(100) NOT NULL,
                payload TEXT,
                client_msg_id VARCHAR(100) UNIQUE NOT NULL,
                attempts INTEGER DEFAULT 0,
                status VARCHAR(20) DEFAULT 'queued',
                error TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                processed_at DATETIME
            )
        `);
        
        // Criar índices
        await dbUtils.run(`
            CREATE INDEX IF NOT EXISTS idx_send_jobs_status 
            ON send_jobs(status, instance_id, created_at)
        `);
        
        await dbUtils.run(`
            CREATE INDEX IF NOT EXISTS idx_send_jobs_client_msg_id 
            ON send_jobs(client_msg_id)
        `);
        
        // Adicionar colunas necessárias na tabela messages se não existirem
        try {
            await dbUtils.run(`
                ALTER TABLE messages 
                ADD COLUMN client_msg_id VARCHAR(100)
            `);
        } catch (e) {
            // Coluna já existe
        }
        
        try {
            await dbUtils.run(`
                ALTER TABLE messages 
                ADD COLUMN wa_message_id VARCHAR(100)
            `);
        } catch (e) {
            // Coluna já existe
        }
        
        try {
            await dbUtils.run(`
                ALTER TABLE messages 
                ADD COLUMN status VARCHAR(20) DEFAULT 'sent'
            `);
        } catch (e) {
            // Coluna já existe
        }
        
        try {
            await dbUtils.run(`
                ALTER TABLE messages 
                ADD COLUMN ack INTEGER DEFAULT 0
            `);
        } catch (e) {
            // Coluna já existe
        }
        
        try {
            await dbUtils.run(`
                ALTER TABLE messages 
                ADD COLUMN error_message TEXT
            `);
        } catch (e) {
            // Coluna já existe
        }
        
        console.log('✅ Tabela send_jobs criada com sucesso!');
        console.log('✅ Colunas adicionadas na tabela messages!');
        
    } catch (error) {
        console.error('❌ Erro ao criar tabela send_jobs:', error);
    }
}

// Executar se chamado diretamente
if (require.main === module) {
    createSendJobsTable().then(() => {
        console.log('🎉 Script concluído!');
        process.exit(0);
    });
}

module.exports = createSendJobsTable;
