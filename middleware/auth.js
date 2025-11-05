const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// Middleware para verificar token JWT
const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

  if (!token) {
    return res.status(401).json({ 
      success: false, 
      message: 'Token de acesso necessário' 
    });
  }

  try {
    const jwtSecret = process.env.JWT_SECRET || 'fallback_secret';
    const decoded = jwt.verify(token, jwtSecret);
    
    const userId = decoded.userId || decoded.id;
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });
    
    if (!user || !user.isActive) {
      return res.status(401).json({ 
        success: false, 
        message: 'Usuário inválido ou inativo' 
      });
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: 'admin' // Assumindo admin por enquanto
    };
    next();
  } catch (error) {
    console.error('❌ Erro na autenticação:', error);
    return res.status(403).json({ 
      success: false, 
      message: 'Token inválido' 
    });
  }
};

// Middleware para verificar se é admin
const requireAdmin = (req, res, next) => {
  console.log('🔍 Verificando permissão de admin para:', req.user.username, 'role:', req.user.role);
  
  // Verificar se é admin por username ou por role
  const isAdmin = req.user.username === 'diego@larroyd.ind.br' || 
                  req.user.username === 'Admin' || 
                  req.user.username === 'Diego' ||
                  req.user.role === 'admin';
  
  if (!isAdmin) {
    console.log('❌ Acesso negado para:', req.user.username, 'role:', req.user.role);
    return res.status(403).json({ 
      success: false, 
      message: 'Acesso negado. Apenas administradores.' 
    });
  }
  
  console.log('✅ Acesso permitido para admin:', req.user.username, 'role:', req.user.role);
  next();
};

// Middleware para verificar se é agente ou admin
const requireAgentOrAdmin = (req, res, next) => {
  if (req.user.role === 'admin' || req.user.role === 'agente') {
    next();
  } else {
    return res.status(403).json({ 
      success: false, 
      message: 'Acesso negado. Apenas agentes ou administradores.' 
    });
  }
};

// Gerar token JWT
const generateToken = (user) => {
  const jwtSecret = process.env.JWT_SECRET || 'fallback_secret';
  const payload = { 
    userId: user.id, 
    username: user.username,
    email: user.email,
    role: user.role
  };
  
  const token = jwt.sign(
    payload,
    jwtSecret,
    { expiresIn: process.env.SESSION_TIMEOUT || '7d' } // 7 dias em vez de 24h
  );
  
  return token;
};

module.exports = {
  authenticateToken,
  requireAdmin,
  requireAgentOrAdmin,
  generateToken
};
