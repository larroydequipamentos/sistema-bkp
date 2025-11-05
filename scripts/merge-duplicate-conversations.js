const { dbUtils } = require('../database/database');

async function mergeDuplicateConversations() {
  console.log('🔄 Iniciando merge de conversas duplicadas...');
  
  try {
    // Buscar conversas individuais duplicadas (mesmo número, usuários diferentes)
    const duplicates = await dbUtils.all(`
      SELECT contact_number, COUNT(*) as count, GROUP_CONCAT(id) as conversation_ids
      FROM conversations 
      WHERE conversation_type = 'individual' 
        AND contact_number IS NOT NULL 
        AND contact_number != ''
      GROUP BY contact_number 
      HAVING COUNT(*) > 1
    `);
    
    console.log(`📊 Encontradas ${duplicates.length} conversas duplicadas`);
    
    for (const duplicate of duplicates) {
      const conversationIds = duplicate.conversation_ids.split(',').map(id => parseInt(id));
      console.log(`🔍 Processando número ${duplicate.contact_number}: conversas ${conversationIds.join(', ')}`);
      
      // Buscar detalhes das conversas
      const conversations = await dbUtils.all(`
        SELECT * FROM conversations WHERE id IN (${conversationIds.map(() => '?').join(',')})
        ORDER BY created_at ASC
      `, conversationIds);
      
      if (conversations.length < 2) continue;
      
      // Manter a conversa mais antiga como principal
      const mainConversation = conversations[0];
      const duplicateConversations = conversations.slice(1);
      
      console.log(`📝 Conversa principal: ID ${mainConversation.id} (${mainConversation.contact_name})`);
      
      // Atualizar nome do contato se a conversa principal não tiver nome
      if (!mainConversation.contact_name || mainConversation.contact_name === mainConversation.contact_number) {
        for (const conv of duplicateConversations) {
          if (conv.contact_name && conv.contact_name !== conv.contact_number) {
            console.log(`📝 Atualizando nome da conversa principal: ${conv.contact_name}`);
            await dbUtils.run(
              'UPDATE conversations SET contact_name = ? WHERE id = ?',
              [conv.contact_name, mainConversation.id]
            );
            break;
          }
        }
      }
      
      // Mover todas as mensagens das conversas duplicadas para a principal
      for (const duplicateConv of duplicateConversations) {
        console.log(`📨 Movendo mensagens da conversa ${duplicateConv.id} para ${mainConversation.id}`);
        
        // Atualizar conversation_id das mensagens
        await dbUtils.run(
          'UPDATE messages SET conversation_id = ? WHERE conversation_id = ?',
          [mainConversation.id, duplicateConv.id]
        );
        
        // Deletar conversa duplicada
        await dbUtils.run('DELETE FROM conversations WHERE id = ?', [duplicateConv.id]);
        console.log(`🗑️ Conversa duplicada ${duplicateConv.id} removida`);
      }
      
      // Atualizar estatísticas da conversa principal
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
      
      console.log(`✅ Conversas mescladas para número ${duplicate.contact_number}`);
    }
    
    console.log('✅ Merge de conversas duplicadas concluído!');
    
  } catch (error) {
    console.error('❌ Erro ao mesclar conversas:', error);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  mergeDuplicateConversations().then(() => {
    console.log('🏁 Script finalizado');
    process.exit(0);
  });
}

module.exports = { mergeDuplicateConversations };

