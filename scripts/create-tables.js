const { dbUtils } = require('../database/database');

async function createTables() {
  console.log('🔄 Criando tabelas necessárias...');
  
  try {
    // 1. Tabela de locks
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS wa_locks (
        instance_id VARCHAR(50) PRIMARY KEY,
        locked_at DATETIME NOT NULL,
        expires_at DATETIME NOT NULL
      )
    `);
    console.log('✅ Tabela wa_locks criada');

    // 2. Tabela de instâncias
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS instances (
        id VARCHAR(50) PRIMARY KEY,
        phone VARCHAR(20) UNIQUE NOT NULL,
        status VARCHAR(20) DEFAULT 'disconnected',
        ready_at DATETIME NULL,
        last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Tabela instances criada');

    // 3. Tabela de jobs de envio
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS send_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_id VARCHAR(50) NOT NULL,
        jid VARCHAR(100) NOT NULL,
        payload TEXT NOT NULL,
        client_msg_id VARCHAR(100) UNIQUE NOT NULL,
        attempts INTEGER DEFAULT 0,
        max_attempts INTEGER DEFAULT 3,
        status VARCHAR(20) DEFAULT 'queued',
        error_message TEXT,
        scheduled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        started_at DATETIME NULL,
        completed_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Tabela send_jobs criada');

    // 4. Tabela de rate limits
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS rate_limits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_id VARCHAR(50) NOT NULL,
        jid VARCHAR(100) NOT NULL,
        window_start DATETIME NOT NULL,
        message_count INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(instance_id, jid, window_start)
      )
    `);
    console.log('✅ Tabela rate_limits criada');

    // 5. Inserir instância padrão
    await dbUtils.run(`
      INSERT OR IGNORE INTO instances (id, phone, status) 
      VALUES ('main', 'main', 'disconnected')
    `);
    console.log('✅ Instância padrão criada');

    // 6. Adicionar colunas necessárias nas tabelas existentes
    const columns = [
      { table: 'conversations', column: 'instance_id', type: 'VARCHAR(50) DEFAULT "main"' },
      { table: 'conversations', column: 'jid', type: 'VARCHAR(100)' },
      { table: 'conversations', column: 'last_message_at', type: 'DATETIME' },
      { table: 'conversations', column: 'last_message_preview', type: 'TEXT' },
      { table: 'messages', column: 'instance_id', type: 'VARCHAR(50) DEFAULT "main"' },
      { table: 'messages', column: 'jid', type: 'VARCHAR(100)' },
      { table: 'messages', column: 'direction', type: 'VARCHAR(10) DEFAULT "in"' },
      { table: 'messages', column: 'wa_msg_id', type: 'VARCHAR(100)' },
      { table: 'messages', column: 'client_msg_id', type: 'VARCHAR(100)' },
      { table: 'messages', column: 'attempts', type: 'INTEGER DEFAULT 0' },
      { table: 'messages', column: 'error_message', type: 'TEXT' },
      { table: 'messages', column: 'reply_to_msg_id', type: 'VARCHAR(100)' }
    ];

    for (const col of columns) {
      try {
        await dbUtils.run(`
          ALTER TABLE ${col.table} ADD COLUMN ${col.column} ${col.type}
        `);
        console.log(`✅ Coluna ${col.column} adicionada em ${col.table}`);
      } catch (error) {
        // Ignorar se já existir
        console.log(`⚠️ Coluna ${col.column} já existe em ${col.table}`);
      }
    }

    console.log('✅ Todas as tabelas criadas com sucesso!');

  } catch (error) {
    console.error('❌ Erro ao criar tabelas:', error);
    throw error;
  }
}

createTables().then(() => {
  console.log('🏁 Criação de tabelas finalizada');
  process.exit(0);
}).catch(error => {
  console.error('❌ Falha na criação de tabelas:', error);
  process.exit(1);
});

