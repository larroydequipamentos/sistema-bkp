/**
 * 💬 Chat Module
 * Gerenciamento de conversas e mensagens
 * Database-First Architecture
 */

class ChatModule {
    constructor() {
        this.currentConversation = null;
        this.messages = [];
        this.isLoadingMessages = false;
        this.messageOffset = 0;
        this.hasMoreMessages = true;
        console.log('💬 Chat Module inicializado');
    }

    // ===== CONVERSAS =====

    async loadConversations() {
        try {
            const conversations = await cache.getConversations();
            this.renderConversations(conversations);
            return conversations;
        } catch (error) {
            console.error('❌ Erro ao carregar conversas:', error);
            showAlert('error', 'Erro ao carregar conversas');
            return [];
        }
    }

    renderConversations(conversations) {
        const container = document.getElementById('conversationsContainer');
        if (!container) return;

        if (conversations.length === 0) {
            container.innerHTML = `
                <div class="text-center text-muted py-4">
                    <i class="fas fa-comments fa-3x mb-3 d-block"></i>
                    <p>Nenhuma conversa encontrada</p>
                </div>
            `;
            return;
        }

        const conversationsHtml = conversations.map(conv => {
            const isUnread = conv.unread_count > 0 || conv.marked_unread;
            const isActive = this.currentConversation && this.currentConversation.id === conv.id;
            
            return `
                <div class="conversation-item ${isActive ? 'active' : ''} ${isUnread ? 'unread' : ''}" 
                     onclick="chat.openConversation(${conv.id})" 
                     data-conversation-id="${conv.id}">
                    <div class="d-flex align-items-center">
                        <div class="avatar me-3">
                            <i class="fas fa-user"></i>
                        </div>
                        <div class="flex-grow-1">
                            <div class="d-flex justify-content-between align-items-start">
                                <h6 class="mb-1">${conv.contact_name || conv.contact_number}</h6>
                                <small class="text-muted">
                                    ${conv.last_message_time ? new Date(conv.last_message_time).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}) : ''}
                                </small>
                            </div>
                            <p class="mb-1 text-muted small">${conv.last_message || 'Nenhuma mensagem'}</p>
                            ${isUnread ? `<span class="badge bg-primary">${conv.unread_count}</span>` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        container.innerHTML = conversationsHtml;
    }

    // ===== MENSAGENS =====

    async openConversation(conversationId) {
        try {
            console.log('💬 Abrindo conversa:', conversationId);
            
            const conversations = await cache.getConversations();
            const conversation = conversations.find(c => c.id == conversationId);
            
            if (!conversation) {
                showAlert('error', 'Conversa não encontrada');
                return;
            }

            this.currentConversation = conversation;
            
            // Atualizar UI
            this.updateChatHeader(conversation);
            
            // Carregar mensagens
            await this.loadMessages(conversationId);
            
            // Marcar como lida
            await this.markAsRead(conversationId, false);
            
            // Atualizar lista de conversas
            this.highlightActiveConversation(conversationId);
            
        } catch (error) {
            console.error('❌ Erro ao abrir conversa:', error);
            showAlert('error', 'Erro ao abrir conversa');
        }
    }

    updateChatHeader(conversation) {
        const titleElement = document.getElementById('chatTitle');
        const subtitleElement = document.getElementById('chatSubtitle');
        const actionsElement = document.getElementById('chatActions');
        const inputElement = document.getElementById('messageInput');
        
        if (titleElement) titleElement.textContent = conversation.contact_name || conversation.contact_number;
        if (subtitleElement) subtitleElement.textContent = conversation.contact_number;
        if (actionsElement) actionsElement.classList.remove('d-none');
        if (inputElement) inputElement.classList.remove('d-none');
    }

    async loadMessages(conversationId, loadMore = false) {
        if (this.isLoadingMessages) return;

        try {
            this.isLoadingMessages = true;
            
            if (!loadMore) {
                this.messageOffset = 0;
                this.messages = [];
            }

            console.log(`📨 Carregando mensagens: offset=${this.messageOffset}`);
            
            const result = await api.getMessages(conversationId, this.messageOffset, 50);
            
            if (result.success && result.messages) {
                const newMessages = result.messages;
                
                if (loadMore) {
                    this.messages = [...newMessages, ...this.messages];
                } else {
                    this.messages = newMessages;
                }
                
                this.hasMoreMessages = newMessages.length === 50;
                this.messageOffset += newMessages.length;
                
                this.renderMessages();
                
                console.log(`✅ ${newMessages.length} mensagens carregadas`);
            }
            
        } catch (error) {
            console.error('❌ Erro ao carregar mensagens:', error);
            showAlert('error', 'Erro ao carregar mensagens');
        } finally {
            this.isLoadingMessages = false;
        }
    }

    renderMessages() {
        const container = document.getElementById('messagesArea');
        if (!container) return;

        const messagesHtml = this.messages.map(message => {
            const isFromMe = message.is_from_user === true || message.is_from_user === 1;
            const messageTime = new Date(message.timestamp).toLocaleTimeString('pt-BR', { 
                hour: '2-digit', 
                minute: '2-digit' 
            });

            return `
                <div class="message ${isFromMe ? 'sent' : 'received'}" data-message-id="${message.id}">
                    <div class="message-content">
                        ${message.message_type === 'media' ? 
                            `<div class="media-message">
                                ${message.media_url ? `<img src="${message.media_url}" class="img-fluid" alt="Mídia">` : ''}
                                ${message.content ? `<p>${message.content}</p>` : ''}
                            </div>` :
                            `<p>${message.content}</p>`
                        }
                        <small class="message-time">${messageTime}</small>
                    </div>
                </div>
            `;
        }).join('');

        container.innerHTML = messagesHtml;
        
        // Scroll para o final
        container.scrollTop = container.scrollHeight;
    }

    // ===== ENVIO DE MENSAGENS =====

    async sendMessage(content, messageType = 'text') {
        if (!this.currentConversation) {
            showAlert('error', 'Nenhuma conversa selecionada');
            return;
        }

        try {
            console.log('📤 Enviando mensagem:', content.substring(0, 50));
            
            const result = await api.sendMessage(this.currentConversation.id, content, messageType);
            
            if (result.success) {
                // Adicionar mensagem temporária à UI
                this.addTemporaryMessage(content, messageType);
                
                // Recarregar mensagens em background
                setTimeout(() => {
                    this.loadMessages(this.currentConversation.id);
                }, 1000);
                
                return true;
            } else {
                showAlert('error', 'Erro ao enviar mensagem: ' + result.message);
                return false;
            }
            
        } catch (error) {
            console.error('❌ Erro ao enviar mensagem:', error);
            showAlert('error', 'Erro ao enviar mensagem');
            return false;
        }
    }

    addTemporaryMessage(content, messageType) {
        const container = document.getElementById('messagesArea');
        if (!container) return;

        const tempMessage = document.createElement('div');
        tempMessage.className = 'message sent temp';
        tempMessage.innerHTML = `
            <div class="message-content">
                <p>${content}</p>
                <small class="message-time">Enviando...</small>
            </div>
        `;

        container.appendChild(tempMessage);
        container.scrollTop = container.scrollHeight;
    }

    // ===== STATUS DE LEITURA =====

    async markAsRead(conversationId, showAlert = true) {
        try {
            const result = await api.markAsRead(conversationId);
            
            if (result.success) {
                if (showAlert) {
                    showAlert('success', 'Conversa marcada como lida');
                }
                
                // Atualizar cache local
                const conversations = await cache.getConversations();
                const conversation = conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.unread_count = 0;
                    conversation.marked_unread = false;
                }
                
                // Re-renderizar conversas
                this.renderConversations(conversations);
                
                return true;
            }
            
        } catch (error) {
            console.error('❌ Erro ao marcar como lida:', error);
            return false;
        }
    }

    async markAsUnread(conversationId) {
        try {
            const result = await api.markAsUnread(conversationId);
            
            if (result.success) {
                showAlert('success', 'Conversa marcada como não lida');
                
                // Fechar conversa se estiver aberta
                if (this.currentConversation && this.currentConversation.id == conversationId) {
                    this.closeConversation();
                }
                
                // Atualizar cache local
                const conversations = await cache.getConversations();
                const conversation = conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.unread_count = 1;
                    conversation.marked_unread = true;
                }
                
                // Re-renderizar conversas
                this.renderConversations(conversations);
                
                return true;
            }
            
        } catch (error) {
            console.error('❌ Erro ao marcar como não lida:', error);
            return false;
        }
    }

    // ===== UTILITÁRIOS =====

    closeConversation() {
        this.currentConversation = null;
        this.messages = [];
        this.messageOffset = 0;
        
        // Limpar UI
        const container = document.getElementById('messagesArea');
        if (container) container.innerHTML = '';
        
        const titleElement = document.getElementById('chatTitle');
        const subtitleElement = document.getElementById('chatSubtitle');
        
        if (titleElement) titleElement.textContent = 'Selecione uma conversa';
        if (subtitleElement) subtitleElement.textContent = '';
        
        console.log('🚪 Conversa fechada');
    }

    highlightActiveConversation(conversationId) {
        document.querySelectorAll('.conversation-item').forEach(item => {
            item.classList.remove('active');
        });
        
        const activeItem = document.querySelector(`[data-conversation-id="${conversationId}"]`);
        if (activeItem) {
            activeItem.classList.add('active');
        }
    }

    // ===== INICIALIZAÇÃO =====

    async init() {
        console.log('🚀 Inicializando Chat Module...');
        await this.loadConversations();
        this.setupEventListeners();
        console.log('✅ Chat Module inicializado');
    }

    setupEventListeners() {
        // Event listener para envio de mensagem
        const messageForm = document.getElementById('messageForm');
        const messageInput = document.getElementById('messageInputText');
        
        if (messageForm && messageInput) {
            messageForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const content = messageInput.value.trim();
                
                if (content) {
                    await this.sendMessage(content);
                    messageInput.value = '';
                }
            });
        }
    }
}

// Instância global do módulo de chat
const chat = new ChatModule();

// Exportar para uso global
window.chat = chat;

console.log('💬 Chat Module carregado');


