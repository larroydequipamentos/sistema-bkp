/**
 * Script para adicionar colunas de status de mensagem ao banco de dados
 * Executa as alterações necessárias na tabela messages
 */

const { dbUtils } = require('../database/database');

async function addMessageStatusColumns() {
  console.log('🔧 Adicionando colunas de status de mensagem...');
  
  try {
    // Adicionar coluna ack (ACK do WhatsApp: -1 a 4)
    await dbUtils.run(`
      ALTER TABLE messages ADD COLUMN ack INTEGER DEFAULT 0
    `);
    console.log('✅ Coluna ack adicionada');
  } catch (error) {
    if (error.message.includes('duplicate column name')) {
      console.log('⚠️ Coluna ack já existe');
    } else {
      console.error('❌ Erro ao adicionar coluna ack:', error.message);
    }
  }

  try {
    // Adicionar coluna wa_message_id (ID da mensagem no WhatsApp)
    await dbUtils.run(`
      ALTER TABLE messages ADD COLUMN wa_message_id TEXT
    `);
    console.log('✅ Coluna wa_message_id adicionada');
  } catch (error) {
    if (error.message.includes('duplicate column name')) {
      console.log('⚠️ Coluna wa_message_id já existe');
    } else {
      console.error('❌ Erro ao adicionar coluna wa_message_id:', error.message);
    }
  }

  try {
    // Adicionar coluna error_message (mensagem de erro se houver)
    await dbUtils.run(`
      ALTER TABLE messages ADD COLUMN error_message TEXT
    `);
    console.log('✅ Coluna error_message adicionada');
  } catch (error) {
    if (error.message.includes('duplicate column name')) {
      console.log('⚠️ Coluna error_message já existe');
    } else {
      console.error('❌ Erro ao adicionar coluna error_message:', error.message);
    }
  }

  try {
    // Criar índice para wa_message_id para melhor performance
    await dbUtils.run(`
      CREATE INDEX IF NOT EXISTS idx_messages_wa_message_id ON messages(wa_message_id)
    `);
    console.log('✅ Índice para wa_message_id criado');
  } catch (error) {
    console.error('❌ Erro ao criar índice:', error.message);
  }

  try {
    // Criar índice para ack para consultas de status
    await dbUtils.run(`
      CREATE INDEX IF NOT EXISTS idx_messages_ack ON messages(ack)
    `);
    console.log('✅ Índice para ack criado');
  } catch (error) {
    console.error('❌ Erro ao criar índice:', error.message);
  }

  console.log('🎉 Colunas de status de mensagem adicionadas com sucesso!');
}

// Executar se chamado diretamente
if (require.main === module) {
  addMessageStatusColumns()
    .then(() => {
      console.log('✅ Script executado com sucesso');
      process.exit(0);
    })
    .catch((error) => {
      console.error('❌ Erro ao executar script:', error);
      process.exit(1);
    });
}

module.exports = { addMessageStatusColumns };


