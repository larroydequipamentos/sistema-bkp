const express = require('express');
const router = express.Router();
const { authenticateToken, requireAgentOrAdmin } = require('../middleware/auth');
const { db, dbUtils } = require('../database/database');

// Importar PostgreSQL
const postgres = require('../database/postgres');
const getPrismaClient = postgres.getPrismaClient;

// POST /api/leads - Criar um novo lead
router.post('/', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 Rota POST /api/leads chamada');
  console.log('📝 Dados recebidos:', req.body);
  
  try {
    const { conversation_id, contact_name, contact_number, sequence_id, current_step, status } = req.body;
    
    // Validar dados obrigatórios
    if (!conversation_id || !contact_number || !sequence_id || !current_step) {
      return res.status(400).json({
        success: false,
        message: 'Dados obrigatórios: conversation_id, contact_number, sequence_id, current_step'
      });
    }
    
    // Usar PostgreSQL
    const prisma = getPrismaClient();
      
      // Verificar se o contato já existe no sistema de leads
      const existingLead = await prisma.lead.findFirst({
        where: {
          contactNumber: contact_number,
          status: 'ACTIVE'
        }
      });
      
      if (existingLead) {
        return res.status(400).json({
          success: false,
          message: 'Este contato já está ativo em um fluxo de automação'
        });
      }
      
      // Buscar informações da sequência
      console.log(`🔍 Buscando sequência ID: ${sequence_id}`);
      const sequence = await prisma.automationSequence.findFirst({
        where: {
          id: parseInt(sequence_id),
          ativo: true
        }
      });
      
      console.log(`📋 Sequência encontrada:`, sequence);
      
      if (!sequence) {
        console.log(`❌ Sequência não encontrada ou inativa`);
        return res.status(404).json({
          success: false,
          message: 'Sequência não encontrada ou inativa'
        });
      }
      
      // Criar o lead
      console.log(`🚀 Criando lead com dados:`, {
        conversation_id,
        contact_name,
        contact_number,
        sequence_id,
        current_step,
        status: status || 'active'
      });
      
      const result = await prisma.lead.create({
        data: {
          contactName: contact_name,
          contactNumber: contact_number,
          status: status || 'ACTIVE',
          conversationId: parseInt(conversation_id),
          sequenceId: parseInt(sequence_id),
          currentStep: parseInt(current_step)
        }
      });
      
      console.log(`✅ Lead criado com ID: ${result.id}`);
      
      // Iniciar o envio da primeira mensagem
      try {
        await startLeadAutomation(result.id, conversation_id, contact_number, sequence_id, current_step);
      } catch (error) {
        console.error('❌ Erro ao iniciar automação do lead:', error);
        // Não falhar a criação do lead por causa do erro de automação
      }
      
      res.json({
        success: true,
        message: 'Lead adicionado ao fluxo com sucesso',
        data: {
          id: result.id,
          name: result.contactName,
          phone: result.contactNumber,
          status: result.status
        }
      });
    
  } catch (error) {
    console.error('❌ Erro ao criar lead:', error);
    console.error('❌ Stack trace:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// GET /api/leads/with-sequences - Listar leads com informações das sequências
router.get('/with-sequences', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🔍 Rota /api/leads/with-sequences chamada');
  try {
    console.log('👥 Carregando leads com informações de sequências...');
    
    let leads;
    
    // Usar PostgreSQL
    const prisma = getPrismaClient();
    
    const leadsData = await prisma.lead.findMany({
      where: {
        status: {
          not: 'CANCELLED'
        }
      },
      include: {
        conversation: {
          select: {
            id: true,
            contactName: true,
            contactNumber: true
          }
        },
        automationLogs: {
          where: {
            status: 'sent'
          },
          select: {
            id: true,
            mensagem: true,
            createdAt: true
          },
          orderBy: {
            createdAt: 'desc'
          },
          take: 1
        }
      },
      orderBy: [
        { updatedAt: 'desc' },
        { createdAt: 'desc' }
      ]
    });
    
    // Transformar dados para o formato esperado pelo frontend
    leads = leadsData.map(lead => ({
      id: lead.id,
      nome: lead.contactName || 'N/A',
      telefone: lead.contactNumber,
      categoria: 'N/A', // Não temos categoria no Lead
      interesse: 'N/A', // Não temos interesse no Lead
      status: lead.status,
      created_at: lead.createdAt,
      updated_at: lead.updatedAt,
      sequence_name: 'N/A', // Não temos relação direta com sequence
      sequence_id: lead.sequenceId,
      total_steps: 0, // Não temos informação de steps
      current_step: lead.currentStep,
      last_message: lead.automationLogs?.[0]?.mensagem || null
    }));
    
    console.log(`✅ Encontrados ${leads.length} leads`);
    
    res.json({
      success: true,
      data: leads
    });
    
  } catch (error) {
    console.error('❌ Erro ao carregar leads:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// GET /api/leads/:id/details - Detalhes completos de um lead
router.get('/:id/details', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const leadId = parseInt(req.params.id);
    console.log('👁️ Carregando detalhes do lead:', leadId);
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    // Buscar lead com informações relacionadas
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: {
        conversation: {
          select: {
            id: true,
            contactName: true,
            contactNumber: true
          }
        },
        automationLogs: {
          select: {
            id: true,
            mensagem: true,
            status: true,
            createdAt: true
          },
          orderBy: {
            createdAt: 'desc'
          }
        }
      }
    });
    
    if (!lead) {
      console.log(`❌ Lead ${leadId} não encontrado no PostgreSQL`);
      return res.status(404).json({
        success: false,
        message: 'Lead não encontrado'
      });
    }
    
    // Contar mensagens enviadas
    const sentMessages = lead.automationLogs.filter(log => log.status === 'sent').length;
    
    // Formatar resposta para compatibilidade com frontend
    const leadDetails = {
      id: lead.id,
      nome: lead.contactName,
      telefone: lead.contactNumber,
      status: lead.status,
      sequence_id: lead.sequenceId,
      sequence_name: 'N/A', // Não temos relação direta com sequence
      current_step: lead.currentStep,
      total_steps: 0, // Não temos informação de steps
      mensagens_enviadas: sentMessages,
      created_at: lead.createdAt,
      updated_at: lead.updatedAt,
      conversation_id: lead.conversationId
    };
    
    console.log('✅ Detalhes do lead carregados do PostgreSQL');
    
    res.json({
      success: true,
      data: leadDetails
    });
    
  } catch (error) {
    console.error('❌ Erro ao carregar detalhes do lead:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

// GET /api/leads/:id/messages - Histórico de mensagens de um lead
router.get('/:id/messages', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const leadId = parseInt(req.params.id);
    console.log('📜 Carregando histórico de mensagens do lead:', leadId);
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    const messages = await prisma.automationLog.findMany({
      where: {
        leadId: leadId
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
    
    console.log(`✅ Encontradas ${messages.length} mensagens no histórico do PostgreSQL`);
    
    // Formatar para compatibilidade com frontend
    const formattedMessages = messages.map(msg => ({
      id: msg.id,
      lead_id: msg.leadId,
      mensagem: msg.mensagem,
      status: msg.status,
      created_at: msg.createdAt,
      sequence_name: 'N/A' // Não temos relação direta com sequence
    }));
    
    res.json({
      success: true,
      data: formattedMessages
    });
    
  } catch (error) {
    console.error('❌ Erro ao carregar histórico de mensagens:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

// PUT /api/leads/:id/pause - Pausar lead na sequência
router.put('/:id/pause', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const leadId = parseInt(req.params.id);
    console.log('⏸️ Pausando lead:', leadId);
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    await prisma.lead.update({
      where: { id: leadId },
      data: {
        status: 'PAUSED',
        updatedAt: new Date()
      }
    });
    
    console.log('✅ Lead pausado com sucesso no PostgreSQL');
    
    res.json({
      success: true,
      message: 'Lead pausado com sucesso'
    });
    
  } catch (error) {
    console.error('❌ Erro ao pausar lead:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

// PUT /api/leads/:id/resume - Retomar lead na sequência
router.put('/:id/resume', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const leadId = parseInt(req.params.id);
    console.log('▶️ Retomando lead:', leadId);
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    await prisma.lead.update({
      where: { id: leadId },
      data: {
        status: 'ACTIVE',
        updatedAt: new Date()
      }
    });
    
    console.log('✅ Lead retomado com sucesso no PostgreSQL');
    
    res.json({
      success: true,
      message: 'Lead retomado com sucesso'
    });
    
  } catch (error) {
    console.error('❌ Erro ao retomar lead:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

// GET /api/leads/stats - Estatísticas dos leads
router.get('/stats', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    console.log('📊 Carregando estatísticas dos leads...');
    
    const prisma = getPrismaClient();
    
    // Total de leads
    const totalLeads = await prisma.lead.count();
    
    // Leads ativos
    const activeLeads = await prisma.lead.count({
      where: { status: 'active' }
    });
    
    // Total de mensagens enviadas
    const totalMessages = await prisma.automationLog.count({
      where: { status: 'sent' }
    });
    
    // Sequências ativas
    const activeSequences = await prisma.sequence.count({
      where: { isActive: true }
    });
    
    // Leads por categoria
    const leadsByCategory = await prisma.lead.groupBy({
      by: ['category'],
      where: {
        status: {
          not: 'CANCELLED'
        }
      },
      _count: {
        id: true
      }
    });
    
    // Leads por status
    const leadsByStatus = await prisma.lead.groupBy({
      by: ['status'],
      _count: {
        id: true
      }
    });
    
    const stats = {
      total_leads: totalLeads,
      active_leads: activeLeads,
      total_messages: totalMessages,
      active_sequences: activeSequences,
      by_category: leadsByCategory.map(item => ({
        categoria: item.category,
        count: item._count.id
      })),
      by_status: leadsByStatus.map(item => ({
        status: item.status,
        count: item._count.id
      }))
    };
    
    console.log('✅ Estatísticas dos leads carregadas');
    
    res.json({
      success: true,
      data: stats
    });
    
  } catch (error) {
    console.error('❌ Erro ao carregar estatísticas dos leads:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// GET /api/leads/conversation/:conversationId - Verificar se existe lead para uma conversa
router.get('/conversation/:conversationId', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  try {
    const conversationId = req.params.conversationId;
    console.log('🔍 Verificando lead para conversa:', conversationId);
    
    // Primeiro buscar a conversa para obter o número do contato
    const conversation = await dbUtils.get(`
      SELECT contact_number FROM conversations WHERE id = ?
    `, [conversationId]);
    
    if (!conversation) {
      return res.json({ success: true, lead: null });
    }
    
    // Buscar lead por telefone
    const lead = await dbUtils.get(`
      SELECT * FROM leads
      WHERE telefone = ? AND status = 'ativo'
    `, [conversation.contact_number]);
    
    if (lead) {
      console.log('✅ Lead encontrado:', lead);
      res.json({
        success: true,
        lead: lead
      });
    } else {
      console.log('ℹ️ Nenhum lead ativo encontrado para esta conversa');
      res.json({
        success: true,
        lead: null
      });
    }
    
  } catch (error) {
    console.error('❌ Erro ao verificar lead da conversa:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Função para iniciar a automação de um lead
async function startLeadAutomation(leadId, conversationId, contactNumber, sequenceId, currentStep) {
  console.log(`🚀 Iniciando automação para lead ${leadId}, passo ${currentStep}`);
  
  try {
    // Verificar se WhatsApp está conectado antes de iniciar
    const whatsappService = require('../services/whatsapp');
    console.log('🔍 Verificando status do WhatsApp...');
    
    // Aguardar WhatsApp estar pronto (máximo 30 segundos)
    try {
      await whatsappService.waitForReady(30000);
      console.log('✅ WhatsApp está pronto para automação!');
    } catch (waitError) {
      console.error('❌ WhatsApp não ficou pronto:', waitError.message);
      throw new Error('WhatsApp não está disponível para envio de mensagens');
    }
    
    // Buscar o passo atual da sequência
    const step = await dbUtils.get(`
      SELECT ass.*, f.mensagem1, f.mensagem2, f.mensagem3, f.mensagem4, f.mensagem5
      FROM automation_sequence_steps ass
      LEFT JOIN flows f ON ass.flow_id = f.id
      WHERE ass.sequence_id = ? AND ass.step_order = ? AND ass.ativo = 1
    `, [sequenceId, currentStep]);
    
    if (!step) {
      console.log(`❌ Passo ${currentStep} não encontrado para sequência ${sequenceId}`);
      return;
    }
    
    // Buscar nome do contato para substituição
    const lead = await dbUtils.get(`
      SELECT nome FROM leads WHERE telefone = ?
    `, [contactNumber]);
    
    const contactName = lead ? lead.nome : null;
    
    // Enviar TODAS as mensagens do fluxo atual
    const messages = [
      step.mensagem1,
      step.mensagem2,
      step.mensagem3,
      step.mensagem4,
      step.mensagem5
    ].filter(msg => msg && msg.trim() !== ''); // Filtrar mensagens vazias
    
    console.log(`📝 Enviando ${messages.length} mensagens do fluxo ${step.flow_id} para ${contactNumber}`);
    
    // Calcular intervalo em minutos
    const intervalMinutes = (step.intervalo_dias * 24 * 60) + (step.intervalo_horas * 60) + step.intervalo_minutos;
    
    // Função para enviar todas as mensagens do passo sequencialmente
    const sendAllMessages = async () => {
      console.log(`📝 [LEAD ${leadId}] Enviando ${messages.length} mensagens do fluxo ${step.flow_id} sequencialmente para ${contactName || contactNumber}`);
      
      for (let i = 0; i < messages.length; i++) {
        const message = messages[i];
        const messageNumber = i + 1;
        
        console.log(`📱 [LEAD ${leadId}] Preparando mensagem ${messageNumber}/${messages.length}...`);
        console.log(`📝 [LEAD ${leadId}] Conteúdo: ${message.substring(0, 50)}...`);
        
        try {
          // Simular tempo de preparação da mensagem
          await new Promise(resolve => setTimeout(resolve, 500));
          
          await sendMessageWithTyping(contactNumber, message, contactName);
          
          // Atualizar contador de mensagens enviadas
          await dbUtils.run(`
            UPDATE leads 
            SET mensagens_enviadas = mensagens_enviadas + 1
            WHERE id = ?
          `, [leadId]);
          
          console.log(`✅ [LEAD ${leadId}] Mensagem ${messageNumber}/${messages.length} enviada com sucesso para ${contactName || contactNumber}`);
          
          // Pausa natural entre mensagens (3-5 segundos) para parecer humano
          if (i < messages.length - 1) {
            const pauseMs = Math.random() * 2000 + 3000; // 3-5 segundos
            console.log(`⏳ [LEAD ${leadId}] Pausa de ${Math.round(pauseMs/1000)}s antes da próxima mensagem...`);
            await new Promise(resolve => setTimeout(resolve, pauseMs));
          }
          
        } catch (sendError) {
          console.error(`❌ [LEAD ${leadId}] Erro ao enviar mensagem ${messageNumber}:`, sendError.message);
          // Continuar com a próxima mensagem mesmo se uma falhar
        }
      }
      
      console.log(`✅ [LEAD ${leadId}] Todas as ${messages.length} mensagens do fluxo ${step.flow_id} foram processadas para ${contactName || contactNumber}`);
    };
    
    // Agendar ou enviar imediatamente baseado no intervalo
    if (intervalMinutes === 0) {
      // Se intervalo for 0, enviar imediatamente
      console.log(`⚡ Enviando mensagens imediatamente (intervalo = 0)`);
      await sendAllMessages();
    } else {
      // Se intervalo for > 0, agendar
      const delayMs = intervalMinutes * 60 * 1000; // Converter para milissegundos
      console.log(`⏰ Agendando envio das ${messages.length} mensagens para ${Math.round(intervalMinutes)} minutos`);
      
      setTimeout(async () => {
        await sendAllMessages();
      }, delayMs);
    }
    
    // Atualizar o lead para o próximo passo
    const nextStep = parseInt(currentStep) + 1;
    
    // Verificar se há próximo passo
    const nextStepExists = await dbUtils.get(`
      SELECT id FROM automation_sequence_steps 
      WHERE sequence_id = ? AND step_order = ? AND ativo = 1
    `, [sequenceId, nextStep]);
    
    if (nextStepExists) {
      // Calcular próximo envio baseado nos intervalos
      const intervalMinutes = (step.intervalo_dias * 24 * 60) + (step.intervalo_horas * 60) + step.intervalo_minutos;
      const nextSendTime = new Date(Date.now() + (intervalMinutes * 60 * 1000));
      
      console.log(`⏰ Próxima mensagem agendada para: ${nextSendTime.toLocaleString()}`);
      
      // Atualizar lead para próximo passo
      await dbUtils.run(`
        UPDATE leads 
        SET interesse = ?, proximo_contato = ?, updated_at = datetime('now')
        WHERE id = ?
      `, [`Passo ${nextStep} da sequência ${sequenceId}`, nextSendTime.toISOString(), leadId]);
      
      // Agendar próxima mensagem
      scheduleNextMessage(leadId, conversationId, contactNumber, sequenceId, nextStep, nextSendTime);
      
    } else {
      // Sequência finalizada
      console.log(`✅ Sequência finalizada para lead ${leadId}`);
      await dbUtils.run(`
        UPDATE leads 
        SET status = 'finalizado', interesse = ?, updated_at = datetime('now')
        WHERE id = ?
      `, [`Sequência ${sequenceId} finalizada`, leadId]);
    }
    
  } catch (error) {
    console.error('❌ Erro na automação do lead:', error);
    
    // Não fazer throw para evitar travamento do servidor
    // Apenas logar o erro e continuar
    console.log('⚠️ Continuando execução apesar do erro na automação');
    
    // Opcionalmente, marcar o lead como com erro
    try {
      await dbUtils.run(`
        UPDATE leads 
        SET status = 'erro', interesse = ?, updated_at = datetime('now')
        WHERE id = ?
      `, [`Erro na automação: ${error.message}`, leadId]);
    } catch (updateError) {
      console.error('❌ Erro ao atualizar status do lead:', updateError.message);
    }
  }
}

// Função para formatar telefone
function formatarTelefone(telefone) {
  // Remove todos os caracteres não numéricos
  let numero = telefone.replace(/\D/g, '');
  
  // Adiciona código do país se não tiver
  if (!numero.startsWith('55')) {
    numero = '55' + numero;
  }
  
  return numero;
}

// Função para enviar mensagem com simulação de digitação
async function sendMessageWithTyping(contactNumber, message, contactName = null) {
  try {
    // Formatar número de telefone
    const formattedNumber = formatarTelefone(contactNumber);
    console.log(`📞 Número formatado: ${contactNumber} → ${formattedNumber}`);
    // Substituir {{nome}} pelo primeiro nome do contato
    let processedMessage = message;
    if (contactName && message.includes('{{nome}}')) {
      const firstName = contactName.split(' ')[0].trim(); // Pegar apenas o primeiro nome
      const capitalizedFirstName = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase();
      processedMessage = message.replace(/\{\{nome\}\}/g, capitalizedFirstName);
      console.log(`🔄 Substituindo {{nome}} por "${capitalizedFirstName}"`);
    }
    
    // Substituir {{bom-dia}} pela saudação apropriada
    if (processedMessage.includes('{{bom-dia}}')) {
      const now = new Date();
      const hour = now.getHours();
      let saudacao;
      
      if (hour >= 6 && hour < 12) {
        saudacao = 'Bom dia';
      } else if (hour >= 12 && hour < 18) {
        saudacao = 'Boa tarde';
      } else {
        saudacao = 'Boa noite';
      }
      
      processedMessage = processedMessage.replace(/\{\{bom-dia\}\}/g, saudacao);
      console.log(`🔄 Substituindo {{bom-dia}} por "${saudacao}"`);
    }
    
    // Verificar se é mensagem com mídia
    const mediaMatch = processedMessage.match(/^\/arquivos\/(.+?)\s*=\s*(.+)$/);
    let messageType = 'text';
    let content = processedMessage;
    let caption = null;
    
    if (mediaMatch) {
      const [, mediaPath, mediaCaption] = mediaMatch;
      messageType = 'media';
      
      console.log(`🎬 Mídia detectada! Caminho: ${mediaPath}, Legenda: ${mediaCaption}`);
      
      // Corrigir caminho do arquivo - adicionar 'public/' se necessário
      if (!mediaPath.startsWith('public/')) {
        content = `public/${mediaPath}`;
      } else {
        content = mediaPath;
      }
      
      caption = mediaCaption;
      
      console.log(`🔧 Caminho final da mídia: ${content}`);
      console.log(`📝 Legenda final: ${caption}`);
      
      // Determinar tipo de mídia e tempo de espera
      const fileExtension = mediaPath.toLowerCase().split('.').pop();
      let mediaType = 'arquivo';
      
      if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(fileExtension)) {
        mediaType = 'imagem';
      } else if (['mp4', 'avi', 'mov', 'wmv', '3gp'].includes(fileExtension)) {
        mediaType = 'vídeo';
      }
      
      console.log(`📎 Enviando ${mediaType}: ${content} com legenda: ${mediaCaption}`);
    }
    
    // Simular digitação com pausa realista entre caracteres (apenas para texto)
    if (messageType === 'text') {
      const typingDelay = 100; // 0.1 segundos por tecla
      const totalTypingTime = processedMessage.length * typingDelay;
      
      console.log(`⌨️ Simulando digitação por ${totalTypingTime}ms (${processedMessage.length} caracteres a 0.1s por tecla)...`);
      
      // Aguardar o tempo de digitação
      await new Promise(resolve => setTimeout(resolve, totalTypingTime));
    }
    
    // Enviar mensagem via WhatsApp Service
    const whatsappService = require('../services/whatsapp');
    const SYSTEM_USER_ID = 1; // ID do admin
    
    // Aguardar WhatsApp estar pronto antes de enviar
    await whatsappService.waitForReady(30000);
    
    await whatsappService.sendMessage(
      SYSTEM_USER_ID,
      formattedNumber,
      false, // isGroup = false para contatos individuais
      content,
      messageType,
      caption
    );
    
    console.log(`✅ Mensagem enviada para ${contactNumber}: ${messageType === 'media' ? `[Mídia] ${caption}` : processedMessage.substring(0, 50)}...`);
    
    // Intervalo aleatório entre mensagens (2-3 segundos)
    const randomInterval = Math.random() * 1000 + 2000; // 2000-3000ms
    console.log(`⏳ Aguardando ${Math.round(randomInterval)}ms antes da próxima mensagem...`);
    await new Promise(resolve => setTimeout(resolve, randomInterval));
    
  } catch (error) {
    console.error('❌ Erro ao enviar mensagem:', error);
    throw error;
  }
}

// Função para agendar próxima mensagem
function scheduleNextMessage(leadId, conversationId, contactNumber, sequenceId, nextStep, nextSendTime) {
  const delay = nextSendTime.getTime() - Date.now();
  
  if (delay > 0) {
    console.log(`⏰ Agendando próxima mensagem em ${Math.round(delay / 1000 / 60)} minutos`);
    
    setTimeout(async () => {
      try {
        await startLeadAutomation(leadId, conversationId, contactNumber, sequenceId, nextStep);
      } catch (error) {
        console.error('❌ Erro na mensagem agendada:', error);
      }
    }, delay);
  } else {
    // Se o tempo já passou, enviar imediatamente
    console.log(`⚡ Enviando mensagem imediatamente (tempo já passou)`);
    startLeadAutomation(leadId, conversationId, contactNumber, sequenceId, nextStep);
  }
}

// PUT /api/leads/:id - Atualizar um lead
router.put('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('✏️ Rota PUT /api/leads/:id chamada');
  console.log('📝 Dados recebidos:', req.body);
  
  try {
    const leadId = parseInt(req.params.id);
    const { nome, telefone, status, notas, contactName, contactNumber } = req.body;
    
    // Aceitar tanto nome/telefone quanto contactName/contactNumber
    const finalName = nome || contactName;
    const finalPhone = telefone || contactNumber;
    
    console.log(`🔍 Tentando atualizar lead ID: ${leadId}`);
    console.log(`📝 Nome: ${finalName}, Telefone: ${finalPhone}, Status: ${status}`);
    
    // Validar dados obrigatórios
    if (!finalName || !finalPhone || !status) {
      return res.status(400).json({
        success: false,
        message: 'Dados obrigatórios: nome (ou contactName), telefone (ou contactNumber), status'
      });
    }
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    // Verificar se o lead existe
    const existingLead = await prisma.lead.findUnique({
      where: { id: leadId }
    });
    
    if (!existingLead) {
      console.log(`❌ Lead ${leadId} não encontrado no PostgreSQL`);
      return res.status(404).json({
        success: false,
        message: 'Lead não encontrado'
      });
    }
    
    console.log(`✅ Lead encontrado:`, existingLead.contactName);
    
    // Mapear status para enum do Prisma
    const statusMap = {
      'ativo': 'ACTIVE',
      'active': 'ACTIVE',
      'ACTIVE': 'ACTIVE',
      'pausado': 'PAUSED',
      'paused': 'PAUSED',
      'PAUSED': 'PAUSED',
      'concluido': 'COMPLETED',
      'completed': 'COMPLETED',
      'COMPLETED': 'COMPLETED',
      'cancelado': 'CANCELLED',
      'cancelled': 'CANCELLED',
      'CANCELLED': 'CANCELLED'
    };
    
    const mappedStatus = statusMap[status] || status.toUpperCase();
    
    console.log(`🔄 Status mapeado: ${status} → ${mappedStatus}`);
    
    // Atualizar lead no PostgreSQL
    const updatedLead = await prisma.lead.update({
      where: { id: leadId },
      data: {
        contactName: finalName,
        contactNumber: finalPhone,
        status: mappedStatus
        // notas não existe no schema do Prisma, seria necessário adicionar
      }
    });
    
    console.log(`✅ Lead ${leadId} atualizado com sucesso no PostgreSQL`);
    
    res.json({
      success: true,
      message: 'Lead atualizado com sucesso',
      data: {
        id: updatedLead.id,
        nome: updatedLead.contactName,
        telefone: updatedLead.contactNumber,
        status: updatedLead.status
      }
    });
    
  } catch (error) {
    console.error('❌ Erro ao atualizar lead:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

// DELETE /api/leads/:id - Deletar um lead
router.delete('/:id', authenticateToken, requireAgentOrAdmin, async (req, res) => {
  console.log('🗑️ Rota DELETE /api/leads/:id chamada');
  
  try {
    const leadId = parseInt(req.params.id);
    console.log(`🔍 Tentando deletar lead ID: ${leadId}`);
    
    // Usar PostgreSQL/Prisma
    const prisma = getPrismaClient();
    
    // Verificar se o lead existe
    const existingLead = await prisma.lead.findUnique({
      where: { id: leadId }
    });
    
    if (!existingLead) {
      console.log(`❌ Lead ${leadId} não encontrado no PostgreSQL`);
      return res.status(404).json({
        success: false,
        message: 'Lead não encontrado'
      });
    }
    
    console.log(`✅ Lead encontrado:`, existingLead.contactName);
    
    // Deletar lead (isso também deletará automationLogs por cascade)
    await prisma.lead.delete({
      where: { id: leadId }
    });
    
    console.log(`✅ Lead ${leadId} deletado com sucesso do PostgreSQL`);
    
    res.json({
      success: true,
      message: 'Lead deletado com sucesso'
    });
    
  } catch (error) {
    console.error('❌ Erro ao deletar lead:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor: ' + error.message
    });
  }
});

module.exports = router;
module.exports.startLeadAutomation = startLeadAutomation;
