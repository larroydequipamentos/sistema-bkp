/**
 * Monitor de WhatsApp - Detecta desconexões e reconecta automaticamente
 */

class WhatsAppMonitor {
    constructor() {
        this.isMonitoring = false;
        this.lastMessageTime = null;
        this.checkInterval = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 3;
    }

    start() {
        if (this.isMonitoring) return;
        
        console.log('🔍 Iniciando monitor de WhatsApp...');
        this.isMonitoring = true;
        
        // Verificar a cada 30 segundos
        this.checkInterval = setInterval(() => {
            this.checkConnection();
        }, 30000);
        
        // Verificar imediatamente
        this.checkConnection();
    }

    stop() {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
            this.checkInterval = null;
        }
        this.isMonitoring = false;
        console.log('⏹️ Monitor de WhatsApp parado');
    }

    async checkConnection() {
        try {
            const whatsappService = require('./whatsapp');
            const status = whatsappService.getStatus();
            
            // Verificar se está conectado e pronto
            if (!status.connected || !status.ready) {
                console.log('⚠️ WhatsApp desconectado detectado!');
                await this.reconnect();
                return;
            }
            
            // Verificar se recebeu mensagens recentemente
            const { dbUtils } = require('../database/database');
            const recentMessages = await dbUtils.get(`
                SELECT COUNT(*) as count 
                FROM messages 
                WHERE created_at > datetime('now', '-2 minutes', 'localtime')
            `);
            
            if (recentMessages.count > 0) {
                this.lastMessageTime = Date.now();
                this.reconnectAttempts = 0; // Reset contador
            }
            
            // Se não recebeu mensagens há mais de 5 minutos, pode estar com problema
            if (this.lastMessageTime && (Date.now() - this.lastMessageTime) > 300000) {
                console.log('⚠️ Nenhuma mensagem recebida há mais de 5 minutos - verificando conexão...');
                await this.testConnection();
            }
            
        } catch (error) {
            console.error('❌ Erro no monitor de WhatsApp:', error);
        }
    }

    async testConnection() {
        try {
            const whatsappService = require('./whatsapp');
            
            // Tentar obter o estado do cliente
            if (whatsappService.client) {
                const state = await whatsappService.client.getState();
                console.log('📊 Estado do WhatsApp:', state);
                
                if (state !== 'CONNECTED') {
                    console.log('⚠️ Estado não conectado - reconectando...');
                    await this.reconnect();
                }
            } else {
                console.log('⚠️ Cliente não existe - reconectando...');
                await this.reconnect();
            }
        } catch (error) {
            console.log('⚠️ Erro ao testar conexão - reconectando...', error.message);
            await this.reconnect();
        }
    }

    async reconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.log('❌ Máximo de tentativas de reconexão atingido');
            return;
        }
        
        this.reconnectAttempts++;
        console.log(`🔄 Tentativa de reconexão ${this.reconnectAttempts}/${this.maxReconnectAttempts}...`);
        
        try {
            const whatsappService = require('./whatsapp');
            await whatsappService.reconnect();
            console.log('✅ Reconexão bem-sucedida!');
            this.reconnectAttempts = 0;
        } catch (error) {
            console.error('❌ Erro na reconexão:', error.message);
            
            // Tentar novamente em 1 minuto
            setTimeout(() => {
                this.reconnect();
            }, 60000);
        }
    }
}

// Singleton
const monitor = new WhatsAppMonitor();

module.exports = monitor;

