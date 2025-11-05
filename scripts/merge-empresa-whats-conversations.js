const { dbUtils } = require('../database/database');

async function mergeEmpresaWhatsConversations() {
  console.log('🔄 Mesclando conversas da Empresa Whats...');
  
  try {
    // Conversa principal (mais antiga, com nome)
    const mainConversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE id = 94'
    );
    
    // Conversa duplicada (mais nova, com @c.us)
    const duplicateConversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE id = 280'
    );
    
    if (!mainConversation || !duplicateConversation) {
      console.log('❌ Conversas não encontradas');
      return;
    }
    
    console.log(`📝 Conversa principal: ID ${mainConversation.id} - ${mainConversation.contact_name}`);
    console.log(`📝 Conversa duplicada: ID ${duplicateConversation.id} - ${duplicateConversation.contact_name}`);
    
    // Mover mensagens da conversa duplicada para a principal
    console.log('📨 Movendo mensagens...');
    const result = await dbUtils.run(
      'UPDATE messages SET conversation_id = ? WHERE conversation_id = ?',
      [mainConversation.id, duplicateConversation.id]
    );
    
    console.log(`✅ ${result.changes} mensagens movidas`);
    
    // Deletar conversa duplicada
    console.log('🗑️ Removendo conversa duplicada...');
    await dbUtils.run('DELETE FROM conversations WHERE id = ?', [duplicateConversation.id]);
    
    // Atualizar estatísticas da conversa principal
    console.log('📊 Atualizando estatísticas...');
    await dbUtils.run(`
      UPDATE conversations SET 
        updated_at = CURRENT_TIMESTAMP,
        last_message = (
          SELECT content FROM messages 
          WHERE conversation_id = ? 
          ORDER BY timestamp DESC 
          LIMIT 1
        ),
        last_message_time = (
          SELECT timestamp FROM messages 
          WHERE conversation_id = ? 
          ORDER BY timestamp DESC 
          LIMIT 1
        )
      WHERE id = ?
    `, [mainConversation.id, mainConversation.id, mainConversation.id]);
    
    console.log('✅ Conversas mescladas com sucesso!');
    
    // Verificar resultado
    const finalConversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE id = 94'
    );
    
    const messageCount = await dbUtils.get(
      'SELECT COUNT(*) as count FROM messages WHERE conversation_id = 94'
    );
    
    console.log(`📊 Resultado final:`);
    console.log(`  - Conversa: ${finalConversation.contact_name} (${finalConversation.contact_number})`);
    console.log(`  - Mensagens: ${messageCount.count}`);
    console.log(`  - Última atualização: ${finalConversation.updated_at}`);
    
  } catch (error) {
    console.error('❌ Erro ao mesclar conversas:', error);
  }
}

mergeEmpresaWhatsConversations().then(() => {
  console.log('🏁 Script finalizado');
  process.exit(0);
});

