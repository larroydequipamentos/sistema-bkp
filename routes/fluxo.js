const express = require('express');
const router = express.Router();
const { dbUtils } = require('../database/database');
const { authenticateToken } = require('../middleware/auth');

// Importar PostgreSQL com fallback para SQLite
let getPrismaClient;
try {
  const postgres = require('../database/postgres');
  getPrismaClient = postgres.getPrismaClient;
} catch (error) {
  console.log('⚠️ PostgreSQL não disponível, usando SQLite como fallback');
  getPrismaClient = null;
}
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Configuração do multer para upload de arquivos de sequência
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(__dirname, '..', 'public', 'arquivos');
    if (file.mimetype.startsWith('image/')) {
      cb(null, path.join(uploadPath, 'imagens'));
    } else if (file.mimetype.startsWith('video/')) {
      cb(null, path.join(uploadPath, 'videos'));
    } else {
      cb(new Error('Tipo de arquivo não suportado'), null);
    }
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'seq_' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB
  },
  fileFilter: function (req, file, cb) {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Apenas imagens e vídeos são permitidos'), false);
    }
  }
});

// ===== ROTAS PARA ARQUIVOS DE SEQUÊNCIA =====

// Listar arquivos disponíveis
router.get('/files', authenticateToken, async (req, res) => {
  try {
    const arquivosPath = path.join(__dirname, '..', 'public', 'arquivos');
    const imagensPath = path.join(arquivosPath, 'imagens');
    const videosPath = path.join(arquivosPath, 'videos');
    
    const arquivos = [];
    
    // Listar imagens
    if (fs.existsSync(imagensPath)) {
      const imagens = fs.readdirSync(imagensPath)
        .filter(file => /\.(jpg|jpeg|png|gif|webp)$/i.test(file))
        .map(file => ({
          nome: file,
          caminho: `/arquivos/imagens/${file}`,
          tipo: 'imagem',
          tamanho: fs.statSync(path.join(imagensPath, file)).size
        }));
      arquivos.push(...imagens);
    }
    
    // Listar vídeos
    if (fs.existsSync(videosPath)) {
      const videos = fs.readdirSync(videosPath)
        .filter(file => /\.(mp4|avi|mov|wmv|flv|webm)$/i.test(file))
        .map(file => ({
          nome: file,
          caminho: `/arquivos/videos/${file}`,
          tipo: 'video',
          tamanho: fs.statSync(path.join(videosPath, file)).size
        }));
      arquivos.push(...videos);
    }
    
    res.json({ success: true, data: arquivos });
  } catch (error) {
    console.error('Erro ao listar arquivos:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Upload de arquivo
router.post('/files/upload', authenticateToken, upload.single('arquivo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ 
        success: false, 
        message: 'Nenhum arquivo foi enviado' 
      });
    }
    
    const arquivo = {
      nome: req.file.filename,
      caminho: `/arquivos/${req.file.mimetype.startsWith('image/') ? 'imagens' : 'videos'}/${req.file.filename}`,
      tipo: req.file.mimetype.startsWith('image/') ? 'imagem' : 'video',
      tamanho: req.file.size
    };
    
    console.log(`✅ Arquivo enviado: ${arquivo.nome} (${arquivo.tipo})`);
    res.json({ 
      success: true, 
      message: 'Arquivo enviado com sucesso',
      data: arquivo
    });
  } catch (error) {
    console.error('Erro ao fazer upload:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Deletar arquivo
router.delete('/files/:tipo/:nome', authenticateToken, async (req, res) => {
  try {
    const { tipo, nome } = req.params;
    
    if (!['imagem', 'video', 'imagens', 'videos'].includes(tipo)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Tipo de arquivo inválido' 
      });
    }
    
    // Normalizar tipo para plural
    const tipoNormalizado = tipo === 'imagem' ? 'imagens' : 'videos';
    
    const arquivoPath = path.join(__dirname, '..', 'public', 'arquivos', tipoNormalizado, nome);
    
    if (!fs.existsSync(arquivoPath)) {
      return res.status(404).json({ 
        success: false, 
        message: 'Arquivo não encontrado' 
      });
    }
    
    fs.unlinkSync(arquivoPath);
    console.log(`✅ Arquivo deletado: ${tipo}/${nome}`);
    
    res.json({ 
      success: true, 
      message: 'Arquivo deletado com sucesso' 
    });
  } catch (error) {
    console.error('Erro ao deletar arquivo:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// Renomear arquivo
router.put('/files/:tipo/:nome/rename', authenticateToken, async (req, res) => {
  try {
    console.log('🔍 Rota de renomear chamada:', req.params, req.body);
    
    const { tipo, nome } = req.params;
    const { novoNome } = req.body;
    
    console.log('📝 Parâmetros recebidos:', { tipo, nome, novoNome });
    
    if (!novoNome || novoNome.trim() === '') {
      console.log('❌ Novo nome vazio');
      return res.status(400).json({ 
        success: false, 
        message: 'Novo nome é obrigatório' 
      });
    }
    
    if (!['imagem', 'video', 'imagens', 'videos'].includes(tipo)) {
      console.log('❌ Tipo inválido:', tipo);
      return res.status(400).json({ 
        success: false, 
        message: 'Tipo de arquivo inválido' 
      });
    }
    
    // Normalizar tipo para plural
    const tipoNormalizado = tipo === 'imagem' ? 'imagens' : 'videos';
    
    const pasta = tipoNormalizado;
    const caminhoAntigo = path.join(__dirname, '..', 'public', 'arquivos', pasta, nome);
    const caminhoNovo = path.join(__dirname, '..', 'public', 'arquivos', pasta, novoNome.trim());
    
    console.log('📁 Caminhos:', { caminhoAntigo, caminhoNovo });
    
    if (!fs.existsSync(caminhoAntigo)) {
      console.log('❌ Arquivo não encontrado:', caminhoAntigo);
      return res.status(404).json({ 
        success: false, 
        message: 'Arquivo não encontrado' 
      });
    }
    
    if (fs.existsSync(caminhoNovo)) {
      console.log('❌ Arquivo já existe:', caminhoNovo);
      return res.status(400).json({ 
        success: false, 
        message: 'Já existe um arquivo com este nome' 
      });
    }
    
    fs.renameSync(caminhoAntigo, caminhoNovo);
    
    const novoCaminho = `/arquivos/${pasta}/${novoNome.trim()}`;
    
    console.log(`✅ Arquivo renomeado: ${tipo}/${nome} → ${tipo}/${novoNome.trim()}`);
    
    res.json({ 
      success: true, 
      message: 'Arquivo renomeado com sucesso',
      novoCaminho: novoCaminho
    });
  } catch (error) {
    console.error('❌ Erro ao renomear arquivo:', error);
    res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
});

// ===== ROTAS PARA LEADS =====

// Listar todos os leads
router.get('/leads', authenticateToken, async (req, res) => {
    try {
        const leads = await dbUtils.all(`
            SELECT 
                l.*,
                u.username as atendente_nome
            FROM leads l
            LEFT JOIN users u ON l.atendente_id = u.id
            ORDER BY l.created_at DESC
        `);
        
        res.json({ success: true, data: leads });
    } catch (error) {
        console.error('Erro ao listar leads:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Criar novo lead
router.post('/leads', authenticateToken, async (req, res) => {
    try {
        const { nome, telefone, categoria, interesse, atendente_id, notas } = req.body;
        
        if (!nome || !telefone || !categoria) {
            return res.status(400).json({ 
                success: false, 
                message: 'Nome, telefone e categoria são obrigatórios' 
            });
        }
        
        // Verificar se o telefone já existe
        const existingLead = await dbUtils.get(`
            SELECT id, nome FROM leads WHERE telefone = ?
        `, [telefone]);
        
        if (existingLead) {
            return res.status(400).json({ 
                success: false, 
                message: `Este número de telefone já está cadastrado para o lead: ${existingLead.nome}` 
            });
        }
        
        const result = await dbUtils.run(`
            INSERT INTO leads (nome, telefone, categoria, interesse, atendente_id, notas)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [nome, telefone, categoria, interesse || null, atendente_id || null, notas || null]);
        
        console.log(`✅ Lead criado: ${nome} (${telefone}) - Categoria: ${categoria}`);
        res.json({ 
            success: true, 
            message: 'Lead criado com sucesso',
            data: { id: result.lastID }
        });
    } catch (error) {
        console.error('Erro ao criar lead:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Atualizar lead
router.put('/leads/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { nome, telefone, categoria, interesse, atendente_id, notas, status, observacoes, proximo_contato } = req.body;
        
        // Verificar se o telefone já existe em outro lead
        const existingLead = await dbUtils.get(`
            SELECT id, nome FROM leads WHERE telefone = ? AND id != ?
        `, [telefone, id]);
        
        if (existingLead) {
            return res.status(400).json({ 
                success: false, 
                message: `Este número de telefone já está cadastrado para o lead: ${existingLead.nome}` 
            });
        }
        
        // Usar observacoes se notas não estiver definido (compatibilidade)
        const notasFinais = notas || observacoes || null;
        
        await dbUtils.run(`
            UPDATE leads 
            SET nome = ?, telefone = ?, categoria = ?, interesse = ?, 
                atendente_id = ?, notas = ?, status = ?, proximo_contato = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [nome, telefone, categoria, interesse, atendente_id, notasFinais, status, proximo_contato, id]);
        
        console.log(`✅ Lead atualizado: ID ${id} - Próximo contato: ${proximo_contato}`);
        res.json({ success: true, message: 'Lead atualizado com sucesso' });
    } catch (error) {
        console.error('Erro ao atualizar lead:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Deletar lead
router.delete('/leads/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        await dbUtils.run('DELETE FROM leads WHERE id = ?', [id]);
        
        console.log(`✅ Lead deletado: ID ${id}`);
        res.json({ success: true, message: 'Lead deletado com sucesso' });
    } catch (error) {
        console.error('Erro ao deletar lead:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// ===== ROTAS PARA MENSAGENS DE SEQUÊNCIA =====

// Criar tabela sequences se não existir
router.post('/create-sequences-table', authenticateToken, async (req, res) => {
  try {
    // Criar tabela com 10 colunas de mensagens
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS sequences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        secao TEXT NOT NULL,
        categoria TEXT NOT NULL,
        mensagem1 TEXT,
        mensagem2 TEXT,
        mensagem3 TEXT,
        mensagem4 TEXT,
        mensagem5 TEXT,
        mensagem6 TEXT,
        mensagem7 TEXT,
        mensagem8 TEXT,
        mensagem9 TEXT,
        mensagem10 TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    // Verificar se já existem dados na tabela
    const existingData = await dbUtils.get('SELECT COUNT(*) as count FROM sequences');
    console.log(`📊 Sequences existentes: ${existingData.count}`);
    
    // Só inserir dados se a tabela estiver vazia
    if (existingData.count === 0) {
        console.log('📝 Tabela vazia, inserindo dados iniciais...');
        // Inserir dados específicos fornecidos pelo usuário
    const sequences = [
        ['N', 'Gourmet', 
         'Oi {{bom-dia}} {{nome}}! Tudo bem? Notei que você se interessa por pizzas artesanais e momentos especiais com a família.',
         'Me conta: já imaginou ter um forno que prepara uma pizza perfeita em menos de 3 minutos, direto na sua área gourmet?',
         'O forno gourmet atinge até 380 °C, tem pedra refratária e design em inox escovado. É compacto, bonito e fácil de instalar — ideal pra quem valoriza praticidade e sabor com estilo.',
         'C:\\exportar\\img\\Gourmet\\apresentacao-1.mp4 = Posso te mostrar o Forno Gourmet que vai transformar seu jeito de fazer pizza em casa?',
         '', '', '', '', '', ''],
        
        ['N', 'Pizza',
         'Oi {{bom-dia}} {{nome}}! Tudo bem? Vi que você trabalha com pizzas ou está abrindo uma pizzaria e valoriza qualidade e praticidade.',
         'Me conta: já imaginou ter um forno que entrega pizzas em até 90 segundos com padrão profissional? 🍕',
         'O nosso forno profissional atinge até 500 °C, com pedra refratária e controle de temperatura inteligente. Resultado? Bordas crocantes, pizzas perfeitas e alto rendimento até nos horários de pico 🔥',
         'C:\\exportar\\img\\Pizza\\pizza-forno-600.mp4 = Forno 600 em operação numa pizzaria. Posso te mostrar o modelo ideal prra você e o seu negócio?',
         '', '', '', '', '', ''],
        
        ['N', 'Vapor',
         'Oi {{bom-dia}} {{nome}}! Tudo certo? Quem trabalha com pães artesanais e fermentação natural busca resultados perfeitos com um forno de qualidade.',
         'Você já pensou em ter um forno que entrega base crocante, miolo macio e acabamento profissional? 🥖🔥',
         'Nosso forno de panificação com vapor atinge até 500 °C, com pedra refratária e sistema de vapor controlado. Ideal pra sourdough, focaccia, pão francês e até pizza! 🥖🍕',
         'C:\\exportar\\img\\Vapor\\paes-V800.jpeg = Veja o resultado dos pães assados nesse modelo, eles ficam incríveis! Posso te mostrar o modelo ideal prra você e o seu negócio?',
         '', '', '', '', '', ''],
        
        ['N', 'Amassadeira',
         'Oi {{bom-dia}} {{nome}}! Tudo certo? Vi que você busca mais praticidade e padronização no preparo das massas',
         'Já pensou em ter uma amassadeira compacta, potente e que atinge o ponto ideal da massa com consistência? 🥖🍕',
         'A Amassadeira Espiral é feita em aço com tacho e gancho em aço inox 304, sistema de gancho robusto com acoplamento inovador e motor potente — ela é compacta, rubusta e feita pra durar. 💪',
         '', '', '', '', '', '', ''],
        
        ['N', 'Home',
         'Oi {{bom-dia}} {{nome}}! Tudo certo? Vi que você se cadastrou no nosso site.',
         'Seja bem-vindo à Larroyd — somos especialistas em fornos e equipamentos que transformam o jeito de fazer pizzas e pães no Brasil há mais de 40 anos 🔥🍕🥖',
         'Você está pensando em algo pra uso profissional ou residencial?',
         'Nós temos o modelo ideal para você!',
         '', '', '', '', '', '']
      ];
      
        for (const seq of sequences) {
            await dbUtils.run(`
                INSERT INTO sequences (secao, categoria, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5, mensagem6, mensagem7, mensagem8, mensagem9, mensagem10)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, seq);
        }
        
        console.log('✅ Dados iniciais inseridos na tabela sequences');
    } else {
        console.log('✅ Tabela já possui dados, mantendo sequences existentes');
    }
    
    res.json({ 
      success: true, 
      message: 'Tabela sequences criada/verificada com sucesso' 
    });
  } catch (error) {
    console.error('Erro ao criar tabela sequences:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erro interno do servidor' 
    });
  }
});

// ===== ROTAS PARA FLUXOS (ESTRUTURA) =====

// Criar tabela flows se não existir
router.post('/create-flows-table', authenticateToken, async (req, res) => {
  try {
    console.log('🏗️ Criando/verificando tabela flows...');
    
    // Criar tabela flows
    await dbUtils.run(`
      CREATE TABLE IF NOT EXISTS flows (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        categoria TEXT NOT NULL,
        descricao TEXT,
        passos TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    console.log('✅ Tabela flows criada/verificada com sucesso');
    
    res.json({ 
      success: true, 
      message: 'Tabela flows criada/verificada com sucesso' 
    });
  } catch (error) {
    console.error('Erro ao criar tabela flows:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erro interno do servidor' 
    });
  }
});

// Listar todos os fluxos
router.get('/flows', authenticateToken, async (req, res) => {
    try {
        const flows = await dbUtils.all(`
            SELECT * FROM flows 
            ORDER BY created_at DESC
        `);
        
        // Converter passos de JSON string para object
        const flowsWithParsedSteps = flows.map(flow => ({
            ...flow,
            passos: JSON.parse(flow.passos)
        }));
        
        res.json({ success: true, data: flowsWithParsedSteps });
    } catch (error) {
        console.error('Erro ao listar fluxos:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Salvar novo fluxo
router.post('/flows', authenticateToken, async (req, res) => {
    try {
        console.log('💾 Salvando novo fluxo no banco...');
        console.log('📝 Dados recebidos:', JSON.stringify(req.body, null, 2));
        
        const { id, nome, categoria, descricao, passos } = req.body;
        
        console.log('🔍 Campos extraídos:');
        console.log('   id:', id, typeof id);
        console.log('   nome:', nome, typeof nome);
        console.log('   categoria:', categoria, typeof categoria);
        console.log('   passos:', passos, typeof passos);
        console.log('   descricao:', descricao, typeof descricao);
        
        // Validações
        if (!id || !nome || !categoria || !passos) {
            console.log('❌ Validação falhou:');
            console.log('   id válido?', !!id);
            console.log('   nome válido?', !!nome);
            console.log('   categoria válida?', !!categoria);
            console.log('   passos válidos?', !!passos);
            
            return res.status(400).json({ 
                success: false, 
                message: 'Campos obrigatórios: id, nome, categoria, passos' 
            });
        }
        
        // Verificar se já existe um fluxo com o mesmo ID
        const existing = await dbUtils.get('SELECT id FROM flows WHERE id = ?', [id]);
        if (existing) {
            return res.status(400).json({ 
                success: false, 
                message: 'Já existe um fluxo com este ID' 
            });
        }
        
        // Converter passos para JSON string
        const passosJson = JSON.stringify(passos);
        
        // Inserir novo fluxo
        const result = await dbUtils.run(`
            INSERT INTO flows (id, nome, categoria, descricao, passos)
            VALUES (?, ?, ?, ?, ?)
        `, [id, nome, categoria, descricao || '', passosJson]);
        
        console.log(`✅ Fluxo salvo no banco: ${nome} (ID: ${id})`);
        
        res.json({ 
            success: true, 
            message: 'Fluxo salvo com sucesso',
            id: id
        });
        
    } catch (error) {
        console.error('Erro ao salvar fluxo:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Atualizar fluxo existente
router.put('/flows/:id', authenticateToken, async (req, res) => {
    try {
        console.log('✏️ Atualizando fluxo no banco...');
        const { id } = req.params;
        const { nome, categoria, descricao, passos } = req.body;
        
        // Validações
        if (!nome || !categoria || !passos) {
            return res.status(400).json({ 
                success: false, 
                message: 'Campos obrigatórios: nome, categoria, passos' 
            });
        }
        
        // Converter passos para JSON string
        const passosJson = JSON.stringify(passos);
        
        // Atualizar fluxo
        const result = await dbUtils.run(`
            UPDATE flows 
            SET nome = ?, categoria = ?, descricao = ?, passos = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [nome, categoria, descricao || '', passosJson, id]);
        
        if (result.changes === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Fluxo não encontrado' 
            });
        }
        
        console.log(`✅ Fluxo atualizado: ${nome} (ID: ${id})`);
        
        res.json({ 
            success: true, 
            message: 'Fluxo atualizado com sucesso' 
        });
        
    } catch (error) {
        console.error('Erro ao atualizar fluxo:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Deletar fluxo
router.delete('/flows/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        console.log(`🗑️ Deletando fluxo: ${id}`);
        
        const result = await dbUtils.run('DELETE FROM flows WHERE id = ?', [id]);
        
        if (result.changes > 0) {
            console.log(`✅ Fluxo deletado: ${id}`);
            res.json({ success: true, message: 'Fluxo deletado com sucesso' });
        } else {
            res.status(404).json({ success: false, message: 'Fluxo não encontrado' });
        }
        
    } catch (error) {
        console.error('Erro ao deletar fluxo:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Sincronizar sequences com fluxos (vincular por flow_id)
router.post('/sync-sequences-with-flows', authenticateToken, async (req, res) => {
    try {
        console.log('🔄 Sincronizando sequences com fluxos...');
        
        // Buscar todos os fluxos
        const flows = await dbUtils.all('SELECT * FROM flows');
        console.log(`📋 Encontrados ${flows.length} fluxos`);
        
        let syncCount = 0;
        
        for (const flow of flows) {
            const passos = JSON.parse(flow.passos);
            console.log(`🔄 Processando fluxo: ${flow.nome} (${passos.length} passos)`);
            
            for (let i = 0; i < passos.length; i++) {
                const passo = passos[i];
                
                // Buscar sequence existente por categoria e seção
                const existingSequence = await dbUtils.get(`
                    SELECT id FROM sequences 
                    WHERE categoria = ? AND secao = ?
                `, [passo.categoria, passo.secao]);
                
                if (existingSequence) {
                    // Atualizar sequence existente com flow_id e step_order
                    await dbUtils.run(`
                        UPDATE sequences 
                        SET flow_id = ?, step_order = ?
                        WHERE id = ?
                    `, [flow.id, i + 1, existingSequence.id]);
                    
                    console.log(`✅ Sequence atualizada: ${passo.categoria} → ${passo.secao} (flow_id: ${flow.id})`);
                    syncCount++;
                } else {
                    console.log(`⚠️ Sequence não encontrada: ${passo.categoria} → ${passo.secao}`);
                }
            }
        }
        
        console.log(`✅ Sincronização concluída: ${syncCount} sequences vinculadas`);
        
        res.json({ 
            success: true, 
            message: `${syncCount} sequences sincronizadas com fluxos`,
            syncCount: syncCount
        });
        
    } catch (error) {
        console.error('Erro ao sincronizar sequences:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro interno do servidor' 
        });
    }
});

// Criar sequences automaticamente quando fluxo for salvo
router.post('/create-sequences-from-flow', authenticateToken, async (req, res) => {
    try {
        console.log('🏗️ Criando sequences a partir do fluxo...');
        const { flowId } = req.body;
        
        if (!flowId) {
            return res.status(400).json({ 
                success: false, 
                message: 'flow_id é obrigatório' 
            });
        }
        
        // Buscar o fluxo
        const flow = await dbUtils.get('SELECT * FROM flows WHERE id = ?', [flowId]);
        
        if (!flow) {
            return res.status(404).json({ 
                success: false, 
                message: 'Fluxo não encontrado' 
            });
        }
        
        const passos = JSON.parse(flow.passos);
        console.log(`📋 Criando sequences para ${passos.length} passos do fluxo: ${flow.nome}`);
        
        let createdCount = 0;
        
        for (let i = 0; i < passos.length; i++) {
            const passo = passos[i];
            
            // Verificar se já existe sequence para este fluxo e passo
            const existing = await dbUtils.get(`
                SELECT id FROM sequences 
                WHERE flow_id = ? AND step_order = ?
            `, [flowId, i + 1]);
            
            if (!existing) {
                // Criar nova sequence
                await dbUtils.run(`
                    INSERT INTO sequences (flow_id, step_order, categoria, secao, mensagem1)
                    VALUES (?, ?, ?, ?, ?)
                `, [flowId, i + 1, passo.categoria, passo.secao, `Mensagem ${i + 1} para ${passo.secao}`]);
                
                console.log(`✅ Sequence criada: ${passo.categoria} → ${passo.secao} (step ${i + 1})`);
                createdCount++;
            } else {
                console.log(`ℹ️ Sequence já existe para: ${passo.categoria} → ${passo.secao}`);
            }
        }
        
        res.json({ 
            success: true, 
            message: `${createdCount} sequences criadas para o fluxo`,
            createdCount: createdCount
        });
        
    } catch (error) {
        console.error('Erro ao criar sequences do fluxo:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro interno do servidor' 
        });
    }
});

// Atualizar sequences quando fluxo for editado
router.post('/update-sequences-from-flow', authenticateToken, async (req, res) => {
    try {
        console.log('🔄 Atualizando sequences a partir do fluxo editado...');
        const { flowId } = req.body;
        
        if (!flowId) {
            return res.status(400).json({ 
                success: false, 
                message: 'flow_id é obrigatório' 
            });
        }
        
        // Buscar o fluxo atualizado
        const flow = await dbUtils.get('SELECT * FROM flows WHERE id = ?', [flowId]);
        
        if (!flow) {
            return res.status(404).json({ 
                success: false, 
                message: 'Fluxo não encontrado' 
            });
        }
        
        const passos = JSON.parse(flow.passos);
        console.log(`📋 Atualizando sequences para ${passos.length} passos do fluxo: ${flow.nome}`);
        
        let updatedCount = 0;
        let createdCount = 0;
        
        // Primeiro, remover sequences que não existem mais no fluxo
        const existingSequences = await dbUtils.all(`
            SELECT id, step_order FROM sequences WHERE flow_id = ?
        `, [flowId]);
        
        for (const existingSeq of existingSequences) {
            if (existingSeq.step_order > passos.length) {
                // Sequence órfã (passo foi removido do fluxo)
                await dbUtils.run('DELETE FROM sequences WHERE id = ?', [existingSeq.id]);
                console.log(`🗑️ Sequence órfã removida (step ${existingSeq.step_order})`);
            }
        }
        
        // Atualizar/criar sequences para cada passo
        for (let i = 0; i < passos.length; i++) {
            const passo = passos[i];
            const stepOrder = i + 1;
            
            console.log(`   🔍 Processando passo ${stepOrder}: ${passo.categoria} → ${passo.secao}`);
            
            // Buscar sequence existente para este flow_id e step_order
            const existingSequence = await dbUtils.get(`
                SELECT id, secao FROM sequences 
                WHERE flow_id = ? AND step_order = ?
            `, [flowId, stepOrder]);
            
            if (existingSequence) {
                // Atualizar sequence existente (atualizar seção se mudou)
                await dbUtils.run(`
                    UPDATE sequences 
                    SET categoria = ?, secao = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `, [passo.categoria, passo.secao, existingSequence.id]);
                
                console.log(`      ✅ Sequence atualizada (ID: ${existingSequence.id})`);
                if (existingSequence.secao !== passo.secao) {
                    console.log(`      📝 Seção alterada: "${existingSequence.secao}" → "${passo.secao}"`);
                }
                updatedCount++;
            } else {
                // Criar nova sequence para este passo
                const result = await dbUtils.run(`
                    INSERT INTO sequences (flow_id, step_order, categoria, secao, mensagem1)
                    VALUES (?, ?, ?, ?, ?)
                `, [flowId, stepOrder, passo.categoria, passo.secao, `Mensagem ${stepOrder} para ${passo.secao}`]);
                
                console.log(`      ✅ Nova sequence criada (ID: ${result.lastID})`);
                createdCount++;
            }
        }
        
        console.log(`✅ Atualização concluída: ${updatedCount} atualizadas, ${createdCount} criadas`);
        
        res.json({ 
            success: true, 
            message: `Sequences atualizadas: ${updatedCount} atualizadas, ${createdCount} criadas`,
            updatedCount: updatedCount,
            createdCount: createdCount
        });
        
    } catch (error) {
        console.error('Erro ao atualizar sequences do fluxo:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro interno do servidor' 
        });
    }
});

// Rota para reset completo da tabela sequences (usar com cuidado!)
router.post('/reset-sequences-table', authenticateToken, async (req, res) => {
  try {
    console.log('⚠️ RESET COMPLETO da tabela sequences solicitado');
    
    // Deletar todos os dados
    await dbUtils.run('DELETE FROM sequences');
    console.log('🗑️ Todos os dados removidos');
    
    // Inserir dados padrão
    const sequences = [
        ['N', 'Gourmet', 
         'Oi {{bom-dia}} {{nome}}! Tudo bem? Notei que você se interessa por pizzas artesanais e momentos especiais com a família.',
         'Me conta: já imaginou ter um forno que prepara uma pizza perfeita em menos de 3 minutos, direto na sua área gourmet?',
         'O forno gourmet atinge até 380 °C, tem pedra refratária e design em inox escovado. É compacto, bonito e fácil de instalar — ideal pra quem valoriza praticidade e sabor com estilo.',
         'C:\\exportar\\img\\Gourmet\\apresentacao-1.mp4 = Posso te mostrar o Forno Gourmet que vai transformar seu jeito de fazer pizza em casa?',
         '', '', '', '', '', '']
    ];
    
    for (const seq of sequences) {
        await dbUtils.run(`
            INSERT INTO sequences (secao, categoria, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5, mensagem6, mensagem7, mensagem8, mensagem9, mensagem10)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, seq);
    }
    
    console.log('✅ Dados padrão inseridos após reset');
    
    res.json({ 
      success: true, 
      message: 'Tabela sequences resetada com sucesso' 
    });
  } catch (error) {
    console.error('Erro ao resetar tabela sequences:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erro interno do servidor' 
    });
  }
});

// Listar todas as sequências
router.get('/sequences', authenticateToken, async (req, res) => {
    try {
        let sequences;
        
        // Usar PostgreSQL
        const prisma = getPrismaClient();
        
        sequences = await prisma.sequence.findMany({
            orderBy: [
                { section: 'asc' },
                { category: 'asc' }
            ]
        });
        
        res.json({ success: true, data: sequences });
    } catch (error) {
        console.error('Erro ao listar sequências:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Criar nova sequência
router.post('/sequences', authenticateToken, async (req, res) => {
    try {
        console.log('🔍 Rota POST /sequences chamada');
        console.log('📝 Body recebido:', req.body);
        
        const { categoria, secao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5 } = req.body;
        
        console.log('📋 Dados extraídos:', { categoria, secao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5 });
        
        // Validações
        if (!categoria || !secao || !mensagem1) {
            console.log('❌ Validação falhou:', { categoria: !!categoria, secao: !!secao, mensagem1: !!mensagem1 });
            return res.status(400).json({ 
                success: false, 
                message: 'Categoria, seção e primeira mensagem são obrigatórios' 
            });
        }
        
        const prisma = getPrismaClient();
        
        // Verificar se já existe uma sequência com a mesma categoria e seção
        const existing = await prisma.sequence.findFirst({
            where: {
                category: categoria,
                section: secao
            }
        });
        
        if (existing) {
            return res.status(400).json({ 
                success: false, 
                message: 'Já existe uma sequência com esta categoria e seção' 
            });
        }
        
        // Inserir nova sequência
        const result = await prisma.sequence.create({
            data: {
                category: categoria,
                section: secao,
                message1: mensagem1,
                message2: mensagem2,
                message3: mensagem3,
                message4: mensagem4,
                message5: mensagem5
            }
        });
        
        console.log(`✅ Nova sequência criada: ${categoria} - ${secao} (ID: ${result.id})`);
        
        res.json({ 
            success: true, 
            message: 'Sequência criada com sucesso',
            id: result.id
        });
        
    } catch (error) {
        console.error('Erro ao criar sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Deletar sequência por categoria e seção
router.delete('/sequences/:categoria/:secao', authenticateToken, async (req, res) => {
    try {
        const { categoria, secao } = req.params;
        
        // Decodificar parâmetros da URL
        const categoriaDecoded = decodeURIComponent(categoria);
        const secaoDecoded = decodeURIComponent(secao);
        
        console.log(`🗑️ Deletando sequência: ${categoriaDecoded} - ${secaoDecoded}`);
        
        const result = await dbUtils.run(
            'DELETE FROM sequences WHERE categoria = ? AND secao = ?',
            [categoriaDecoded, secaoDecoded]
        );
        
        if (result.changes > 0) {
            console.log(`✅ Sequência deletada: ${categoriaDecoded} - ${secaoDecoded} (${result.changes} registro(s))`);
            res.json({ 
                success: true, 
                message: `Sequência ${categoriaDecoded} - ${secaoDecoded} deletada com sucesso`,
                deletedCount: result.changes
            });
        } else {
            console.log(`⚠️ Sequência não encontrada: ${categoriaDecoded} - ${secaoDecoded}`);
            res.status(404).json({ 
                success: false, 
                message: 'Sequência não encontrada' 
            });
        }
    } catch (error) {
        console.error('Erro ao deletar sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Atualizar sequência por categoria e seção
router.put('/sequences/:categoria/:secao', authenticateToken, async (req, res) => {
    try {
        console.log('🔍 Rota PUT /sequences/:categoria/:secao chamada');
        console.log('🔍 Parâmetros:', req.params);
        console.log('🔍 Body:', req.body);
        
        const { categoria, secao } = req.params;
        const { secao: novoNomeSecao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5 } = req.body;
        
        // Decodificar parâmetros da URL
        const categoriaDecoded = decodeURIComponent(categoria);
        const secaoDecoded = decodeURIComponent(secao);
        
        console.log(`✏️ Atualizando sequência: ${categoriaDecoded} - ${secaoDecoded}`);
        
        const result = await dbUtils.run(`
            UPDATE sequences 
            SET secao = ?, mensagem1 = ?, mensagem2 = ?, mensagem3 = ?, mensagem4 = ?, mensagem5 = ?, 
                updated_at = CURRENT_TIMESTAMP
            WHERE categoria = ? AND secao = ?
        `, [novoNomeSecao, mensagem1, mensagem2, mensagem3, mensagem4, mensagem5, categoriaDecoded, secaoDecoded]);
        
        console.log('🔍 Resultado da query:', result);
        
        if (result.changes > 0) {
            console.log(`✅ Sequência atualizada: ${categoriaDecoded} - ${secaoDecoded} → ${novoNomeSecao}`);
            res.json({ 
                success: true, 
                message: `Sequência ${categoriaDecoded} - ${secaoDecoded} atualizada com sucesso`
            });
        } else {
            console.log(`⚠️ Sequência não encontrada: ${categoriaDecoded} - ${secaoDecoded}`);
            res.status(404).json({ 
                success: false, 
                message: 'Sequência não encontrada' 
            });
        }
    } catch (error) {
        console.error('Erro ao atualizar sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Listar mensagens de sequência por categoria
router.get('/sequences/:categoria', authenticateToken, async (req, res) => {
    try {
        const { categoria } = req.params;
        
        const messages = await dbUtils.all(`
            SELECT * FROM sequence_messages 
            WHERE categoria = ? AND ativo = 1
            ORDER BY ordem ASC
        `, [categoria]);
        
        res.json({ success: true, data: messages });
    } catch (error) {
        console.error('Erro ao listar mensagens de sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Atualizar mensagem de sequência
router.put('/sequences/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { categoria, ordem, conteudo, tipo, intervalo_dias, ativo } = req.body;
        
        await dbUtils.run(`
            UPDATE sequence_messages 
            SET categoria = ?, ordem = ?, conteudo = ?, tipo = ?, 
                intervalo_dias = ?, ativo = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [categoria, ordem, conteudo, tipo, intervalo_dias, ativo, id]);
        
        console.log(`✅ Mensagem de sequência atualizada: ID ${id}`);
        res.json({ success: true, message: 'Mensagem de sequência atualizada com sucesso' });
    } catch (error) {
        console.error('Erro ao atualizar mensagem de sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Deletar mensagem de sequência
router.delete('/sequences/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        await dbUtils.run('DELETE FROM sequence_messages WHERE id = ?', [id]);
        
        console.log(`✅ Mensagem de sequência deletada: ID ${id}`);
        res.json({ success: true, message: 'Mensagem de sequência deletada com sucesso' });
    } catch (error) {
        console.error('Erro ao deletar mensagem de sequência:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// ===== ROTAS PARA CONFIGURAÇÕES DE FLUXO =====

// Listar configurações de fluxo
router.get('/configs', authenticateToken, async (req, res) => {
    try {
        const configs = await dbUtils.all(`
            SELECT * FROM fluxo_configs 
            ORDER BY categoria ASC
        `);
        
        res.json({ success: true, data: configs });
    } catch (error) {
        console.error('Erro ao listar configurações de fluxo:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Atualizar configuração de fluxo
router.put('/configs/:categoria', authenticateToken, async (req, res) => {
    try {
        const { categoria } = req.params;
        const { nome, descricao, ativo, intervalo_padrao } = req.body;
        
        await dbUtils.run(`
            UPDATE fluxo_configs 
            SET nome = ?, descricao = ?, ativo = ?, intervalo_padrao = ?, updated_at = CURRENT_TIMESTAMP
            WHERE categoria = ?
        `, [nome, descricao, ativo, intervalo_padrao, categoria]);
        
        console.log(`✅ Configuração de fluxo atualizada: ${categoria}`);
        res.json({ success: true, message: 'Configuração atualizada com sucesso' });
    } catch (error) {
        console.error('Erro ao atualizar configuração de fluxo:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// ===== ROTAS PARA LOGS DE AUTOMAÇÃO =====

// Listar logs de automação
router.get('/logs', authenticateToken, async (req, res) => {
    try {
        const { lead_id, limit = 50, offset = 0 } = req.query;
        
        let whereClause = '';
        let params = [];
        
        if (lead_id) {
            whereClause = 'WHERE l.lead_id = ?';
            params.push(lead_id);
        }
        
        const logs = await dbUtils.all(`
            SELECT 
                al.*,
                l.nome as lead_nome,
                l.telefone as lead_telefone,
                sm.categoria,
                sm.ordem
            FROM automation_logs al
            LEFT JOIN leads l ON al.lead_id = l.id
            LEFT JOIN sequence_messages sm ON al.sequence_message_id = sm.id
            ${whereClause}
            ORDER BY al.created_at DESC
            LIMIT ? OFFSET ?
        `, [...params, parseInt(limit), parseInt(offset)]);
        
        res.json({ success: true, data: logs });
    } catch (error) {
        console.error('Erro ao listar logs de automação:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Criar log de automação
router.post('/logs', authenticateToken, async (req, res) => {
    try {
        const { lead_id, sequence_message_id, mensagem, status, erro_detalhes } = req.body;
        
        if (!lead_id || !sequence_message_id || !mensagem || !status) {
            return res.status(400).json({ 
                success: false, 
                message: 'Lead ID, Sequence Message ID, mensagem e status são obrigatórios' 
            });
        }
        
        const result = await dbUtils.run(`
            INSERT INTO automation_logs (lead_id, sequence_message_id, mensagem, status, erro_detalhes)
            VALUES (?, ?, ?, ?, ?)
        `, [lead_id, sequence_message_id, mensagem, status, erro_detalhes || null]);
        
        console.log(`✅ Log de automação criado: Lead ${lead_id} - Status: ${status}`);
        res.json({ 
            success: true, 
            message: 'Log de automação criado com sucesso',
            data: { id: result.lastID }
        });
    } catch (error) {
        console.error('Erro ao criar log de automação:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// ===== ROTAS PARA ESTATÍSTICAS =====

// Estatísticas gerais do sistema de fluxo
router.get('/stats', authenticateToken, async (req, res) => {
    try {
        const stats = await dbUtils.get(`
            SELECT 
                (SELECT COUNT(*) FROM leads) as total_leads,
                (SELECT COUNT(*) FROM leads WHERE status = 'ativo') as leads_ativos,
                (SELECT COUNT(*) FROM leads WHERE status = 'pausado') as leads_pausados,
                (SELECT COUNT(*) FROM sequence_messages WHERE ativo = 1) as mensagens_ativas,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'enviado') as mensagens_enviadas,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'falha') as mensagens_falharam,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'enviado' AND DATE(created_at) = DATE('now')) as mensagens_hoje,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'falha' AND DATE(created_at) = DATE('now')) as falhas_hoje
        `);
        
        res.json({ success: true, data: stats });
    } catch (error) {
        console.error('Erro ao obter estatísticas:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// ===== ROTAS PARA AUTOMAÇÃO =====

// Pausar automação para um lead
router.post('/leads/:id/pause', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const automationService = require('../services/automationService');
        
        await automationService.pausarAutomação(id);
        
        res.json({ success: true, message: 'Automação pausada com sucesso' });
    } catch (error) {
        console.error('Erro ao pausar automação:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Retomar automação para um lead
router.post('/leads/:id/resume', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const automationService = require('../services/automationService');
        
        await automationService.retomarAutomação(id);
        
        res.json({ success: true, message: 'Automação retomada com sucesso' });
    } catch (error) {
        console.error('Erro ao retomar automação:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Alterar categoria de um lead
router.put('/leads/:id/category', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { categoria } = req.body;
        const automationService = require('../services/automationService');
        
        if (!categoria) {
            return res.status(400).json({ success: false, message: 'Categoria é obrigatória' });
        }
        
        await automationService.alterarCategoria(id, categoria);
        
        res.json({ success: true, message: 'Categoria alterada com sucesso' });
    } catch (error) {
        console.error('Erro ao alterar categoria:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Executar processamento manual
router.post('/automation/process', authenticateToken, async (req, res) => {
    try {
        const automationService = require('../services/automationService');
        
        await automationService.processarMensagensPendentes();
        
        res.json({ success: true, message: 'Processamento executado com sucesso' });
    } catch (error) {
        console.error('Erro ao executar processamento:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

// Obter estatísticas de automação
router.get('/automation/stats', authenticateToken, async (req, res) => {
    try {
        const automationService = require('../services/automationService');
        
        const stats = await automationService.obterEstatisticas();
        
        res.json({ success: true, data: stats });
    } catch (error) {
        console.error('Erro ao obter estatísticas de automação:', error);
        res.status(500).json({ success: false, message: 'Erro interno do servidor' });
    }
});

module.exports = router;
