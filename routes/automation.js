const express = require('express');
const router = express.Router();
const { dbUtils } = require('../database/database');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { startLeadAutomation } = require('./leads');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// Sistema de automação independente - sem autenticação
// Este sistema funciona "invisível" para o usuário

// Função para enviar mensagem via automação (bypass de autenticação)
async function sendAutomationMessage(contactNumber, message, contactName = null) {
  try {
    console.log(`🤖 [AUTOMATION] Enviando mensagem para ${contactNumber}: ${message.substring(0, 50)}...`);
    
    // Formatar número de telefone
    const formattedNumber = formatarTelefone(contactNumber);
    console.log(`📞 [AUTOMATION] Número formatado: ${contactNumber} → ${formattedNumber}`);
    
    // Substituir {{nome}} pelo primeiro nome do contato
    let processedMessage = message;
    if (contactName && message.includes('{{nome}}')) {
      const firstName = contactName.split(' ')[0].trim();
      const capitalizedFirstName = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase();
      processedMessage = message.replace(/\{\{nome\}\}/g, capitalizedFirstName);
      console.log(`🔄 [AUTOMATION] Substituindo {{nome}} por "${capitalizedFirstName}"`);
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
      console.log(`🔄 [AUTOMATION] Substituindo {{bom-dia}} por "${saudacao}"`);
    }
    
    // Verificar se é mensagem com mídia
    const mediaMatch = processedMessage.match(/^\/arquivos\/(.+?)\s*=\s*(.+)$/);
    let messageType = 'text';
    let content = processedMessage;
    let caption = null;
    
    if (mediaMatch) {
      const [, mediaPath, mediaCaption] = mediaMatch;
      messageType = 'media';
      content = mediaPath;
      caption = mediaCaption;
      
      // Determinar tipo de mídia
      const fileExtension = mediaPath.toLowerCase().split('.').pop();
      let mediaType = 'arquivo';
      
      if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(fileExtension)) {
        mediaType = 'imagem';
      } else if (['mp4', 'avi', 'mov', 'wmv', '3gp'].includes(fileExtension)) {
        mediaType = 'vídeo';
      }
      
      console.log(`📎 [AUTOMATION] Enviando ${mediaType}: ${mediaPath} com legenda: ${mediaCaption}`);
    }
    
    // Simular digitação com pausa realista entre caracteres (apenas para texto)
    if (messageType === 'text') {
      const typingDelay = 10; // 0.01 segundos (mais realista)
      const totalTypingTime = processedMessage.length * typingDelay;
      
      console.log(`⌨️ [AUTOMATION] Simulando digitação por ${totalTypingTime}ms (${processedMessage.length} caracteres)...`);
      
      // Aguardar o tempo de digitação
      await new Promise(resolve => setTimeout(resolve, totalTypingTime));
    }
    
    // Enviar mensagem via WhatsApp Service (sistema interno)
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
    
    console.log(`✅ [AUTOMATION] Mensagem enviada para ${contactNumber}: ${messageType === 'media' ? `[Mídia] ${caption}` : processedMessage.substring(0, 50)}...`);
    
    // Intervalo aleatório entre mensagens (2-3 segundos)
    const randomInterval = Math.random() * 1000 + 2000; // 2000-3000ms
    console.log(`⏳ [AUTOMATION] Aguardando ${Math.round(randomInterval)}ms antes da próxima mensagem...`);
    await new Promise(resolve => setTimeout(resolve, randomInterval));
    
  } catch (error) {
    console.error('❌ [AUTOMATION] Erro ao enviar mensagem:', error);
    throw error;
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


// Rota para criar lead e iniciar automação (sem autenticação)
router.post('/leads', async (req, res) => {
  try {
    console.log('🤖 [AUTOMATION] Rota POST /api/automation/leads chamada');
    console.log('📝 [AUTOMATION] Dados recebidos:', req.body);
    
    const { conversation_id, contact_number, contact_name, sequence_id, current_step, status } = req.body;
    
    // Validar dados obrigatórios
    if (!conversation_id || !contact_number || !sequence_id || !current_step) {
      return res.status(400).json({
        success: false,
        message: 'Dados obrigatórios: conversation_id, contact_number, sequence_id, current_step'
      });
    }
    
    // Buscar sequência
    const sequence = await dbUtils.get('SELECT * FROM automation_sequences WHERE id = ?', [sequence_id]);
    if (!sequence) {
      return res.status(404).json({
        success: false,
        message: 'Sequência não encontrada'
      });
    }
    
    console.log('🚀 [AUTOMATION] Criando lead com dados:', {
      conversation_id,
      contact_name,
      contact_number,
      sequence_id,
      current_step,
      status
    });
    
    // Verificar se já existe lead ativo para este contato (usando PostgreSQL/Prisma)
    const existingLead = await prisma.lead.findFirst({
      where: {
        contactNumber: contact_number,
        status: {
          in: ['ACTIVE', 'PAUSED'] // Status válidos do enum LeadStatus
        }
      }
    });
    
    if (existingLead) {
      console.log(`⚠️ [AUTOMATION] Lead já existe: ID ${existingLead.id}, Status: ${existingLead.status}`);
      return res.status(409).json({
        success: false,
        message: 'Já existe um lead ativo para este contato',
        leadId: existingLead.id,
        status: existingLead.status
      });
    }
    
    // Criar lead usando PostgreSQL/Prisma
    const leadCriado = await prisma.lead.create({
      data: {
        conversationId: conversation_id,
        contactName: contact_name,
        contactNumber: contact_number,
        sequenceId: sequence_id,
        currentStep: current_step,
        status: status === 'active' ? 'ACTIVE' : (status === 'paused' ? 'PAUSED' : 'ACTIVE') // Mapear para enum
      }
    });
    
    const leadId = leadCriado.id;
    console.log(`✅ [AUTOMATION] Lead criado no PostgreSQL com ID: ${leadId}, Status: ${leadCriado.status}`);
    
    // Iniciar automação em background (não aguardar)
    setImmediate(async () => {
      try {
        await startLeadAutomation(leadId, conversation_id, contact_number, sequence_id, current_step);
      } catch (error) {
        console.error('❌ [AUTOMATION] Erro na automação em background:', error);
      }
    });
    
    res.json({
      success: true,
      message: 'Lead criado e automação iniciada',
      leadId: leadId
    });
    
  } catch (error) {
    console.error('❌ [AUTOMATION] Erro ao criar lead:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

// Rota para processar leads pendentes (sem autenticação)
router.post('/process-pending', async (req, res) => {
  try {
    console.log('🤖 [AUTOMATION] Processando leads pendentes...');
    
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    
    // Buscar leads prontos para envio
    const pendingLeads = await dbUtils.all(`
      SELECT l.*, s.nome as sequence_name
      FROM leads l
      LEFT JOIN automation_sequences s ON l.sequence_id = s.id
      WHERE l.status = 'active' 
        AND (l.next_send_time IS NULL OR l.next_send_time <= ?)
        AND DATE(l.created_at) <= ?
      ORDER BY l.created_at ASC
    `, [now.toISOString(), today]);
    
    console.log(`📋 [AUTOMATION] Encontrados ${pendingLeads.length} leads candidatos`);
    
    let processedCount = 0;
    
    for (const lead of pendingLeads) {
      try {
        console.log(`🔄 [AUTOMATION] Processando lead ${lead.id} - ${lead.nome} (${lead.telefone})`);
        console.log(`📱 [AUTOMATION] Abrindo conversa com ${lead.nome}...`);
        
        // Simular abertura de conversa (como uma pessoa faria)
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        await startLeadAutomation(
          lead.id,
          lead.conversation_id,
          lead.telefone,
          lead.sequence_id,
          lead.current_step
        );
        
        console.log(`✅ [AUTOMATION] Mensagens enviadas para ${lead.nome}`);
        console.log(`📱 [AUTOMATION] Fechando conversa com ${lead.nome}...`);
        
        processedCount++;
        
        // Pausa maior entre leads para simular comportamento humano
        const pauseBetweenLeads = Math.random() * 3000 + 5000; // 5-8 segundos
        console.log(`⏳ [AUTOMATION] Pausa de ${Math.round(pauseBetweenLeads/1000)}s antes do próximo lead...`);
        await new Promise(resolve => setTimeout(resolve, pauseBetweenLeads));
        
      } catch (error) {
        console.error(`❌ [AUTOMATION] Erro ao processar lead ${lead.id}:`, error);
        
        // Pausa mesmo em caso de erro para não sobrecarregar
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }
    
    console.log(`📊 [AUTOMATION] Total de leads processados: ${processedCount}`);
    
    res.json({
      success: true,
      message: `${processedCount} leads processados`,
      processed: processedCount,
      total: pendingLeads.length
    });
    
  } catch (error) {
    console.error('❌ [AUTOMATION] Erro ao processar leads pendentes:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  }
});

module.exports = router;
