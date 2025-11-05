const { dbUtils } = require('../database/database');

async function simpleMigration() {
  console.log('🔄 Migração simples...');
  
  try {
    // 1. Criar tabelas necessárias
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS wa_locks (
        instance_id VARCHAR(50) PRIMARY KEY,
        locked_at DATETIME NOT NULL,
        expires_at DATETIME NOT NULL
      )
    `);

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

    // 2. Adicionar colunas necessárias
    const columns = [
      'ALTER TABLE conversations ADD COLUMN instance_id VARCHAR(50) DEFAULT "main"',
      'ALTER TABLE conversations ADD COLUMN jid VARCHAR(100)',
      'ALTER TABLE conversations ADD COLUMN last_message_at DATETIME',
      'ALTER TABLE conversations ADD COLUMN last_message_preview TEXT',
      'ALTER TABLE messages ADD COLUMN instance_id VARCHAR(50) DEFAULT "main"',
      'ALTER TABLE messages ADD COLUMN jid VARCHAR(100)',
      'ALTER TABLE messages ADD COLUMN direction VARCHAR(10) DEFAULT "in"',
      'ALTER TABLE messages ADD COLUMN wa_msg_id VARCHAR(100) UNIQUE',
      'ALTER TABLE messages ADD COLUMN client_msg_id VARCHAR(100) UNIQUE',
      'ALTER TABLE messages ADD COLUMN attempts INTEGER DEFAULT 0',
      'ALTER TABLE messages ADD COLUMN error_message TEXT',
      'ALTER TABLE messages ADD COLUMN reply_to_msg_id VARCHAR(100)'
    ];

    for (const column of columns) {
      try {
        await dbUtils.run(column);
        console.log(`✅ Coluna adicionada: ${column.split(' ')[5]}`);
      } catch (error) {
        // Ignorar se já existir
      }
    }

    // 3. Inserir instância padrão
    await dbUtils.run(`
      INSERT OR IGNORE INTO instances (id, phone, status) 
      VALUES ('main', 'main', 'disconnected')
    `);

    // 4. Atualizar conversations com jid
    const conversations = await dbUtils.all('SELECT * FROM conversations');
    for (const conv of conversations) {
      let jid = conv.contact_number;
      if (conv.conversation_type === 'group') {
        jid = conv.group_id || `${conv.contact_number}@g.us`;
      } else {
        jid = `${conv.contact_number}@c.us`;
      }

      await dbUtils.run(
        'UPDATE conversations SET jid = ? WHERE id = ?',
        [jid, conv.id]
      );
    }

    // 5. Atualizar messages
    const messages = await dbUtils.all('SELECT * FROM messages');
    for (const msg of messages) {
      const conversation = await dbUtils.get(
        'SELECT * FROM conversations WHERE id = ?',
        [msg.conversation_id]
      );

      if (conversation) {
        const updates = [];
        const values = [];
        
        if (conversation.jid) {
          updates.push('jid = ?');
          values.push(conversation.jid);
        }
        
        updates.push('direction = ?');
        values.push(msg.is_from_user ? 'out' : 'in');
        
        // Mapear wa_message_id para wa_msg_id (se a coluna existir)
        if (msg.wa_message_id) {
          try {
            updates.push('wa_msg_id = ?');
            values.push(msg.wa_message_id);
          } catch (e) {
            // Ignorar se coluna não existir
          }
        }
        
        values.push(msg.id);
        
        if (updates.length > 1) {
          await dbUtils.run(
            `UPDATE messages SET ${updates.join(', ')} WHERE id = ?`,
            values
          );
        }
      }
    }

    console.log('✅ Migração simples concluída!');

  } catch (error) {
    console.error('❌ Erro na migração:', error);
    throw error;
  }
}

simpleMigration().then(() => {
  console.log('🏁 Migração finalizada');
  process.exit(0);
}).catch(error => {
  console.error('❌ Falha na migração:', error);
  process.exit(1);
});
