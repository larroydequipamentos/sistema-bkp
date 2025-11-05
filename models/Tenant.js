const { dbUtils } = require('../database/database');
const { v4: uuidv4 } = require('uuid');

class Tenant {
  constructor(data) {
    this.id = data.id;
    this.name = data.name;
    this.slug = data.slug;
    this.domain = data.domain;
    this.settings = data.settings || {};
    this.is_active = data.is_active;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  // Criar novo tenant
  static async create(tenantData) {
    const { name, slug, domain, settings = {} } = tenantData;
    
    // Verificar se slug já existe
    const existingTenant = await dbUtils.get(
      'SELECT id FROM tenants WHERE slug = ?',
      [slug]
    );
    
    if (existingTenant) {
      throw new Error('Slug do tenant já existe');
    }

    // Verificar se domain já existe (se fornecido)
    if (domain) {
      const existingDomain = await dbUtils.get(
        'SELECT id FROM tenants WHERE domain = ?',
        [domain]
      );
      
      if (existingDomain) {
        throw new Error('Domínio já está em uso');
      }
    }

    const id = uuidv4();
    const result = await dbUtils.run(
      `INSERT INTO tenants (id, name, slug, domain, settings) 
       VALUES (?, ?, ?, ?, ?)`,
      [id, name, slug, domain, JSON.stringify(settings)]
    );

    return await Tenant.findById(id);
  }

  // Buscar tenant por ID
  static async findById(id) {
    const tenant = await dbUtils.get('SELECT * FROM tenants WHERE id = ?', [id]);
    return tenant ? new Tenant(tenant) : null;
  }

  // Buscar tenant por slug
  static async findBySlug(slug) {
    const tenant = await dbUtils.get('SELECT * FROM tenants WHERE slug = ?', [slug]);
    return tenant ? new Tenant(tenant) : null;
  }

  // Buscar tenant por domínio
  static async findByDomain(domain) {
    const tenant = await dbUtils.get('SELECT * FROM tenants WHERE domain = ?', [domain]);
    return tenant ? new Tenant(tenant) : null;
  }

  // Listar todos os tenants ativos
  static async findAllActive(limit = 50, offset = 0) {
    const tenants = await dbUtils.all(
      'SELECT * FROM tenants WHERE is_active = 1 ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [limit, offset]
    );
    return tenants.map(tenant => new Tenant(tenant));
  }

  // Atualizar tenant
  async update(updateData) {
    const allowedFields = ['name', 'slug', 'domain', 'settings', 'is_active'];
    const updates = [];
    const values = [];

    // Verificar se slug já existe (exceto para o próprio tenant)
    if (updateData.slug && updateData.slug !== this.slug) {
      const existingTenant = await dbUtils.get(
        'SELECT id FROM tenants WHERE slug = ? AND id != ?',
        [updateData.slug, this.id]
      );
      
      if (existingTenant) {
        throw new Error('Slug já existe');
      }
    }

    // Verificar se domain já existe (exceto para o próprio tenant)
    if (updateData.domain && updateData.domain !== this.domain) {
      const existingTenant = await dbUtils.get(
        'SELECT id FROM tenants WHERE domain = ? AND id != ?',
        [updateData.domain, this.id]
      );
      
      if (existingTenant) {
        throw new Error('Domínio já está em uso');
      }
    }

    for (const [key, value] of Object.entries(updateData)) {
      if (allowedFields.includes(key) && value !== undefined) {
        if (key === 'settings') {
          updates.push(`${key} = ?`);
          values.push(JSON.stringify(value));
        } else {
          updates.push(`${key} = ?`);
          values.push(value);
        }
      }
    }

    if (updates.length === 0) {
      return this;
    }

    values.push(this.id);
    await dbUtils.run(
      `UPDATE tenants SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      values
    );

    return await Tenant.findById(this.id);
  }

  // Desativar tenant
  async deactivate() {
    await dbUtils.run(
      'UPDATE tenants SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [this.id]
    );
    return await Tenant.findById(this.id);
  }

  // Ativar tenant
  async activate() {
    await dbUtils.run(
      'UPDATE tenants SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [this.id]
    );
    return await Tenant.findById(this.id);
  }

  // Obter estatísticas do tenant
  async getStats() {
    const stats = await dbUtils.get(`
      SELECT 
        (SELECT COUNT(*) FROM users WHERE tenant_id = ? AND is_active = 1) as users_count,
        (SELECT COUNT(*) FROM instances WHERE tenant_id = ?) as instances_count,
        (SELECT COUNT(*) FROM conversations WHERE tenant_id = ?) as conversations_count,
        (SELECT COUNT(*) FROM messages WHERE tenant_id = ?) as messages_count
    `, [this.id, this.id, this.id, this.id]);

    return stats;
  }

  // Obter usuários do tenant
  async getUsers(limit = 50, offset = 0) {
    const users = await dbUtils.all(
      'SELECT * FROM users WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [this.id, limit, offset]
    );
    return users;
  }

  // Obter instâncias do tenant
  async getInstances() {
    const instances = await dbUtils.all(
      'SELECT * FROM instances WHERE tenant_id = ? ORDER BY created_at DESC',
      [this.id]
    );
    return instances;
  }

  // Verificar se tenant tem permissão para uma feature
  hasFeature(feature) {
    const features = this.settings.features || [];
    return features.includes(feature);
  }

  // Obter configuração específica
  getSetting(key, defaultValue = null) {
    return this.settings[key] || defaultValue;
  }

  // Atualizar configuração específica
  async updateSetting(key, value) {
    const newSettings = { ...this.settings, [key]: value };
    return await this.update({ settings: newSettings });
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      slug: this.slug,
      domain: this.domain,
      settings: this.settings,
      is_active: this.is_active,
      created_at: this.created_at,
      updated_at: this.updated_at
    };
  }
}

module.exports = Tenant;
