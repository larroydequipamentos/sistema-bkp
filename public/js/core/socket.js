/**
 * 🔌 Módulo de Socket
 * Gerencia conexão WebSocket para tempo real
 */

class SocketModule {
    constructor() {
        this.socket = null;
        this.connected = false;
        this.eventHandlers = {};
        
        console.log('🔌 Socket Module inicializado');
        this.connect();
    }

    connect() {
        try {
            this.socket = io();
            
            this.socket.on('connect', () => {
                console.log('✅ Socket conectado');
                this.connected = true;
                
                // Join user room se autenticado
                if (auth.isAuthenticated()) {
                    const user = auth.getCurrentUser();
                    this.socket.emit('join-user', user.id);
                }
            });

            this.socket.on('disconnect', () => {
                console.log('❌ Socket desconectado');
                this.connected = false;
            });

            this.socket.on('new-message', (data) => {
                console.log('📨 Nova mensagem via socket:', data);
                this.emit('new-message', data);
            });

            this.socket.on('whatsapp-status', (status) => {
                console.log('📱 Status WhatsApp:', status);
                this.emit('whatsapp-status', status);
                
                // Atualizar status na interface
                if (window.app && window.app.updateWhatsAppStatus) {
                    window.app.updateWhatsAppStatus(status);
                }
            });

            this.socket.on('conversation-updated', (data) => {
                console.log('🔄 Conversa atualizada:', data);
                this.emit('conversation-updated', data);
            });

        } catch (error) {
            console.error('❌ Erro ao conectar socket:', error);
        }
    }

    // Event emitter pattern
    on(event, handler) {
        if (!this.eventHandlers[event]) {
            this.eventHandlers[event] = [];
        }
        this.eventHandlers[event].push(handler);
    }

    emit(event, data) {
        if (this.eventHandlers[event]) {
            this.eventHandlers[event].forEach(handler => {
                try {
                    handler(data);
                } catch (error) {
                    console.error(`Erro no handler do evento ${event}:`, error);
                }
            });
        }
    }

    // Enviar evento para o servidor
    send(event, data) {
        if (this.socket && this.connected) {
            this.socket.emit(event, data);
        } else {
            console.warn('Socket não conectado, não foi possível enviar:', event);
        }
    }

    isConnected() {
        return this.connected;
    }

    joinUserRoom(userId) {
        if (this.socket && this.connected) {
            this.socket.emit('join-user', userId);
        }
    }
}

// Instância global
window.socketModule = new SocketModule();

console.log('🔌 Socket Module carregado');


