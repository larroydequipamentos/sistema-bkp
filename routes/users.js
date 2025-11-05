const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { dbUtils } = require('../database/database');

// Listar todos os usuários (apenas admin)
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 API /api/users chamada por:', req.user.username);
    // Buscar TODOS os usuários (ativos e inativos) para a página de administração
    const usersData = await dbUtils.all('SELECT * FROM users ORDER BY created_at DESC');
    const users = usersData.map(userData => new User(userData));
    console.log('📋 Usuários encontrados:', users.length);
    
    res.json({
      success: true,
      data: users.map(user => user.toPublicJSON())
    });
  } catch (error) {
    console.error('❌ Erro ao buscar usuários:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter perfil do usuário logado
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    res.json({
      success: true,
      data: {
        user: req.user.toPublicJSON()
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Atualizar perfil do usuário logado
router.put('/profile', authenticateToken, async (req, res) => {
  try {
    const { username, email, phone_number } = req.body;
    
    const updatedUser = await req.user.update({
      username,
      email,
      phone_number
    });

    res.json({
      success: true,
      message: 'Perfil atualizado com sucesso',
      data: {
        user: updatedUser.toPublicJSON()
      }
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Alterar senha do usuário logado
router.put('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Senha atual e nova senha são obrigatórias'
      });
    }

    // Verificar senha atual
    const bcrypt = require('bcryptjs');
    const isValidPassword = await bcrypt.compare(currentPassword, req.user.password_hash);
    
    if (!isValidPassword) {
      return res.status(400).json({
        success: false,
        message: 'Senha atual incorreta'
      });
    }

    const updatedUser = await req.user.changePassword(newPassword);

    res.json({
      success: true,
      message: 'Senha alterada com sucesso',
      data: {
        user: updatedUser.toPublicJSON()
      }
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Obter usuário por ID (apenas admin)
router.get('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    res.json({
      success: true,
      data: {
        user: user.toPublicJSON()
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Desativar usuário (apenas admin)
router.put('/:id/deactivate', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    if (user.username === 'admin') {
      return res.status(400).json({
        success: false,
        message: 'Não é possível desativar o usuário administrador'
      });
    }

    const deactivatedUser = await user.deactivate();

    res.json({
      success: true,
      message: 'Usuário desativado com sucesso',
      data: {
        user: deactivatedUser.toPublicJSON()
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Criar novo usuário (apenas admin)
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 API POST /api/users chamada por:', req.user.username);
    console.log('📝 Dados recebidos:', req.body);
    
    const { username, email, password, role = 'agente', phone_number, is_active } = req.body;

    if (!username || !email || !password) {
      console.log('❌ Campos obrigatórios não fornecidos');
      return res.status(400).json({
        success: false,
        message: 'Username, email e senha são obrigatórios'
      });
    }

    const userData = {
      username,
      email,
      password,
      phone_number,
      role
    };

    console.log('👤 Criando usuário com dados:', userData);
    const user = await User.create(userData);

    console.log('✅ Usuário criado com sucesso:', user.id);
    res.status(201).json({
      success: true,
      message: 'Usuário criado com sucesso',
      data: user.toPublicJSON()
    });
  } catch (error) {
    console.error('❌ Erro ao criar usuário:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Atualizar usuário (apenas admin)
router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 API PUT /api/users/:id chamada por:', req.user.username);
    console.log('📝 Dados recebidos:', req.body);
    
    const { username, email, password, role, phone_number } = req.body;
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    const updateData = { username, email, role, phone_number };
    if (password) {
      updateData.password = password;
    }

    console.log('👤 Atualizando usuário com dados:', updateData);
    const updatedUser = await user.update(updateData);

    console.log('✅ Usuário atualizado com sucesso:', user.id);
    res.json({
      success: true,
      message: 'Usuário atualizado com sucesso',
      data: updatedUser.toPublicJSON()
    });
  } catch (error) {
    console.error('❌ Erro ao atualizar usuário:', error);
    
    // Tratar erros específicos
    if (error.message === 'Username já existe') {
      res.status(400).json({
        success: false,
        message: 'Nome de usuário já está sendo usado por outro usuário'
      });
    } else if (error.message === 'Email já existe') {
      res.status(400).json({
        success: false,
        message: 'Email já está sendo usado por outro usuário'
      });
    } else {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
});

// Alternar status do usuário (apenas admin)
router.put('/:id/status', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 API PUT /api/users/:id/status chamada por:', req.user.username);
    console.log('📝 Dados recebidos:', req.body);
    
    const { is_active } = req.body;
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    // Não permitir desativar o usuário admin principal
    if (user.username === 'diego@larroyd.ind.br' && !is_active) {
      return res.status(400).json({
        success: false,
        message: 'Não é possível desativar o usuário administrador principal'
      });
    }

    // Atualizar status
    await dbUtils.run(
      'UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [is_active ? 1 : 0, user.id]
    );

    console.log('✅ Status do usuário atualizado:', user.id, 'is_active:', is_active);
    res.json({
      success: true,
      message: `Usuário ${is_active ? 'ativado' : 'desativado'} com sucesso`
    });
  } catch (error) {
    console.error('❌ Erro ao alterar status do usuário:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Excluir usuário (apenas admin)
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔍 API DELETE /api/users/:id chamada por:', req.user.username);
    
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    // Não permitir excluir o usuário admin principal
    if (user.username === 'diego@larroyd.ind.br') {
      return res.status(400).json({
        success: false,
        message: 'Não é possível excluir o usuário administrador principal'
      });
    }

    // Não permitir excluir o próprio usuário
    if (user.id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Não é possível excluir seu próprio usuário'
      });
    }

    await user.deactivate();

    console.log('✅ Usuário excluído:', user.id);
    res.json({
      success: true,
      message: 'Usuário excluído com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao excluir usuário:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
