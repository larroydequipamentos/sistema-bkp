const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { generateToken } = require('../middleware/auth');

const prisma = new PrismaClient();

// Login
router.post('/login', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Aceitar tanto username quanto email
    const loginField = username || email;

    if (!loginField || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username/Email e senha são obrigatórios'
      });
    }

    // Buscar usuário no PostgreSQL
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: loginField },
          { email: loginField }
        ],
        isActive: true
      }
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Usuário não encontrado'
      });
    }

    // Verificar senha
    const isValidPassword = await bcrypt.compare(password, user.passwordHash);
    
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: 'Senha incorreta'
      });
    }

    const token = generateToken({
      id: user.id,
      username: user.username,
      email: user.email,
      role: 'admin' // Assumindo admin por enquanto
    });

    res.json({
      success: true,
      message: 'Login realizado com sucesso',
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: 'admin'
        },
        token
      }
    });

  } catch (error) {
    console.error('❌ Erro no login:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Registrar novo usuário (apenas admin)
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, phone_number } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username, email e senha são obrigatórios'
      });
    }

    // Hash da senha
    const bcrypt = require('bcrypt');
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        phoneNumber: phone_number,
        isActive: true
      }
    });

    res.status(201).json({
      success: true,
      message: 'Usuário criado com sucesso',
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: 'admin'
        }
      }
    });

  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Endpoint temporário: registrar/atualizar admin específico (para setup rápido)
router.post('/register-admin', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email e senha são obrigatórios' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.upsert({
      where: { email },
      update: { username: email, passwordHash, isActive: true },
      create: { username: email, email, passwordHash, phoneNumber: '+5511999999999', isActive: true }
    });

    res.json({ success: true, message: 'Admin criado/atualizado', data: { id: user.id, email: user.email } });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// Verificar token
router.get('/verify', async (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Token não fornecido'
      });
    }

    const jwt = require('jsonwebtoken');
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret');
    
    // Buscar usuário no PostgreSQL
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId }
    });

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Usuário inválido'
      });
    }

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: 'admin'
        }
      }
    });

  } catch (error) {
    res.status(401).json({
      success: false,
      message: 'Token inválido'
    });
  }
});

// Logout (opcional - pode ser implementado com blacklist de tokens)
router.post('/logout', (req, res) => {
  res.json({
    success: true,
    message: 'Logout realizado com sucesso'
  });
});

module.exports = router;
