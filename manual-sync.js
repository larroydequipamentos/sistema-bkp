const { dbUtils } = require('./database/database');
const fs = require('fs');
const path = require('path');

class ManualSyncService {
  constructor() {
    this.isRunning = false;
  }

  // Verificar se há mensagens não sincronizadas
  async checkMissingMessages() {
    try {
      console.log('🔍 Verificando mensagens não sincronizadas...');
      
      // Buscar conversas com mensagens muito antigas (possível problema de sync)
      const oldConversations = await dbUtils.all(`
        SELECT 
          c.id,
          c.contact_name,
          c.contact_number,
          c.last_message_time,
          COUNT(m.id) as total_messages,
          MAX(m.timestamp) as latest_message_time
        FROM conversations c
        LEFT JOIN messages m ON c.id = m.conversation_id
        WHERE c.last_message_time < datetime('now', '-1 day')
        GROUP BY c.id
        HAVING total_messages > 0
        ORDER BY c.last_message_time DESC
        LIMIT 20
      `);
      
      console.log(`📊 Conversas com mensagens antigas: ${oldConversations.length}`);
      
      oldConversations.forEach(conv => {
        const lastTime = conv.last_message_time ? new Date(conv.last_message_time).toLocaleString('pt-BR') : 'N/A';
        const latestTime = conv.latest_message_time ? new Date(conv.latest_message_time).toLocaleString('pt-BR') : 'N/A';
        
        console.log(`  📱 ${conv.contact_name || conv.contact_number || conv.id}`);
        console.log(`     Última atividade: ${lastTime}`);
        console.log(`     Mensagem mais recente: ${latestTime}`);
        console.log(`     Total de mensagens: ${conv.total_messages}`);
        console.log('');
      });
      
      return oldConversations;
      
    } catch (error) {
      console.error('❌ Erro ao verificar mensagens:', error);
      return [];
    }
  }

  // Sincronizar mensagens de um período específico
  async syncDateRange(startDate, endDate) {
    try {
      console.log(`🔄 Sincronizando mensagens de ${startDate.toISOString()} até ${endDate.toISOString()}...`);
      
      // Buscar mensagens no período
      const messages = await dbUtils.all(`
        SELECT 
          m.*,
          c.contact_name,
          c.contact_number
        FROM messages m
        LEFT JOIN conversations c ON m.conversation_id = c.id
        WHERE m.timestamp BETWEEN ? AND ?
        ORDER BY m.timestamp ASC
      `, [startDate.getTime(), endDate.getTime()]);
      
      console.log(`📊 Mensagens encontradas no período: ${messages.length}`);
      
      // Agrupar por conversa
      const conversations = {};
      messages.forEach(msg => {
        if (!conversations[msg.conversation_id]) {
          conversations[msg.conversation_id] = {
            conversation: {
              id: msg.conversation_id,
              contact_name: msg.contact_name,
              contact_number: msg.contact_number
            },
            messages: []
          };
        }
        conversations[msg.conversation_id].messages.push(msg);
      });
      
      console.log(`📱 Conversas com mensagens no período: ${Object.keys(conversations).length}`);
      
      // Atualizar última mensagem de cada conversa
      for (const [convId, data] of Object.entries(conversations)) {
        const lastMessage = data.messages[data.messages.length - 1];
        
        await dbUtils.run(`
          UPDATE conversations
          SET 
            last_message = ?,
            last_message_time = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `, [
          lastMessage.content,
          new Date(lastMessage.timestamp).toISOString(),
          convId
        ]);
      }
      
      console.log('✅ Sincronização de período concluída');
      
      return {
        totalMessages: messages.length,
        totalConversations: Object.keys(conversations).length,
        period: {
          start: startDate.toISOString(),
          end: endDate.toISOString()
        }
      };
      
    } catch (error) {
      console.error('❌ Erro ao sincronizar período:', error);
      throw error;
    }
  }

  // Verificar integridade dos dados
  async checkDataIntegrity() {
    try {
      console.log('🔍 Verificando integridade dos dados...');
      
      // Verificar conversas sem mensagens
      const emptyConversations = await dbUtils.all(`
        SELECT c.id, c.contact_name, c.contact_number
        FROM conversations c
        LEFT JOIN messages m ON c.id = m.conversation_id
        WHERE m.id IS NULL
      `);
      
      // Verificar mensagens órfãs
      const orphanMessages = await dbUtils.all(`
        SELECT m.id, m.conversation_id, m.content
        FROM messages m
        LEFT JOIN conversations c ON m.conversation_id = c.id
        WHERE c.id IS NULL
        LIMIT 10
      `);
      
      // Verificar contadores de mensagens não lidas
      const unreadIssues = await dbUtils.all(`
        SELECT 
          c.id,
          c.contact_name,
          c.unread_count as stored_count,
          COUNT(CASE WHEN m.is_from_user = 0 AND m.is_read = 0 THEN 1 END) as actual_count
        FROM conversations c
        LEFT JOIN messages m ON c.id = m.conversation_id
        GROUP BY c.id
        HAVING stored_count != actual_count AND actual_count > 0
      `);
      
      console.log(`📊 Relatório de integridade:`);
      console.log(`  - Conversas vazias: ${emptyConversations.length}`);
      console.log(`  - Mensagens órfãs: ${orphanMessages.length}`);
      console.log(`  - Contadores incorretos: ${unreadIssues.length}`);
      
      if (emptyConversations.length > 0) {
        console.log('\n⚠️ Conversas vazias:');
        emptyConversations.forEach(conv => {
          console.log(`  - ${conv.contact_name || conv.contact_number || conv.id} (ID: ${conv.id})`);
        });
      }
      
      if (orphanMessages.length > 0) {
        console.log('\n⚠️ Mensagens órfãs:');
        orphanMessages.forEach(msg => {
          console.log(`  - Mensagem ${msg.id}: "${msg.content?.substring(0, 50)}..." (conversa ${msg.conversation_id})`);
        });
      }
      
      if (unreadIssues.length > 0) {
        console.log('\n⚠️ Contadores incorretos:');
        unreadIssues.forEach(conv => {
          console.log(`  - ${conv.contact_name || conv.id}: armazenado=${conv.stored_count}, real=${conv.actual_count}`);
        });
      }
      
      return {
        emptyConversations: emptyConversations.length,
        orphanMessages: orphanMessages.length,
        unreadIssues: unreadIssues.length
      };
      
    } catch (error) {
      console.error('❌ Erro ao verificar integridade:', error);
      throw error;
    }
  }

  // Corrigir contadores de mensagens não lidas
  async fixUnreadCounters() {
    try {
      console.log('🔧 Corrigindo contadores de mensagens não lidas...');
      
      const conversations = await dbUtils.all(`
        SELECT c.id, c.contact_name, c.contact_number
        FROM conversations c
      `);
      
      let fixed = 0;
      
      for (const conv of conversations) {
        const unreadCount = await dbUtils.get(`
          SELECT COUNT(*) as count
          FROM messages
          WHERE conversation_id = ? AND is_from_user = 0 AND is_read = 0
        `, [conv.id]);
        
        await dbUtils.run(`
          UPDATE conversations
          SET unread_count = ?
          WHERE id = ?
        `, [unreadCount.count, conv.id]);
        
        if (unreadCount.count > 0) {
          fixed++;
        }
      }
      
      console.log(`✅ Contadores corrigidos para ${fixed} conversas`);
      
    } catch (error) {
      console.error('❌ Erro ao corrigir contadores:', error);
      throw error;
    }
  }
}

// Função principal
async function main() {
  const command = process.argv[2];
  const syncService = new ManualSyncService();
  
  console.log('🔧 Sincronização Manual WhatsApp');
  console.log('================================');
  
  try {
    switch (command) {
      case 'check':
        await syncService.checkMissingMessages();
        break;
        
      case 'integrity':
        await syncService.checkDataIntegrity();
        break;
        
      case 'fix-counters':
        await syncService.fixUnreadCounters();
        break;
        
      case 'sync-week':
        const endDate = new Date();
        const startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);
        await syncService.syncDateRange(startDate, endDate);
        break;
        
      case 'sync-month':
        const endDate2 = new Date();
        const startDate2 = new Date(endDate2.getTime() - 30 * 24 * 60 * 60 * 1000);
        await syncService.syncDateRange(startDate2, endDate2);
        break;
        
      default:
        console.log('Comandos disponíveis:');
        console.log('  node manual-sync.js check        - Verificar mensagens não sincronizadas');
        console.log('  node manual-sync.js integrity    - Verificar integridade dos dados');
        console.log('  node manual-sync.js fix-counters - Corrigir contadores de não lidas');
        console.log('  node manual-sync.js sync-week    - Sincronizar última semana');
        console.log('  node manual-sync.js sync-month   - Sincronizar último mês');
        break;
    }
    
  } catch (error) {
    console.error('❌ Erro na execução:', error.message);
  }
  
  process.exit(0);
}

main();
