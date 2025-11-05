const express = require('express');
const router = express.Router();
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const { db, dbUtils } = require('../database/database');

// ===== ROTAS PARA SEQUENCES =====

// GET /api/sequences - Listar todas as sequências
router.get('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📋 API: Carregando sequências para usuário:', req.user.username);
    
    const sequences = await dbUtils.all(`
      SELECT * FROM sequences 
      ORDER BY categoria, step_order, secao
    `);
    
    console.log(`✅ Encontradas ${sequences.length} sequências`);
    
    res.json({
      success: true,
      data: sequences
    });
  } catch (error) {
    console.error('❌ Erro ao carregar sequências:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// GET /api/sequences/:id - Buscar sequência específica
router.get('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('🔍 API: Buscando sequência:', sequenceId);
    
    const sequence = await dbUtils.get('SELECT * FROM sequences WHERE id = ?', [sequenceId]);
    
    if (sequence) {
      console.log('✅ Sequência encontrada:', sequence.secao);
      res.json({
        success: true,
        data: sequence
      });
    } else {
      res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
  } catch (error) {
    console.error('❌ Erro ao buscar sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// POST /api/sequences - Criar nova sequência
router.post('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📝 API: Criando nova sequência');
    console.log('📋 Dados recebidos:', req.body);
    
    const {
      categoria,
      secao,
      step_order = 1,
      flow_id = null,
      mensagem1,
      mensagem2,
      mensagem3,
      mensagem4,
      mensagem5,
      mensagem6,
      mensagem7,
      mensagem8,
      mensagem9,
      mensagem10
    } = req.body;
    
    // Validações
    if (!categoria || !secao) {
      return res.status(400).json({
        success: false,
        message: 'Categoria e seção são obrigatórias'
      });
    }
    
    // Verificar se pelo menos uma mensagem foi fornecida
    const messages = [mensagem1, mensagem2, mensagem3, mensagem4, mensagem5, 
                     mensagem6, mensagem7, mensagem8, mensagem9, mensagem10];
    const hasMessages = messages.some(msg => msg && msg.trim());
    
    if (!hasMessages) {
      return res.status(400).json({
        success: false,
        message: 'Pelo menos uma mensagem é obrigatória'
      });
    }
    
    // Verificar se já existe sequência com mesma categoria, seção e step_order
    const existing = await dbUtils.get(
      'SELECT id FROM sequences WHERE categoria = ? AND secao = ? AND step_order = ?',
      [categoria, secao, step_order]
    );
    
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Já existe uma sequência com essa categoria, seção e ordem'
      });
    }
    
    // Inserir nova sequência
    const result = await dbUtils.run(`
      INSERT INTO sequences (
        categoria, secao, step_order, flow_id,
        mensagem1, mensagem2, mensagem3, mensagem4, mensagem5,
        mensagem6, mensagem7, mensagem8, mensagem9, mensagem10,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `, [
      categoria, secao, step_order, flow_id,
      mensagem1, mensagem2, mensagem3, mensagem4, mensagem5,
      mensagem6, mensagem7, mensagem8, mensagem9, mensagem10
    ]);
    
    console.log('✅ Sequência criada com ID:', result.lastID);
    
    res.json({
      success: true,
      message: 'Sequência criada com sucesso',
      data: { id: result.lastID }
    });
  } catch (error) {
    console.error('❌ Erro ao criar sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// PUT /api/sequences/:id - Atualizar sequência
router.put('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('📝 API: Atualizando sequência:', sequenceId);
    
    const {
      categoria,
      secao,
      step_order = 1,
      flow_id = null,
      mensagem1,
      mensagem2,
      mensagem3,
      mensagem4,
      mensagem5,
      mensagem6,
      mensagem7,
      mensagem8,
      mensagem9,
      mensagem10
    } = req.body;
    
    // Validações
    if (!categoria || !secao) {
      return res.status(400).json({
        success: false,
        message: 'Categoria e seção são obrigatórias'
      });
    }
    
    // Verificar se sequência existe
    const existing = await dbUtils.get('SELECT id FROM sequences WHERE id = ?', [sequenceId]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    // Atualizar sequência
    await dbUtils.run(`
      UPDATE sequences SET
        categoria = ?, secao = ?, step_order = ?, flow_id = ?,
        mensagem1 = ?, mensagem2 = ?, mensagem3 = ?, mensagem4 = ?, mensagem5 = ?,
        mensagem6 = ?, mensagem7 = ?, mensagem8 = ?, mensagem9 = ?, mensagem10 = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      categoria, secao, step_order, flow_id,
      mensagem1, mensagem2, mensagem3, mensagem4, mensagem5,
      mensagem6, mensagem7, mensagem8, mensagem9, mensagem10,
      sequenceId
    ]);
    
    console.log('✅ Sequência atualizada com sucesso:', sequenceId);
    
    res.json({
      success: true,
      message: 'Sequência atualizada com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao atualizar sequência:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// DELETE /api/sequences/:id - Excluir sequência
router.delete('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const sequenceId = req.params.id;
    console.log('🗑️ API: Excluindo sequência:', sequenceId);
    
    // Verificar se sequência existe
    const existing = await dbUtils.get('SELECT id, categoria, secao FROM sequences WHERE id = ?', [sequenceId]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    // Excluir sequência
    await dbUtils.run('DELETE FROM sequences WHERE id = ?', [sequenceId]);
    
    console.log('✅ Sequência excluída:', `${existing.categoria} - ${existing.secao}`);
    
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

// GET /api/sequences/category/:categoria - Listar sequências por categoria
router.get('/category/:categoria', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const categoria = req.params.categoria;
    console.log('📋 API: Carregando sequências da categoria:', categoria);
    
    const sequences = await dbUtils.all(`
      SELECT * FROM sequences 
      WHERE categoria = ?
      ORDER BY step_order, secao
    `, [categoria]);
    
    console.log(`✅ Encontradas ${sequences.length} sequências na categoria ${categoria}`);
    
    res.json({
      success: true,
      data: sequences
    });
  } catch (error) {
    console.error('❌ Erro ao carregar sequências por categoria:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

module.exports = router;
