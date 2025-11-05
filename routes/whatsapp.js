const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const whatsappService = require('../services/whatsapp');

// Obter status da conexão WhatsApp
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const status = whatsappService.getStatus();
    
    console.log('📊 Status WhatsApp solicitado:', status);
    
    res.json({
      success: true,
      data: status
    });
  } catch (error) {
    console.error('❌ Erro ao obter status WhatsApp:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Reiniciar WhatsApp (apenas admin)
router.post('/restart', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔄 Solicitação de reinicialização do WhatsApp recebida');
    
    // Reconectar WhatsApp (destrói e recria)
    await whatsappService.reconnect();
    
    res.json({
      success: true,
      message: 'WhatsApp reiniciado com sucesso'
    });
  } catch (error) {
    console.error('❌ Erro ao reiniciar WhatsApp:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Rota para forçar reconexão do WhatsApp Web (sem autenticação para facilitar testes)
router.post('/reconnect', async (req, res) => {
  try {
    console.log('🔄 Forçando reconexão do WhatsApp Web...');
    
    // Importar função de reconexão
    const { hardReinit } = require('../services/whatsapp');
    
    // Executar reconexão em background
    hardReinit('manual_reconnect').then(() => {
      console.log('✅ Reconexão manual concluída');
    }).catch((error) => {
      console.error('❌ Erro na reconexão manual:', error.message);
    });
    
    res.json({
      success: true,
      message: 'Reconexão do WhatsApp Web iniciada'
    });
    
  } catch (error) {
    console.error('❌ Erro ao iniciar reconexão:', error.message);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
      error: error.message
    });
  }
});

// Inicializar conexão WhatsApp (apenas admin)
router.post('/connect', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (whatsappService.isReady) {
      return res.json({
        success: true,
        message: 'WhatsApp já está conectado',
        data: whatsappService.getStatus()
      });
    }

    await whatsappService.initialize();
    
    res.json({
      success: true,
      message: 'Iniciando conexão WhatsApp...',
      data: whatsappService.getStatus()
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Desconectar WhatsApp (apenas admin)
router.post('/disconnect', authenticateToken, requireAdmin, async (req, res) => {
  try {
    await whatsappService.disconnect();
    
    res.json({
      success: true,
      message: 'WhatsApp desconectado com sucesso'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter QR Code (apenas admin)
router.get('/qr', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const status = whatsappService.getStatus();
    
    if (!status.qrCode) {
      return res.status(404).json({
        success: false,
        message: 'QR Code não disponível'
      });
    }

    try {
      // Gerar QR Code como imagem base64
      const QRCode = require('qrcode');
      const qrImageDataURL = await QRCode.toDataURL(status.qrCode, {
        width: 300,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF'
        }
      });

      res.json({
        success: true,
        data: {
          qrCode: qrImageDataURL
        }
      });
    } catch (qrError) {
      console.error('❌ Erro ao gerar QR Code como imagem:', qrError);
      // Fallback: retornar apenas o texto do QR
      res.json({
        success: true,
        data: {
          qrCode: status.qrCode
        }
      });
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter informações do contato
router.get('/contact/:number', authenticateToken, async (req, res) => {
  try {
    if (!whatsappService.isReady) {
      return res.status(400).json({
        success: false,
        message: 'WhatsApp não está conectado'
      });
    }

    const cleanNumber = req.params.number.replace(/\D/g, '');
    const contact = await whatsappService.client.getContactById(`${cleanNumber}@c.us`);
    
    res.json({
      success: true,
      data: {
        number: cleanNumber,
        name: contact.name,
        pushname: contact.pushname,
        isUser: contact.isUser,
        isGroup: contact.isGroup,
        isWAContact: contact.isWAContact
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Verificar se número é válido no WhatsApp
router.get('/check-number/:number', authenticateToken, async (req, res) => {
  try {
    if (!whatsappService.isReady) {
      return res.status(400).json({
        success: false,
        message: 'WhatsApp não está conectado'
      });
    }

    const cleanNumber = req.params.number.replace(/\D/g, '');
    const chatId = `${cleanNumber}@c.us`;
    
    // Verificar se o número existe no WhatsApp
    const isRegistered = await whatsappService.client.isRegisteredUser(chatId);
    
    res.json({
      success: true,
      data: {
        number: cleanNumber,
        isRegistered
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Obter grupos do WhatsApp (apenas admin)
router.get('/groups', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!whatsappService.isReady) {
      return res.status(400).json({
        success: false,
        message: 'WhatsApp não está conectado'
      });
    }

    const chats = await whatsappService.client.getChats();
    const groups = chats.filter(chat => chat.isGroup);
    
    const groupsData = groups.map(group => ({
      id: group.id._serialized,
      name: group.name,
      participants: group.participants.length,
      isReadOnly: group.isReadOnly
    }));

    res.json({
      success: true,
      data: groupsData
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Reconectar WhatsApp
router.post('/reconnect', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔄 Iniciando reconexão do WhatsApp...');
    
    // Destruir conexão atual se existir
    if (whatsappService.client) {
      await whatsappService.client.destroy();
    }
    
    // Reinicializar
    await whatsappService.initialize();
    
    res.json({
      success: true,
      message: 'Reconexão iniciada',
      data: whatsappService.getStatus()
    });
  } catch (error) {
    console.error('❌ Erro ao reconectar WhatsApp:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Gerar novo QR Code
router.post('/generate-qr', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔄 Gerando novo QR Code...');
    
    const status = whatsappService.getStatus();
    
    if (status.qrCode) {
      res.json({
        success: true,
        data: {
          qrCode: status.qrCode
        },
        message: 'QR Code disponível'
      });
    } else if (status.connected && status.ready) {
      res.json({
        success: false,
        message: 'WhatsApp já está conectado'
      });
    } else {
      // Tentar reinicializar para gerar novo QR
      await whatsappService.initialize();
      
      res.json({
        success: true,
        message: 'Gerando novo QR Code... Aguarde alguns segundos',
        data: whatsappService.getStatus()
      });
    }
  } catch (error) {
    console.error('❌ Erro ao gerar QR Code:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Forçar geração de QR Code (limpa sessão)
router.post('/force-qr', authenticateToken, requireAdmin, async (req, res) => {
  try {
    console.log('🔄 Forçando geração de QR Code (limpando sessão)...');
    
    // Destruir cliente atual
    if (whatsappService.client) {
      await whatsappService.client.destroy();
    }
    
    // Limpar sessão salva
    const fs = require('fs');
    const path = require('path');
    const sessionPath = path.join(__dirname, '..', '.wwebjs_auth');
    
    if (fs.existsSync(sessionPath)) {
      console.log('🗑️ Removendo sessão salva...');
      fs.rmSync(sessionPath, { recursive: true, force: true });
    }
    
    // Reinicializar cliente
    await whatsappService.initialize();
    
    res.json({
      success: true,
      message: 'Sessão limpa e QR Code será gerado em breve'
    });
  } catch (error) {
    console.error('❌ Erro ao forçar QR Code:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
