const { dbUtils } = require('../database/database');

class Conversation {
  constructor(data) {
    this.id = data.id;
    this.user_id = data.user_id;
    this.contact_number = data.contact_number;
    this.contact_name = data.contact_name;
    this.conversation_type = data.conversation_type || 'individual';
    this.group_id = data.group_id;
    this.last_message = data.last_message;
    this.last_message_time = data.last_message_time;
    this.unread_count = data.unread_count;
    this.pinned = data.pinned || false;
    this.labels = data.labels ? JSON.parse(data.labels) : [];
    this.marked_unread = data.marked_unread || false;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  // Criar nova conversa
  static async create(conversationData) {
    const { user_id, contact_number, contact_name, conversation_type = 'individual', group_id } = conversationData;
    
    // Verificar se conversa já existe (por número globalmente)
    let existing;
    if (conversation_type === 'group') {
      existing = await dbUtils.get(
        'SELECT id FROM conversations WHERE group_id = ?',
        [group_id]
      );
    } else {
      existing = await dbUtils.get(
        'SELECT id FROM conversations WHERE contact_number = ?',
        [contact_number]
      );
    }
    
    if (existing) {
      return await Conversation.findById(existing.id);
    }

    const result = await dbUtils.run(
      `INSERT INTO conversations (user_id, contact_number, contact_name, conversation_type, group_id) 
       VALUES (?, ?, ?, ?, ?)`,
      [user_id, contact_number, contact_name, conversation_type, group_id]
    );

    return await Conversation.findById(result.id);
  }

  // Buscar conversa por ID
  static async findById(id) {
    const conversation = await dbUtils.get('SELECT * FROM conversations WHERE id = ?', [id]);
    return conversation ? new Conversation(conversation) : null;
  }

  // Buscar todas as conversas
  static async findAll(limit = 50, offset = 0) {
    const conversations = await dbUtils.all(
      `SELECT c.*, 
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.is_from_user = 0 AND m.is_read = 0) as real_unread_count
       FROM conversations c
       ORDER BY c.last_message_time DESC, c.created_at DESC 
       LIMIT ? OFFSET ?`,
      [limit, offset]
    );
    return conversations.map(conv => {
      // Usar contagem real de mensagens não lidas
      conv.unread_count = conv.real_unread_count || 0;
      return new Conversation(conv);
    });
  }

  // Buscar conversa por usuário e contato
  static async findByUserAndContact(user_id, contact_number) {
    const conversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE user_id = ? AND contact_number = ?',
      [user_id, contact_number]
    );
    return conversation ? new Conversation(conversation) : null;
  }

  // Buscar conversa por usuário e grupo
  static async findByUserAndGroup(user_id, group_id) {
    const conversation = await dbUtils.get(
      'SELECT * FROM conversations WHERE user_id = ? AND group_id = ?',
      [user_id, group_id]
    );
    return conversation ? new Conversation(conversation) : null;
  }

  // Listar conversas de um usuário
  static async findByUserId(user_id, limit = 50, offset = 0) {
    const conversations = await dbUtils.all(
      `SELECT c.*, 
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.is_from_user = 0 AND m.is_read = 0) as real_unread_count
       FROM conversations c
       WHERE c.user_id = ? 
       ORDER BY c.last_message_time DESC, c.updated_at DESC 
       LIMIT ? OFFSET ?`,
      [user_id, limit, offset]
    );
    return conversations.map(conv => {
      // Usar contagem real de mensagens não lidas
      conv.unread_count = conv.real_unread_count || 0;
      return new Conversation(conv);
    });
  }

  // Atualizar última mensagem
  async updateLastMessage(message, timestamp, isFromUser = false) {
    await dbUtils.run(
      `UPDATE conversations 
       SET last_message = ?, last_message_time = ?, updated_at = CURRENT_TIMESTAMP,
           unread_count = CASE WHEN ? = 0 THEN unread_count + 1 ELSE unread_count END
       WHERE id = ?`,
      [message, timestamp, isFromUser ? 1 : 0, this.id]
    );

    return await Conversation.findById(this.id);
  }

  // Marcar mensagens como lidas
  async markAsRead() {
    await dbUtils.run(
      'UPDATE conversations SET unread_count = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [this.id]
    );
    return await Conversation.findById(this.id);
  }

  // Atualizar nome do contato
  async updateContactName(contact_name) {
    await dbUtils.run(
      'UPDATE conversations SET contact_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [contact_name, this.id]
    );
    return await Conversation.findById(this.id);
  }

  // Deletar conversa
  async delete() {
    // Primeiro deletar todas as mensagens da conversa
    await dbUtils.run('DELETE FROM messages WHERE conversation_id = ?', [this.id]);
    
    // Depois deletar a conversa
    await dbUtils.run('DELETE FROM conversations WHERE id = ?', [this.id]);
    
    return true;
  }

  // Buscar conversas com mensagens não lidas
  static async findUnreadByUserId(user_id) {
    const conversations = await dbUtils.all(
      'SELECT * FROM conversations WHERE user_id = ? AND unread_count > 0 ORDER BY last_message_time DESC',
      [user_id]
    );
    return conversations.map(conv => new Conversation(conv));
  }

  // Contar total de conversas do usuário
  static async countByUserId(user_id) {
    const result = await dbUtils.get(
      'SELECT COUNT(*) as total FROM conversations WHERE user_id = ?',
      [user_id]
    );
    return result.total;
  }

  // Buscar conversas por nome do contato
  static async searchByContactName(user_id, searchTerm) {
    const conversations = await dbUtils.all(
      `SELECT * FROM conversations 
       WHERE user_id = ? AND (contact_name LIKE ? OR contact_number LIKE ?)
       ORDER BY last_message_time DESC`,
      [user_id, `%${searchTerm}%`, `%${searchTerm}%`]
    );
    return conversations.map(conv => new Conversation(conv));
  }

  toJSON() {
    return {
      id: this.id,
      user_id: this.user_id,
      contact_number: this.contact_number,
      contact_name: this.contact_name,
      conversation_type: this.conversation_type,
      group_id: this.group_id,
      last_message: this.last_message,
      last_message_time: this.last_message_time,
      unread_count: this.unread_count,
      pinned: this.pinned || false,
      labels: this.labels || [],
      marked_unread: this.marked_unread || false,
      created_at: this.created_at,
      updated_at: this.updated_at
    };
  }
}

module.exports = Conversation;
