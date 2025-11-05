const { dbUtils } = require('../database/database');
const { v4: uuidv4 } = require('uuid');

class Audit {
  constructor(data) {
    this.id = data.id;
    this.user_id = data.user_id;
    this.tenant_id = data.tenant_id;
    this.action = data.action;
    this.resource = data.resource;
    this.resource_id = data.resource_id;
    this.metadata = data.metadata || {};
    this.ip_address = data.ip_address;
    this.user_agent = data.user_agent;
    this.created_at = data.created_at;
  }

  // Criar novo log de auditoria
  static async create(auditData) {
    const {
      user_id,
      tenant_id,
      action,
      resource,
      resource_id,
      metadata = {},
      ip_address,
      user_agent
    } = auditData;

    const id = uuidv4();
    const result = await dbUtils.run(
      `INSERT INTO audits (id, user_id, tenant_id, action, resource, resource_id, metadata, ip_address, user_agent) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, user_id, tenant_id, action, resource, resource_id, JSON.stringify(metadata), ip_address, user_agent]
    );

    return await Audit.findById(id);
  }

  // Buscar log por ID
  static async findById(id) {
    const audit = await dbUtils.get('SELECT * FROM audits WHERE id = ?', [id]);
    return audit ? new Audit(audit) : null;
  }

  // Listar logs de auditoria por tenant
  static async findByTenant(tenant_id, limit = 100, offset = 0) {
    const audits = await dbUtils.all(
      `SELECT a.*, u.username, u.email 
       FROM audits a 
       LEFT JOIN users u ON a.user_id = u.id 
       WHERE a.tenant_id = ? 
       ORDER BY a.created_at DESC 
       LIMIT ? OFFSET ?`,
      [tenant_id, limit, offset]
    );
    return audits.map(audit => new Audit(audit));
  }

  // Listar logs de auditoria por usuário
  static async findByUser(user_id, limit = 100, offset = 0) {
    const audits = await dbUtils.all(
      `SELECT a.*, u.username, u.email 
       FROM audits a 
       LEFT JOIN users u ON a.user_id = u.id 
       WHERE a.user_id = ? 
       ORDER BY a.created_at DESC 
       LIMIT ? OFFSET ?`,
      [user_id, limit, offset]
    );
    return audits.map(audit => new Audit(audit));
  }

  // Buscar logs por ação
  static async findByAction(action, tenant_id = null, limit = 100, offset = 0) {
    let sql = `SELECT a.*, u.username, u.email 
               FROM audits a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.action = ?`;
    const params = [action];

    if (tenant_id) {
      sql += ' AND a.tenant_id = ?';
      params.push(tenant_id);
    }

    sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const audits = await dbUtils.all(sql, params);
    return audits.map(audit => new Audit(audit));
  }

  // Buscar logs por recurso
  static async findByResource(resource, resource_id = null, tenant_id = null, limit = 100, offset = 0) {
    let sql = `SELECT a.*, u.username, u.email 
               FROM audits a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.resource = ?`;
    const params = [resource];

    if (resource_id) {
      sql += ' AND a.resource_id = ?';
      params.push(resource_id);
    }

    if (tenant_id) {
      sql += ' AND a.tenant_id = ?';
      params.push(tenant_id);
    }

    sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const audits = await dbUtils.all(sql, params);
    return audits.map(audit => new Audit(audit));
  }

  // Buscar logs por período
  static async findByDateRange(start_date, end_date, tenant_id = null, limit = 100, offset = 0) {
    let sql = `SELECT a.*, u.username, u.email 
               FROM audits a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.created_at BETWEEN ? AND ?`;
    const params = [start_date, end_date];

    if (tenant_id) {
      sql += ' AND a.tenant_id = ?';
      params.push(tenant_id);
    }

    sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const audits = await dbUtils.all(sql, params);
    return audits.map(audit => new Audit(audit));
  }

  // Buscar logs por IP
  static async findByIP(ip_address, tenant_id = null, limit = 100, offset = 0) {
    let sql = `SELECT a.*, u.username, u.email 
               FROM audits a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.ip_address = ?`;
    const params = [ip_address];

    if (tenant_id) {
      sql += ' AND a.tenant_id = ?';
      params.push(tenant_id);
    }

    sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const audits = await dbUtils.all(sql, params);
    return audits.map(audit => new Audit(audit));
  }

  // Estatísticas de auditoria por tenant
  static async getStatsByTenant(tenant_id, start_date = null, end_date = null) {
    let sql = `SELECT 
                 COUNT(*) as total_actions,
                 COUNT(DISTINCT user_id) as unique_users,
                 COUNT(DISTINCT action) as unique_actions,
                 COUNT(DISTINCT resource) as unique_resources
               FROM audits 
               WHERE tenant_id = ?`;
    const params = [tenant_id];

    if (start_date) {
      sql += ' AND created_at >= ?';
      params.push(start_date);
    }

    if (end_date) {
      sql += ' AND created_at <= ?';
      params.push(end_date);
    }

    const stats = await dbUtils.get(sql, params);
    return stats;
  }

  // Top ações por tenant
  static async getTopActionsByTenant(tenant_id, limit = 10, start_date = null, end_date = null) {
    let sql = `SELECT action, COUNT(*) as count 
               FROM audits 
               WHERE tenant_id = ?`;
    const params = [tenant_id];

    if (start_date) {
      sql += ' AND created_at >= ?';
      params.push(start_date);
    }

    if (end_date) {
      sql += ' AND created_at <= ?';
      params.push(end_date);
    }

    sql += ' GROUP BY action ORDER BY count DESC LIMIT ?';
    params.push(limit);

    const topActions = await dbUtils.all(sql, params);
    return topActions;
  }

  // Top usuários por tenant
  static async getTopUsersByTenant(tenant_id, limit = 10, start_date = null, end_date = null) {
    let sql = `SELECT u.username, u.email, COUNT(a.id) as action_count 
               FROM audits a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.tenant_id = ?`;
    const params = [tenant_id];

    if (start_date) {
      sql += ' AND a.created_at >= ?';
      params.push(start_date);
    }

    if (end_date) {
      sql += ' AND a.created_at <= ?';
      params.push(end_date);
    }

    sql += ' GROUP BY u.id, u.username, u.email ORDER BY action_count DESC LIMIT ?';
    params.push(limit);

    const topUsers = await dbUtils.all(sql, params);
    return topUsers;
  }

  // Limpar logs antigos (manutenção)
  static async cleanupOldLogs(daysOld = 90) {
    const result = await dbUtils.run(
      'DELETE FROM audits WHERE created_at < CURRENT_TIMESTAMP - INTERVAL ? DAY',
      [daysOld]
    );
    return result.changes;
  }

  toJSON() {
    return {
      id: this.id,
      user_id: this.user_id,
      tenant_id: this.tenant_id,
      action: this.action,
      resource: this.resource,
      resource_id: this.resource_id,
      metadata: this.metadata,
      ip_address: this.ip_address,
      user_agent: this.user_agent,
      created_at: this.created_at
    };
  }
}

module.exports = Audit;
