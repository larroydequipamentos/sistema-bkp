const bcrypt = require('bcryptjs');
const { dbUtils } = require('../database/database');

class User {
  constructor(data) {
    this.id = data.id;
    this.username = data.username;
    this.email = data.email;
    this.password_hash = data.password_hash;
    this.phone_number = data.phone_number;
    this.role = data.role || 'agente';
    this.is_active = data.is_active;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  // Criar novo usuário
  static async create(userData) {
    const { username, email, password, phone_number, role = 'agente' } = userData;
    
    // Verificar se usuário já existe
    const existingUser = await dbUtils.get(
      'SELECT id FROM users WHERE username = ? OR email = ?',
      [username, email]
    );
    
    if (existingUser) {
      throw new Error('Usuário ou email já existe');
    }

    // Hash da senha
    const saltRounds = 10;
    const password_hash = await bcrypt.hash(password, saltRounds);

    // Inserir usuário
    const result = await dbUtils.run(
      `INSERT INTO users (username, email, password_hash, phone_number, role) 
       VALUES (?, ?, ?, ?, ?)`,
      [username, email, password_hash, phone_number, role]
    );

    return await User.findById(result.id);
  }

  // Buscar usuário por ID
  static async findById(id) {
    const user = await dbUtils.get('SELECT * FROM users WHERE id = ?', [id]);
    return user ? new User(user) : null;
  }

  // Buscar usuário por username
  static async findByUsername(username) {
    const user = await dbUtils.get('SELECT * FROM users WHERE username = ?', [username]);
    return user ? new User(user) : null;
  }

  // Buscar usuário por email
  static async findByEmail(email) {
    const user = await dbUtils.get('SELECT * FROM users WHERE email = ?', [email]);
    return user ? new User(user) : null;
  }

  // Autenticar usuário
  static async authenticate(username, password) {
    const user = await dbUtils.get(
      'SELECT * FROM users WHERE (username = ? OR email = ?) AND is_active = 1',
      [username, username]
    );

    if (!user) {
      throw new Error('Usuário não encontrado');
    }

    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      throw new Error('Senha incorreta');
    }

    return new User(user);
  }

  // Atualizar usuário
  async update(updateData) {
    const allowedFields = ['username', 'email', 'phone_number', 'role'];
    const updates = [];
    const values = [];

    // Verificar se username já existe (exceto para o próprio usuário)
    if (updateData.username && updateData.username !== this.username) {
      const existingUser = await dbUtils.get(
        'SELECT id FROM users WHERE username = ? AND id != ?',
        [updateData.username, this.id]
      );
      
      if (existingUser) {
        throw new Error('Username já existe');
      }
    }

    // Verificar se email já existe (exceto para o próprio usuário)
    if (updateData.email && updateData.email !== this.email) {
      const existingUser = await dbUtils.get(
        'SELECT id FROM users WHERE email = ? AND id != ?',
        [updateData.email, this.id]
      );
      
      if (existingUser) {
        throw new Error('Email já existe');
      }
    }

    for (const [key, value] of Object.entries(updateData)) {
      if (allowedFields.includes(key) && value !== undefined) {
        updates.push(`${key} = ?`);
        values.push(value);
      }
    }

    if (updates.length === 0) {
      return this;
    }

    values.push(this.id);
    await dbUtils.run(
      `UPDATE users SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      values
    );

    return await User.findById(this.id);
  }

  // Alterar senha
  async changePassword(newPassword) {
    const saltRounds = 10;
    const password_hash = await bcrypt.hash(newPassword, saltRounds);
    
    await dbUtils.run(
      'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [password_hash, this.id]
    );

    return await User.findById(this.id);
  }

  // Desativar usuário
  async deactivate() {
    await dbUtils.run(
      'UPDATE users SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [this.id]
    );
    return await User.findById(this.id);
  }

  // Listar todos os usuários ativos
  static async findAllActive() {
    const users = await dbUtils.all('SELECT * FROM users WHERE is_active = 1 ORDER BY created_at DESC');
    return users.map(user => new User(user));
  }

  // Obter dados públicos do usuário (sem senha)
  toPublicJSON() {
    return {
      id: this.id,
      username: this.username,
      email: this.email,
      phone_number: this.phone_number,
      role: this.role,
      is_active: this.is_active,
      created_at: this.created_at,
      updated_at: this.updated_at
    };
  }

  // Obter dados completos do usuário
  toJSON() {
    return {
      id: this.id,
      username: this.username,
      email: this.email,
      phone_number: this.phone_number,
      role: this.role,
      is_active: this.is_active,
      created_at: this.created_at,
      updated_at: this.updated_at
    };
  }
}

module.exports = User;

