const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');

// Importar PostgreSQL
const { getPrismaClient } = require('../database/postgres');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Configurar multer para upload de arquivos
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    // Detectar pasta baseada no tipo do arquivo
    const ext = path.extname(file.originalname).toLowerCase();
    let folder = 'outros';
    
    if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) {
      folder = 'imagens';
    } else if (['.mp4', '.avi', '.mov', '.wmv', '.webm'].includes(ext)) {
      folder = 'videos';
    } else if (['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) {
      folder = 'audios';
    } else if (['.pdf', '.doc', '.docx', '.txt'].includes(ext)) {
      folder = 'documentos';
    }
    
    const uploadPath = path.join(__dirname, '..', 'public', 'arquivos', folder);
    
    // Criar pasta se não existir
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    // Usar nome personalizado se fornecido, senão usar original
    const customName = req.body.customName;
    if (customName) {
      const ext = path.extname(file.originalname);
      cb(null, customName + ext);
    } else {
      cb(null, file.originalname);
    }
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB
  }
});

// Middleware para verificar se usuário é admin ou agente
const requireAgentOrAdmin = (req, res, next) => {
  if (req.user.role === 'admin' || req.user.role === 'agent') {
    next();
  } else {
    res.status(403).json({ 
      success: false, 
      message: 'Acesso negado. Apenas administradores e agentes podem acessar esta funcionalidade.' 
    });
  }
};

// ===== ROTAS DE FLUXOS =====

// Listar arquivos de mídia disponíveis (DEVE VIR ANTES DE /:flowId)
router.get('/media', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📂 API: Carregando mídias da pasta /arquivos...');
    
    const fs = require('fs');
    const path = require('path');
    
    const arquivosDir = path.join(__dirname, '..', 'public', 'arquivos');
    
    // Verificar se diretório existe
    if (!fs.existsSync(arquivosDir)) {
      return res.json({
        success: true,
        data: []
      });
    }
    
    const mediaFiles = [];
    let fileId = 1;
    
    // Função recursiva para ler subpastas
    function readDirectory(dirPath, relativePath = '') {
      const items = fs.readdirSync(dirPath);
      
      items.forEach(item => {
        const fullPath = path.join(dirPath, item);
        const stats = fs.statSync(fullPath);
        
        if (stats.isDirectory()) {
          // Recursão para subpastas
          const newRelativePath = relativePath ? `${relativePath}/${item}` : item;
          readDirectory(fullPath, newRelativePath);
        } else if (stats.isFile()) {
          const ext = path.extname(item).toLowerCase();
          let type = 'document';
          
          if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) {
            type = 'image';
          } else if (['.mp4', '.avi', '.mov', '.wmv', '.webm'].includes(ext)) {
            type = 'video';
          } else if (['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) {
            type = 'audio';
          } else if (['.pdf', '.doc', '.docx', '.txt'].includes(ext)) {
            type = 'document';
          }
          
          const relativeFilePath = relativePath ? `${relativePath}/${item}` : item;
          
          mediaFiles.push({
            id: fileId++,
            filename: item,
            fullPath: relativeFilePath,
            type: type,
            size: formatBytes(stats.size),
            url: `/arquivos/${relativeFilePath}`,
            folder: relativePath || 'raiz',
            created_at: stats.birthtime
          });
        }
      });
    }
    
    // Ler todos os arquivos recursivamente
    readDirectory(arquivosDir);
    
    // Ordenar por pasta e nome
    mediaFiles.sort((a, b) => {
      if (a.folder !== b.folder) {
        return a.folder.localeCompare(b.folder);
      }
      return a.filename.localeCompare(b.filename);
    });
    
    console.log(`✅ Encontrados ${mediaFiles.length} arquivos de mídia`);
    console.log('📁 Pastas encontradas:', [...new Set(mediaFiles.map(f => f.folder))]);
    
    res.json({
      success: true,
      data: mediaFiles
    });
  } catch (error) {
    console.error('❌ Erro ao carregar mídias:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Listar todos os fluxos
router.get('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📋 API: Carregando fluxos para usuário:', req.user.username);
    
    let flows;
    
    // Usar PostgreSQL
    const prisma = getPrismaClient();
    
    flows = await prisma.flow.findMany({
      select: {
        id: true,
        categoria: true,
        nome: true,
        descricao: true,
        passos: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: [
        { categoria: 'asc' },
        { nome: 'asc' }
      ]
    });
    
    console.log(`✅ Encontrados ${flows.length} fluxos`);
    
    // Processar dados para compatibilidade com frontend
    const processedFlows = flows.map(flow => {
      let passos = {};
      try {
        if (flow.passos && typeof flow.passos === 'string') {
          passos = JSON.parse(flow.passos);
        } else if (typeof flow.passos === 'object') {
          passos = flow.passos;
        }
      } catch (e) {
        console.log('Erro ao parsear passos:', e);
        passos = {};
      }
      
      return {
        id: flow.id,
        categoria: flow.categoria,
        secao: flow.nome, // mapear nome para secao
        descricao: flow.descricao,
        passos: passos,
        mensagem1: passos.message1 || passos.mensagem1 || '',
        mensagem2: passos.message2 || passos.mensagem2 || '',
        mensagem3: passos.message3 || passos.mensagem3 || '',
        mensagem4: passos.message4 || passos.mensagem4 || '',
        mensagem5: passos.message5 || passos.mensagem5 || '',
        createdAt: flow.createdAt,
        updatedAt: flow.updatedAt
      };
    });
    
    res.json({
      success: true,
      data: processedFlows
    });
  } catch (error) {
    console.error('❌ Erro ao carregar fluxos:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Buscar fluxo específico
router.get('/:flowId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { flowId } = req.params;
    console.log('🔍 API: Buscando fluxo:', flowId);
    
    const prisma = getPrismaClient();
    
    const flow = await prisma.flow.findUnique({
      where: {
        id: parseInt(flowId)
      }
    });
    
    if (!flow) {
      return res.status(404).json({
        success: false,
        message: 'Fluxo não encontrado'
      });
    }
    
    console.log('✅ Fluxo encontrado:', flow.nome);
    
    res.json({
      success: true,
      data: flow
    });
  } catch (error) {
    console.error('❌ Erro ao buscar fluxo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Criar novo fluxo
router.post('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { categoria, secao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5 } = req.body;
    
    console.log('➕ API: Criando novo fluxo:', { categoria, secao });
    
    if (!categoria || !secao) {
      return res.status(400).json({
        success: false,
        message: 'Categoria e seção são obrigatórios'
      });
    }
    
    const prisma = getPrismaClient();
    
    // Verificar se já existe fluxo com mesma categoria e seção
    const existingFlow = await prisma.flow.findFirst({
      where: {
        category: categoria,
        section: secao
      }
    });
    
    if (existingFlow) {
      return res.status(400).json({
        success: false,
        message: 'Já existe um fluxo com esta categoria e seção'
      });
    }
    
    const result = await prisma.flow.create({
      data: {
        category: categoria,
        section: secao,
        message1: mensagem1 || null,
        message2: mensagem2 || null,
        message3: mensagem3 || null,
        message4: mensagem4 || null,
        message5: mensagem5 || null
      }
    });
    
    console.log('✅ Fluxo criado com sucesso, ID:', result.id);
    
    res.json({
      success: true,
      message: 'Fluxo criado com sucesso',
      data: { id: result.id }
    });
  } catch (error) {
    console.error('❌ Erro ao criar fluxo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Atualizar fluxo
router.put('/:flowId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { flowId } = req.params;
    const { categoria, secao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5 } = req.body;
    
    console.log('📝 API: Atualizando fluxo:', flowId);
    
    if (!categoria || !secao) {
      return res.status(400).json({
        success: false,
        message: 'Categoria e seção são obrigatórios'
      });
    }
    
    const prisma = getPrismaClient();
    
    // Verificar se fluxo existe
    const existingFlow = await prisma.flow.findUnique({
      where: { id: parseInt(flowId) }
    });
    
    if (!existingFlow) {
      return res.status(404).json({
        success: false,
        message: 'Fluxo não encontrado'
      });
    }
    
    // Verificar se já existe outro fluxo com mesma categoria e seção
    const duplicateFlow = await prisma.flow.findFirst({
      where: {
        category: categoria,
        section: secao,
        id: { not: parseInt(flowId) }
      }
    });
    
    if (duplicateFlow) {
      return res.status(400).json({
        success: false,
        message: 'Já existe outro fluxo com esta categoria e seção'
      });
    }
    
    await prisma.flow.update({
      where: { id: parseInt(flowId) },
      data: {
        category: categoria,
        section: secao,
        message1: mensagem1 || null,
        message2: mensagem2 || null,
        message3: mensagem3 || null,
        message4: mensagem4 || null,
        message5: mensagem5 || null,
        updatedAt: new Date()
      }
    });
    
    console.log('✅ Fluxo atualizado com sucesso:', flowId);
    
    res.json({
      success: true,
      message: 'Fluxo atualizado com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao atualizar fluxo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Excluir fluxo
router.delete('/:flowId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { flowId } = req.params;
    console.log('🗑️ API: Excluindo fluxo:', flowId);
    
    const prisma = getPrismaClient();
    
    // Verificar se fluxo existe
    const existingFlow = await prisma.flow.findUnique({
      where: { id: parseInt(flowId) },
      select: { id: true, category: true, section: true }
    });
    
    if (!existingFlow) {
      return res.status(404).json({
        success: false,
        message: 'Fluxo não encontrado'
      });
    }
    
    // Excluir fluxo
    await prisma.flow.delete({
      where: { id: parseInt(flowId) }
    });
    
    console.log('✅ Fluxo excluído com sucesso:', `${existingFlow.category} - ${existingFlow.section}`);
    
    res.json({
      success: true,
      message: 'Fluxo excluído com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao excluir fluxo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Duplicar fluxo
router.post('/:flowId/duplicate', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { flowId } = req.params;
    console.log('📋 API: Duplicando fluxo:', flowId);
    
    const prisma = getPrismaClient();
    
    // Buscar fluxo original
    const originalFlow = await prisma.flow.findUnique({
      where: { id: parseInt(flowId) }
    });
    
    if (!originalFlow) {
      return res.status(404).json({
        success: false,
        message: 'Fluxo não encontrado'
      });
    }
    
    // Criar cópia do fluxo
    const duplicatedFlow = await prisma.flow.create({
      data: {
        category: originalFlow.category,
        section: `${originalFlow.section} (Cópia)`,
        message1: originalFlow.message1,
        message2: originalFlow.message2,
        message3: originalFlow.message3,
        message4: originalFlow.message4,
        message5: originalFlow.message5,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
    
    console.log('✅ Fluxo duplicado com sucesso:', duplicatedFlow.id);
    
    res.json({
      success: true,
      message: 'Fluxo duplicado com sucesso',
      data: { id: duplicatedFlow.id, category: duplicatedFlow.category, section: duplicatedFlow.section }
    });
  } catch (error) {
    console.error('❌ Erro ao duplicar fluxo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Listar fluxos por categoria
router.get('/category/:category', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { category } = req.params;
    console.log('📂 API: Buscando fluxos da categoria:', category);
    
    const prisma = getPrismaClient();
    
    const flows = await prisma.flow.findMany({
      where: { category: category },
      select: {
        id: true,
        category: true,
        section: true,
        message1: true,
        message2: true,
        message3: true,
        message4: true,
        message5: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: { section: 'asc' }
    });
    
    console.log(`✅ Encontrados ${flows.length} fluxos da categoria ${category}`);
    
    res.json({
      success: true,
      data: flows
    });
  } catch (error) {
    console.error('❌ Erro ao buscar fluxos por categoria:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});


// Upload de arquivos para galeria
router.post('/media/upload', authenticateToken, requireAgentOrAdmin, upload.array('files', 10), async (req, res) => {
  try {
    console.log('📤 API: Upload de arquivos iniciado');
    
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Nenhum arquivo enviado'
      });
    }
    
    const uploadedFiles = [];
    
    req.files.forEach(file => {
      const ext = path.extname(file.filename).toLowerCase();
      let type = 'document';
      let folder = 'outros';
      
      if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) {
        type = 'image';
        folder = 'imagens';
      } else if (['.mp4', '.avi', '.mov', '.wmv', '.webm'].includes(ext)) {
        type = 'video';
        folder = 'videos';
      } else if (['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) {
        type = 'audio';
        folder = 'audios';
      } else if (['.pdf', '.doc', '.docx', '.txt'].includes(ext)) {
        type = 'document';
        folder = 'documentos';
      }
      
      uploadedFiles.push({
        filename: file.filename,
        originalName: file.originalname,
        type: type,
        size: formatBytes(file.size),
        folder: folder,
        url: `/arquivos/${folder}/${file.filename}`,
        path: file.path
      });
      
      console.log(`✅ Arquivo enviado: ${file.filename} (${formatBytes(file.size)}) → ${folder}/`);
    });
    
    res.json({
      success: true,
      message: `${uploadedFiles.length} arquivo(s) enviado(s) com sucesso`,
      data: uploadedFiles
    });
  } catch (error) {
    console.error('❌ Erro no upload:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Renomear arquivo
router.post('/media/rename', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const { oldPath, newName, folder } = req.body;
    
    console.log('📝 API: Renomeando arquivo:', { oldPath, newName, folder });
    
    if (!oldPath || !newName) {
      return res.status(400).json({
        success: false,
        message: 'Caminho antigo e novo nome são obrigatórios'
      });
    }
    
    const arquivosDir = path.join(__dirname, '..', 'public', 'arquivos');
    const oldFilePath = path.join(arquivosDir, oldPath);
    
    // Extrair extensão do arquivo original
    const ext = path.extname(oldPath);
    const newFileName = newName + ext;
    const newFilePath = path.join(arquivosDir, folder || path.dirname(oldPath), newFileName);
    
    // Verificar se arquivo antigo existe
    if (!fs.existsSync(oldFilePath)) {
      return res.status(404).json({
        success: false,
        message: 'Arquivo não encontrado'
      });
    }
    
    // Verificar se novo nome já existe
    if (fs.existsSync(newFilePath)) {
      return res.status(400).json({
        success: false,
        message: 'Já existe um arquivo com este nome'
      });
    }
    
    // Renomear arquivo
    fs.renameSync(oldFilePath, newFilePath);
    
    const newRelativePath = path.relative(arquivosDir, newFilePath).replace(/\\/g, '/');
    
    console.log('✅ Arquivo renomeado com sucesso:', newFileName);
    
    res.json({
      success: true,
      message: 'Arquivo renomeado com sucesso',
      data: {
        oldName: path.basename(oldPath),
        newName: newFileName,
        newPath: newRelativePath,
        newUrl: `/arquivos/${newRelativePath}`
      }
    });
  } catch (error) {
    console.error('❌ Erro ao renomear arquivo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Função auxiliar para formatar bytes
function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(decimals)) + ' ' + sizes[i];
}

module.exports = router;
