const { dbUtils } = require('../database/database');

class Message {
  constructor(data) {
    this.id = data.id;
    this.conversation_id = data.conversation_id;
    this.user_id = data.user_id;
    this.message_id = data.message_id;
    this.content = data.content;
    this.message_type = data.message_type;
    this.is_from_user = data.is_from_user;
    this.sender_name = data.sender_name;
    this.sender_number = data.sender_number;
    this.timestamp = data.timestamp;
    this.status = data.status;
    // Novos campos para status de ACK
    this.ack = data.ack || 0;
    this.wa_message_id = data.wa_message_id;
    this.error_message = data.error_message;
    this.media_url = data.media_url;
    this.media_filename = data.media_filename;
    this.media_size = data.media_size;
    this.media_mime_type = data.media_mime_type;
    this.media_width = data.media_width;
    this.media_height = data.media_height;
    this.media_duration_sec = data.media_duration_sec;
    this.media_thumbnail_url = data.media_thumbnail_url;
    this.media_poster_url = data.media_poster_url;
    this.reply_to_message_id = data.reply_to_message_id;
    this.is_read = data.is_read;
    this.created_at = data.created_at;
  }

  // Criar nova mensagem
  static async create(messageData) {
    const {
      conversation_id,
      user_id,
      message_id,
      content,
      message_type = 'text',
      is_from_user,
      sender_name,
      sender_number,
      timestamp,
      status = 'sent',
      // Novos campos para status
      ack = 0,
      wa_message_id,
      error_message,
      media_url,
      media_filename,
      media_size,
      media_mime_type,
      media_width,
      media_height,
      media_duration_sec,
      media_thumbnail_url,
      media_poster_url,
      reply_to_message_id
    } = messageData;

    const result = await dbUtils.run(
      `INSERT INTO messages 
       (conversation_id, user_id, message_id, content, message_type, is_from_user, sender_name, sender_number, timestamp, status, ack, wa_message_id, error_message, media_url, media_filename, media_size, media_mime_type, media_width, media_height, media_duration_sec, media_thumbnail_url, media_poster_url, reply_to_message_id, is_read) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [conversation_id, user_id, message_id, content, message_type, is_from_user, sender_name, sender_number, timestamp, status, ack, wa_message_id, error_message, media_url, media_filename, media_size, media_mime_type, media_width, media_height, media_duration_sec, media_thumbnail_url, media_poster_url, reply_to_message_id, is_from_user ? 1 : 0]
    );

    return await Message.findById(result.id);
  }

  // Buscar mensagem por ID
  static async findById(id) {
    const message = await dbUtils.get('SELECT * FROM messages WHERE id = ?', [id]);
    return message ? new Message(message) : null;
  }

  // Buscar mensagem por message_id do WhatsApp
  static async findByMessageId(message_id) {
    const message = await dbUtils.get('SELECT * FROM messages WHERE message_id = ?', [message_id]);
    return message ? new Message(message) : null;
  }

  // Listar mensagens de uma conversa
  static async findByConversationId(conversation_id, limit = 50, offset = 0) {
    const messages = await dbUtils.all(
      `SELECT * FROM messages 
       WHERE conversation_id = ? 
       ORDER BY timestamp ASC 
       LIMIT ? OFFSET ?`,
      [conversation_id, limit, offset]
    );
    return messages.map(msg => new Message(msg));
  }

  // Listar mensagens de um usuário
  static async findByUserId(user_id, limit = 100, offset = 0) {
    const messages = await dbUtils.all(
      `SELECT * FROM messages 
       WHERE user_id = ? 
       ORDER BY timestamp DESC 
       LIMIT ? OFFSET ?`,
      [user_id, limit, offset]
    );
    return messages.map(msg => new Message(msg));
  }

  // Buscar mensagens não lidas de um usuário
  static async findUnreadByUserId(user_id) {
    const messages = await dbUtils.all(
      `SELECT m.* FROM messages m
       JOIN conversations c ON m.conversation_id = c.id
       WHERE c.user_id = ? AND m.is_from_user = 0 AND m.status = 'sent'
       ORDER BY m.timestamp DESC`,
      [user_id]
    );
    return messages.map(msg => new Message(msg));
  }

  // Atualizar status da mensagem
  async updateStatus(status) {
    await dbUtils.run(
      'UPDATE messages SET status = ? WHERE id = ?',
      [status, this.id]
    );
    return await Message.findById(this.id);
  }

  // Atualizar status e ACK da mensagem
  async updateStatusAndAck(status, ack, wa_message_id = null, error_message = null) {
    await dbUtils.run(
      'UPDATE messages SET status = ?, ack = ?, wa_message_id = ?, error_message = ? WHERE id = ?',
      [status, ack, wa_message_id, error_message, this.id]
    );
    return await Message.findById(this.id);
  }

  // Buscar mensagem por wa_message_id
  static async findByWaMessageId(wa_message_id) {
    const message = await dbUtils.get('SELECT * FROM messages WHERE wa_message_id = ?', [wa_message_id]);
    return message ? new Message(message) : null;
  }

  // Buscar mensagens por tipo
  static async findByType(message_type, user_id = null, limit = 50) {
    let sql = 'SELECT * FROM messages WHERE message_type = ?';
    const params = [message_type];

    if (user_id) {
      sql += ' AND user_id = ?';
      params.push(user_id);
    }

    sql += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(limit);

    const messages = await dbUtils.all(sql, params);
    return messages.map(msg => new Message(msg));
  }

  // Buscar mensagens por período
  static async findByDateRange(user_id, start_date, end_date) {
    const messages = await dbUtils.all(
      `SELECT * FROM messages 
       WHERE user_id = ? AND timestamp BETWEEN ? AND ?
       ORDER BY timestamp ASC`,
      [user_id, start_date, end_date]
    );
    return messages.map(msg => new Message(msg));
  }

  // Buscar mensagens por conteúdo
  static async searchByContent(user_id, searchTerm, limit = 50) {
    const messages = await dbUtils.all(
      `SELECT * FROM messages 
       WHERE user_id = ? AND content LIKE ?
       ORDER BY timestamp DESC 
       LIMIT ?`,
      [user_id, `%${searchTerm}%`, limit]
    );
    return messages.map(msg => new Message(msg));
  }

  // Contar mensagens de uma conversa
  static async countByConversationId(conversation_id) {
    const result = await dbUtils.get(
      'SELECT COUNT(*) as total FROM messages WHERE conversation_id = ?',
      [conversation_id]
    );
    return result.total;
  }

  // Contar mensagens de um usuário
  static async countByUserId(user_id) {
    const result = await dbUtils.get(
      'SELECT COUNT(*) as total FROM messages WHERE user_id = ?',
      [user_id]
    );
    return result.total;
  }

  // Deletar mensagem
  async delete() {
    await dbUtils.run('DELETE FROM messages WHERE id = ?', [this.id]);
    return true;
  }

  // Deletar mensagens antigas (para limpeza)
  static async deleteOldMessages(daysOld = 30) {
    const result = await dbUtils.run(
      'DELETE FROM messages WHERE timestamp < datetime("now", "-" || ? || " days")',
      [daysOld]
    );
    return result.changes;
  }

  toJSON() {
    return {
      id: this.id,
      conversation_id: this.conversation_id,
      user_id: this.user_id,
      message_id: this.message_id,
      content: this.content,
      message_type: this.message_type,
      is_from_user: this.is_from_user,
      sender_name: this.sender_name,
      sender_number: this.sender_number,
      timestamp: this.timestamp,
      status: this.status,
      // Novos campos para status
      ack: this.ack,
      wa_message_id: this.wa_message_id,
      error_message: this.error_message,
      media_url: this.media_url,
      media_filename: this.media_filename,
      media_size: this.media_size,
      media_mime_type: this.media_mime_type,
      media_width: this.media_width,
      media_height: this.media_height,
      media_duration_sec: this.media_duration_sec,
      media_thumbnail_url: this.media_thumbnail_url,
      media_poster_url: this.media_poster_url,
      reply_to_message_id: this.reply_to_message_id,
      is_read: this.is_read,
      created_at: this.created_at
    };
  }
}

module.exports = Message;
