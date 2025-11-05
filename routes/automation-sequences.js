const express = require('express');
const router = express.Router();
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const { db, dbUtils } = require('../database/database');

// ===== ROTAS PARA AUTOMATION SEQUENCES =====

// GET /api/automation-sequences - Listar todas as sequências de automação
router.get('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📋 API: Carregando sequências de automação para usuário:', req.user.username);
    
    const sequences = await dbUtils.all(`
      SELECT 
        s.*,
        (SELECT COUNT(*) FROM automation_sequence_steps WHERE sequence_id = s.id AND ativo = 1) as total_steps
      FROM automation_sequences s 
      WHERE s.ativo = 1
      ORDER BY s.categoria, s.nome
    `);
    
    console.log(`✅ Encontradas ${sequences.length} sequências de automação`);
    
    res.json({
      success: true,
      sequences: sequences
    });
  } catch (error) {
    console.error('❌ Erro ao carregar sequências de automação:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// GET /api/automation-sequences/:id - Buscar sequência específica com seus passos
router.get('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('🔍 API: Buscando sequência de automação:', sequenceId);
    
    // Buscar sequência
    const sequence = await dbUtils.get('SELECT * FROM automation_sequences WHERE id = ?', [sequenceId]);
    
    if (!sequence) {
      return res.status(404).json({
        success: false,
        message: 'Sequência de automação não encontrada'
      });
    }
    
    // Buscar passos da sequência
    const steps = await dbUtils.all(`
      SELECT 
        step.*,
        flow.categoria as flow_categoria,
        flow.secao as flow_secao
      FROM automation_sequence_steps step
      LEFT JOIN flows flow ON step.flow_id = flow.id
      WHERE step.sequence_id = ?
      ORDER BY step.step_order
    `, [sequenceId]);
    
    console.log(`✅ Sequência encontrada com ${steps.length} passos`);
    
    res.json({
      success: true,
      data: {
        ...sequence,
        steps: steps
      }
    });
  } catch (error) {
    console.error('❌ Erro ao buscar sequência de automação:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// POST /api/automation-sequences - Criar nova sequência de automação
router.post('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 POST /api/automation-sequences chamado');
  try {
    console.log('📝 API: Criando nova sequência de automação para usuário:', req.user.username);
    console.log('📋 Dados recebidos:', JSON.stringify(req.body, null, 2));
    
    const { nome, descricao, categoria, ativo = 1, steps = [] } = req.body;
    
    // Validações
    if (!nome || !categoria) {
      return res.status(400).json({
        success: false,
        message: 'Nome e categoria são obrigatórios'
      });
    }
    
    if (steps.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Pelo menos um passo é obrigatório'
      });
    }
    
    // Inserir sequência
    const result = await dbUtils.run(`
      INSERT INTO automation_sequences (nome, descricao, categoria, ativo, created_at, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `, [nome, descricao, categoria, ativo]);
    
    const sequenceId = result.id;
    console.log('✅ Sequência criada com ID:', sequenceId);
    
    // Verificar se o ID foi gerado corretamente
    if (!sequenceId) {
      throw new Error('Falha ao obter ID da sequência criada');
    }
    
    // Inserir passos
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      
      await dbUtils.run(`
        INSERT INTO automation_sequence_steps (
          sequence_id, step_order, flow_id, mensagem_numero,
          intervalo_minutos, intervalo_horas, intervalo_dias, ativo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        sequenceId, 
        i + 1, 
        parseInt(step.flow_id), // Converter para número
        step.mensagem_numero || 1,
        step.intervalo_minutos || 0, 
        step.intervalo_horas || 0, 
        step.intervalo_dias || 0, 
        1
      ]);
    }
    
    console.log(`✅ Sequência "${nome}" criada com ${steps.length} passos`);
    
    res.json({
      success: true,
      message: 'Sequência de automação criada com sucesso',
      data: { id: sequenceId }
    });
  } catch (error) {
    console.error('❌ Erro ao criar sequência de automação:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// PUT /api/automation-sequences/:id/toggle - Ativar/Desativar sequência (DEVE vir ANTES de /:id)
router.put('/:id/toggle', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('🔄 API: Alternando status da sequência:', sequenceId);
    
    // Buscar status atual
    const sequence = await dbUtils.get('SELECT ativo FROM automation_sequences WHERE id = ?', [sequenceId]);
    
    if (!sequence) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    const newStatus = sequence.ativo ? 0 : 1;
    
    await dbUtils.run('UPDATE automation_sequences SET ativo = ? WHERE id = ?', [newStatus, sequenceId]);
    
    console.log(`✅ Sequência ${newStatus ? 'ativada' : 'desativada'}`);
    
    res.json({
      success: true,
      message: `Sequência ${newStatus ? 'ativada' : 'desativada'} com sucesso`,
      data: { id: sequenceId, ativo: newStatus }
    });
    
  } catch (error) {
    console.error('❌ Erro ao alternar status da sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// PUT /api/automation-sequences/:id - Atualizar sequência de automação
router.put('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('📝 API: Atualizando sequência de automação:', sequenceId);
    
    const { nome, descricao, categoria, ativo = 1, steps = [] } = req.body;
    
    // Validações
    if (!nome || !categoria) {
      return res.status(400).json({
        success: false,
        message: 'Nome e categoria são obrigatórios'
      });
    }
    
    // Verificar se a sequência existe
    const existingSequence = await dbUtils.get('SELECT * FROM automation_sequences WHERE id = ?', [sequenceId]);
    if (!existingSequence) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    // Atualizar sequência principal
    await dbUtils.run(`
      UPDATE automation_sequences 
      SET nome = ?, descricao = ?, categoria = ?, ativo = ?, updated_at = datetime('now')
      WHERE id = ?
    `, [nome, descricao, categoria, ativo, sequenceId]);
    
    // Remover passos antigos
    await dbUtils.run('DELETE FROM automation_sequence_steps WHERE sequence_id = ?', [sequenceId]);
    
    // Inserir novos passos
    for (const step of steps) {
      await dbUtils.run(`
        INSERT INTO automation_sequence_steps (
          sequence_id, step_order, flow_id, mensagem_numero, 
          intervalo_dias, intervalo_horas, intervalo_minutos
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [
        sequenceId,
        step.step_order,
        parseInt(step.flow_id),
        step.mensagem_numero || 1,
        step.intervalo_dias || 0,
        step.intervalo_horas || 0,
        step.intervalo_minutos || 0
      ]);
    }
    
    console.log('✅ Sequência atualizada:', nome, 'com', steps.length, 'passos');
    
    res.json({
      success: true,
      message: 'Sequência atualizada com sucesso',
      data: { id: sequenceId, nome, steps: steps.length }
    });
    
  } catch (error) {
    console.error('❌ Erro ao atualizar sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// DELETE /api/automation-sequences/:id - Excluir sequência
router.delete('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('🗑️ API: Excluindo sequência de automação:', sequenceId);
    
    // Verificar se existe
    const sequence = await dbUtils.get('SELECT nome FROM automation_sequences WHERE id = ?', [sequenceId]);
    
    if (!sequence) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    // Excluir sequência (CASCADE vai excluir os passos automaticamente)
    await dbUtils.run('DELETE FROM automation_sequences WHERE id = ?', [sequenceId]);
    
    console.log('✅ Sequência excluída:', sequence.nome);
    
    res.json({
      success: true,
      message: 'Sequência excluída com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao excluir sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

module.exports = router;
