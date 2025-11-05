// WhatsApp Multi-User Application
class WhatsAppApp {
    constructor() {
        this.socket = null;
        this.currentUser = null;
        this.currentConversation = null;
        this.conversations = [];
        this.messages = [];
        this.token = localStorage.getItem('token');
        this.whatsappStatus = { connected: false, ready: false };
        
        this.init();
    }

    async init() {
        // Verificar se há token salvo
        if (this.token) {
            try {
                await this.verifyToken();
                this.showApp();
            } catch (error) {
                this.showLogin();
            }
        } else {
            this.showLogin();
        }

        this.setupEventListeners();
        this.setupSocket();
        this.checkWhatsAppStatus();
    }

    setupEventListeners() {
        // Login form
        document.getElementById('loginForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.login();
        });

        // Send message form
        document.getElementById('sendMessageForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.sendMessage();
        });

        // Search conversations
        document.getElementById('searchConversations').addEventListener('input', (e) => {
            this.searchConversations(e.target.value);
        });

        // Profile form
        document.getElementById('profileForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.updateProfile();
        });

        // New chat form
        document.getElementById('newChatForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.startNewChat();
        });
    }

    setupSocket() {
        this.socket = io();
        
        this.socket.on('connect', () => {
            console.log('Conectado ao servidor');
            if (this.currentUser) {
                this.socket.emit('join-user', this.currentUser.id);
            }
        });

        this.socket.on('disconnect', () => {
            console.log('Desconectado do servidor');
        });

        this.socket.on('new-message', (data) => {
            this.handleNewMessage(data);
        });

        this.socket.on('whatsapp-status', (data) => {
            this.updateWhatsAppStatus(data);
        });

        this.socket.on('whatsapp-qr', (data) => {
            this.showQRCode(data.qr);
        });
    }

    async login() {
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });

            const data = await response.json();

            if (data.success) {
                this.token = data.data.token;
                this.currentUser = data.data.user;
                localStorage.setItem('token', this.token);
                
                this.showApp();
                this.loadConversations();
                this.socket.emit('join-user', this.currentUser.id);
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            this.showError('Erro ao fazer login');
        }
    }

    async verifyToken() {
        const response = await fetch('/api/auth/verify', {
            headers: {
                'Authorization': `Bearer ${this.token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            this.currentUser = data.data.user;
            return data;
        } else {
            throw new Error('Token inválido');
        }
    }

    async loadConversations() {
        try {
            const response = await fetch('/api/messages/conversations', {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const data = await response.json();

            if (data.success) {
                this.conversations = data.data;
                this.renderConversations();
            }
        } catch (error) {
            console.error('Erro ao carregar conversas:', error);
        }
    }

    async loadMessages(conversationId) {
        try {
            const response = await fetch(`/api/messages/conversations/${conversationId}`, {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const data = await response.json();

            if (data.success) {
                this.messages = data.data;
                this.renderMessages();
            }
        } catch (error) {
            console.error('Erro ao carregar mensagens:', error);
        }
    }

    async sendMessage() {
        const messageText = document.getElementById('messageText').value.trim();
        
        if (!messageText || !this.currentConversation) return;

        try {
            const response = await fetch('/api/messages/send', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.token}`
                },
                body: JSON.stringify({
                    contactNumber: this.currentConversation.contact_number,
                    content: messageText
                })
            });

            const data = await response.json();

            if (data.success) {
                document.getElementById('messageText').value = '';
                // A mensagem será adicionada via socket
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            this.showError('Erro ao enviar mensagem');
        }
    }

    async startNewChat() {
        const contactNumber = document.getElementById('contactNumber').value.trim();
        const initialMessage = document.getElementById('initialMessage').value.trim();

        if (!contactNumber) return;

        try {
            // Verificar se o número é válido
            const checkResponse = await fetch(`/api/whatsapp/check-number/${contactNumber}`, {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const checkData = await checkResponse.json();

            if (!checkData.success || !checkData.data.isRegistered) {
                this.showError('Número não encontrado no WhatsApp');
                return;
            }

            // Enviar mensagem inicial se fornecida
            if (initialMessage) {
                const response = await fetch('/api/messages/send', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${this.token}`
                    },
                    body: JSON.stringify({
                        contactNumber: contactNumber,
                        content: initialMessage
                    })
                });

                const data = await response.json();

                if (data.success) {
                    this.showSuccess('Conversa iniciada com sucesso!');
                    bootstrap.Modal.getInstance(document.getElementById('newChatModal')).hide();
                    this.loadConversations();
                } else {
                    this.showError(data.message);
                }
            } else {
                // Apenas criar a conversa
                this.showSuccess('Conversa criada!');
                bootstrap.Modal.getInstance(document.getElementById('newChatModal')).hide();
                this.loadConversations();
            }

        } catch (error) {
            this.showError('Erro ao iniciar conversa');
        }
    }

    async selectConversation(conversation) {
        this.currentConversation = conversation;
        this.loadMessages(conversation.id);
        
        // Update UI
        document.getElementById('chatTitle').textContent = conversation.contact_name || conversation.contact_number;
        document.getElementById('chatSubtitle').textContent = conversation.contact_number;
        document.getElementById('chatActions').classList.remove('d-none');
        document.getElementById('messageInput').classList.remove('d-none');
        
        // Update conversation list
        document.querySelectorAll('.list-group-item').forEach(item => {
            item.classList.remove('active');
        });
        document.querySelector(`[data-conversation-id="${conversation.id}"]`).classList.add('active');
    }

    renderConversations() {
        const container = document.getElementById('conversationsList');
        const countElement = document.getElementById('conversationCount');
        
        container.innerHTML = '';
        countElement.textContent = this.conversations.length;

        if (this.conversations.length === 0) {
            container.innerHTML = `
                <div class="text-center p-4 text-muted">
                    <i class="fas fa-comments fa-2x mb-3"></i>
                    <p>Nenhuma conversa encontrada</p>
                    <button class="btn btn-sm btn-primary" onclick="showNewChatModal()">
                        <i class="fas fa-plus me-1"></i>Iniciar conversa
                    </button>
                </div>
            `;
            return;
        }

        this.conversations.forEach(conversation => {
            const item = document.createElement('div');
            item.className = 'list-group-item';
            item.setAttribute('data-conversation-id', conversation.id);
            item.onclick = () => this.selectConversation(conversation);

            const lastMessageTime = conversation.last_message_time 
                ? new Date(conversation.last_message_time).toLocaleTimeString('pt-BR', { 
                    hour: '2-digit', 
                    minute: '2-digit' 
                })
                : '';

            const lastMessage = conversation.last_message 
                ? (conversation.last_message.length > 50 
                    ? conversation.last_message.substring(0, 50) + '...' 
                    : conversation.last_message)
                : 'Nenhuma mensagem';

            item.innerHTML = `
                <div class="conversation-item">
                    <div class="conversation-avatar">
                        ${(conversation.contact_name || conversation.contact_number).charAt(0).toUpperCase()}
                    </div>
                    <div class="conversation-info">
                        <div class="conversation-name">${conversation.contact_name || conversation.contact_number}</div>
                        <div class="conversation-last-message">${lastMessage}</div>
                    </div>
                    <div class="d-flex flex-column align-items-end">
                        <div class="conversation-time">${lastMessageTime}</div>
                        ${conversation.unread_count > 0 ? `<div class="conversation-unread">${conversation.unread_count}</div>` : ''}
                    </div>
                </div>
            `;

            container.appendChild(item);
        });
    }

    renderMessages() {
        const container = document.getElementById('messagesArea');
        container.innerHTML = '';

        if (this.messages.length === 0) {
            container.innerHTML = `
                <div class="text-center text-muted">
                    <i class="fas fa-comments fa-3x mb-3"></i>
                    <p>Nenhuma mensagem nesta conversa</p>
                </div>
            `;
            return;
        }

        this.messages.forEach(message => {
            const messageDiv = document.createElement('div');
            messageDiv.className = `message ${message.is_from_user ? 'sent' : 'received'} fade-in`;

            const time = new Date(message.timestamp).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit'
            });

            const statusIcon = message.is_from_user ? this.getStatusIcon(message.status) : '';

            messageDiv.innerHTML = `
                <div class="message-avatar">
                    ${message.is_from_user ? 'Eu' : (this.currentConversation?.contact_name || this.currentConversation?.contact_number).charAt(0).toUpperCase()}
                </div>
                <div class="message-content">
                    <div>${message.content}</div>
                    <div class="message-time">
                        ${time}
                        <span class="message-status ${message.status}">${statusIcon}</span>
                    </div>
                </div>
            `;

            container.appendChild(messageDiv);
        });

        // Scroll to bottom
        container.scrollTop = container.scrollHeight;
    }

    getStatusIcon(status) {
        switch (status) {
            case 'sent': return '✓';
            case 'delivered': return '✓✓';
            case 'read': return '✓✓';
            default: return '';
        }
    }

    handleNewMessage(data) {
        // Update conversation in list
        const conversationIndex = this.conversations.findIndex(c => c.id === data.conversation.id);
        if (conversationIndex !== -1) {
            this.conversations[conversationIndex] = data.conversation;
        } else {
            this.conversations.unshift(data.conversation);
        }

        // If this is the current conversation, add message
        if (this.currentConversation && this.currentConversation.id === data.conversation.id) {
            this.messages.push(data.message);
            this.renderMessages();
        }

        // Re-render conversations
        this.renderConversations();
    }

    async checkWhatsAppStatus() {
        try {
            const response = await fetch('/api/whatsapp/status', {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const data = await response.json();

            if (data.success) {
                this.whatsappStatus = data.data;
                this.updateWhatsAppStatus(data.data);
            }
        } catch (error) {
            console.error('Erro ao verificar status do WhatsApp:', error);
        }
    }

    updateWhatsAppStatus(data) {
        const statusElement = document.getElementById('whatsappStatus');
        const statusText = document.getElementById('statusText');
        const connectBtn = document.getElementById('connectBtn');
        const disconnectBtn = document.getElementById('disconnectBtn');

        this.whatsappStatus = data;

        if (data.connected && data.ready) {
            statusElement.className = 'alert alert-success m-3';
            statusText.innerHTML = `<i class="fas fa-check-circle me-2"></i>WhatsApp conectado - ${data.phoneNumber}`;
            connectBtn.style.display = 'none';
            disconnectBtn.style.display = 'inline-block';
        } else if (data.connected && !data.ready) {
            statusElement.className = 'alert alert-warning m-3';
            statusText.innerHTML = `<i class="fas fa-clock me-2"></i>WhatsApp conectando...`;
            connectBtn.style.display = 'none';
            disconnectBtn.style.display = 'inline-block';
        } else {
            statusElement.className = 'alert alert-danger m-3';
            statusText.innerHTML = `<i class="fas fa-exclamation-triangle me-2"></i>WhatsApp desconectado${data.reason ? ': ' + data.reason : ''}`;
            connectBtn.style.display = 'inline-block';
            disconnectBtn.style.display = 'none';
        }
    }

    showQRCode(qr) {
        const modal = new bootstrap.Modal(document.getElementById('qrModal'));
        const qrDisplay = document.getElementById('qrCodeDisplay');
        
        // Gerar QR Code visual
        qrDisplay.innerHTML = `
            <div class="qr-code-container">
                <div class="qr-code-text">${qr}</div>
                <p class="text-muted small mt-2">Use o QR Code do terminal para conectar</p>
            </div>
        `;
        
        modal.show();
    }

    searchConversations(term) {
        if (!term) {
            this.renderConversations();
            return;
        }

        const filtered = this.conversations.filter(conv => 
            conv.contact_name?.toLowerCase().includes(term.toLowerCase()) ||
            conv.contact_number.includes(term) ||
            conv.last_message?.toLowerCase().includes(term.toLowerCase())
        );

        const container = document.getElementById('conversationsList');
        container.innerHTML = '';

        filtered.forEach(conversation => {
            const item = document.createElement('div');
            item.className = 'list-group-item';
            item.setAttribute('data-conversation-id', conversation.id);
            item.onclick = () => this.selectConversation(conversation);

            const lastMessageTime = conversation.last_message_time 
                ? new Date(conversation.last_message_time).toLocaleTimeString('pt-BR', { 
                    hour: '2-digit', 
                    minute: '2-digit' 
                })
                : '';

            item.innerHTML = `
                <div class="conversation-item">
                    <div class="conversation-avatar">
                        ${(conversation.contact_name || conversation.contact_number).charAt(0).toUpperCase()}
                    </div>
                    <div class="conversation-info">
                        <div class="conversation-name">${conversation.contact_name || conversation.contact_number}</div>
                        <div class="conversation-last-message">${conversation.last_message || 'Nenhuma mensagem'}</div>
                    </div>
                    <div class="d-flex flex-column align-items-end">
                        <div class="conversation-time">${lastMessageTime}</div>
                        ${conversation.unread_count > 0 ? `<div class="conversation-unread">${conversation.unread_count}</div>` : ''}
                    </div>
                </div>
            `;

            container.appendChild(item);
        });
    }

    async markAsRead() {
        if (!this.currentConversation) return;

        try {
            await fetch(`/api/messages/conversations/${this.currentConversation.id}/read`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            // Update local data
            this.currentConversation.unread_count = 0;
            this.renderConversations();
        } catch (error) {
            console.error('Erro ao marcar como lida:', error);
        }
    }

    async showContactInfo() {
        if (!this.currentConversation) return;

        const modal = new bootstrap.Modal(document.getElementById('contactInfoModal'));
        const content = document.getElementById('contactInfoContent');

        content.innerHTML = `
            <div class="text-center">
                <div class="loading"></div>
                <p>Carregando informações...</p>
            </div>
        `;

        modal.show();

        try {
            const response = await fetch(`/api/whatsapp/contact/${this.currentConversation.contact_number}`, {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const data = await response.json();

            if (data.success) {
                content.innerHTML = `
                    <div class="text-center">
                        <div class="contact-avatar mb-3">
                            <div class="conversation-avatar mx-auto" style="width: 80px; height: 80px; font-size: 32px;">
                                ${(data.data.name || data.data.pushname || this.currentConversation.contact_number).charAt(0).toUpperCase()}
                            </div>
                        </div>
                        <h5>${data.data.name || data.data.pushname || 'Nome não disponível'}</h5>
                        <p class="text-muted">${this.currentConversation.contact_number}</p>
                        <div class="row text-start">
                            <div class="col-6">
                                <strong>É usuário WhatsApp:</strong>
                            </div>
                            <div class="col-6">
                                ${data.data.isUser ? '<span class="badge bg-success">Sim</span>' : '<span class="badge bg-danger">Não</span>'}
                            </div>
                            <div class="col-6">
                                <strong>É grupo:</strong>
                            </div>
                            <div class="col-6">
                                ${data.data.isGroup ? '<span class="badge bg-info">Sim</span>' : '<span class="badge bg-secondary">Não</span>'}
                            </div>
                            <div class="col-6">
                                <strong>Contato WhatsApp:</strong>
                            </div>
                            <div class="col-6">
                                ${data.data.isWAContact ? '<span class="badge bg-success">Sim</span>' : '<span class="badge bg-warning">Não</span>'}
                            </div>
                        </div>
                    </div>
                `;
            } else {
                content.innerHTML = `
                    <div class="text-center text-danger">
                        <i class="fas fa-exclamation-triangle fa-2x mb-3"></i>
                        <p>Erro ao carregar informações do contato</p>
                    </div>
                `;
            }
        } catch (error) {
            content.innerHTML = `
                <div class="text-center text-danger">
                    <i class="fas fa-exclamation-triangle fa-2x mb-3"></i>
                    <p>Erro ao carregar informações do contato</p>
                </div>
            `;
        }
    }

    async refreshConversations() {
        await this.loadConversations();
    }

    showLogin() {
        document.getElementById('loginModal').classList.add('show');
        document.getElementById('app').classList.add('d-none');
    }

    showApp() {
        document.getElementById('loginModal').classList.remove('show');
        document.getElementById('app').classList.remove('d-none');
        document.getElementById('userName').textContent = this.currentUser.username;
        
        // Show admin menu if user is admin
        if (this.currentUser.username === 'admin') {
            document.getElementById('adminMenuItem').classList.remove('d-none');
        }
    }

    showError(message) {
        // Create toast notification
        const toast = document.createElement('div');
        toast.className = 'toast align-items-center text-white bg-danger border-0';
        toast.setAttribute('role', 'alert');
        toast.innerHTML = `
            <div class="d-flex">
                <div class="toast-body">
                    <i class="fas fa-exclamation-triangle me-2"></i>${message}
                </div>
                <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
            </div>
        `;
        
        document.body.appendChild(toast);
        const bsToast = new bootstrap.Toast(toast);
        bsToast.show();
        
        // Remove toast after it's hidden
        toast.addEventListener('hidden.bs.toast', () => {
            document.body.removeChild(toast);
        });
    }

    showSuccess(message) {
        // Create toast notification
        const toast = document.createElement('div');
        toast.className = 'toast align-items-center text-white bg-success border-0';
        toast.setAttribute('role', 'alert');
        toast.innerHTML = `
            <div class="d-flex">
                <div class="toast-body">
                    <i class="fas fa-check-circle me-2"></i>${message}
                </div>
                <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
            </div>
        `;
        
        document.body.appendChild(toast);
        const bsToast = new bootstrap.Toast(toast);
        bsToast.show();
        
        // Remove toast after it's hidden
        toast.addEventListener('hidden.bs.toast', () => {
            document.body.removeChild(toast);
        });
    }

    logout() {
        localStorage.removeItem('token');
        this.token = null;
        this.currentUser = null;
        this.currentConversation = null;
        this.conversations = [];
        this.messages = [];
        
        if (this.socket) {
            this.socket.disconnect();
        }
        
        this.showLogin();
    }

    async showProfile() {
        const modal = new bootstrap.Modal(document.getElementById('profileModal'));
        
        // Load current user data
        document.getElementById('profileUsername').value = this.currentUser.username;
        document.getElementById('profileEmail').value = this.currentUser.email;
        document.getElementById('profilePhone').value = this.currentUser.phone_number || '';
        
        modal.show();
    }

    async updateProfile() {
        const email = document.getElementById('profileEmail').value;
        const phone = document.getElementById('profilePhone').value;

        try {
            const response = await fetch('/api/users/profile', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.token}`
                },
                body: JSON.stringify({ email, phone_number: phone })
            });

            const data = await response.json();

            if (data.success) {
                this.currentUser = data.data.user;
                bootstrap.Modal.getInstance(document.getElementById('profileModal')).hide();
                this.showSuccess('Perfil atualizado com sucesso!');
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            this.showError('Erro ao atualizar perfil');
        }
    }

    async showAdminPanel() {
        const modal = new bootstrap.Modal(document.getElementById('adminModal'));
        
        // Load admin data
        await this.loadUsersList();
        this.updateAdminWhatsAppStatus();
        
        modal.show();
    }

    async loadUsersList() {
        const container = document.getElementById('usersList');
        
        try {
            const response = await fetch('/api/users', {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            const data = await response.json();

            if (data.success) {
                container.innerHTML = '';
                
                data.data.forEach(user => {
                    const userDiv = document.createElement('div');
                    userDiv.className = 'card mb-2';
                    userDiv.innerHTML = `
                        <div class="card-body py-2">
                            <div class="d-flex justify-content-between align-items-center">
                                <div>
                                    <strong>${user.username}</strong>
                                    <br>
                                    <small class="text-muted">${user.email}</small>
                                </div>
                                <div>
                                    <span class="badge ${user.is_active ? 'bg-success' : 'bg-danger'}">
                                        ${user.is_active ? 'Ativo' : 'Inativo'}
                                    </span>
                                    ${user.username !== 'admin' ? `
                                        <button class="btn btn-sm btn-outline-danger ms-2" onclick="deactivateUser(${user.id})">
                                            <i class="fas fa-ban"></i>
                                        </button>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    `;
                    container.appendChild(userDiv);
                });
            } else {
                container.innerHTML = '<p class="text-danger">Erro ao carregar usuários</p>';
            }
        } catch (error) {
            container.innerHTML = '<p class="text-danger">Erro ao carregar usuários</p>';
        }
    }

    updateAdminWhatsAppStatus() {
        const statusElement = document.getElementById('adminWhatsAppStatus');
        
        if (this.whatsappStatus.connected && this.whatsappStatus.ready) {
            statusElement.innerHTML = `<span class="badge bg-success">Conectado - ${this.whatsappStatus.phoneNumber}</span>`;
        } else if (this.whatsappStatus.connected && !this.whatsappStatus.ready) {
            statusElement.innerHTML = `<span class="badge bg-warning">Conectando...</span>`;
        } else {
            statusElement.innerHTML = `<span class="badge bg-danger">Desconectado</span>`;
        }
    }
}

// Global functions
function logout() {
    app.logout();
}

function showProfile() {
    app.showProfile();
}

function markAsRead() {
    app.markAsRead();
}

function refreshConversations() {
    app.refreshConversations();
}

function showNewChatModal() {
    const modal = new bootstrap.Modal(document.getElementById('newChatModal'));
    modal.show();
}

function showContactInfo() {
    app.showContactInfo();
}

function showAdminPanel() {
    app.showAdminPanel();
}

async function connectWhatsApp() {
    try {
        const response = await fetch('/api/whatsapp/connect', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${app.token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            app.showSuccess('Iniciando conexão WhatsApp...');
        } else {
            app.showError(data.message);
        }
    } catch (error) {
        app.showError('Erro ao conectar WhatsApp');
    }
}

async function disconnectWhatsApp() {
    try {
        const response = await fetch('/api/whatsapp/disconnect', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${app.token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            app.showSuccess('WhatsApp desconectado');
        } else {
            app.showError(data.message);
        }
    } catch (error) {
        app.showError('Erro ao desconectar WhatsApp');
    }
}

async function showQRCode() {
    try {
        const response = await fetch('/api/whatsapp/qr', {
            headers: {
                'Authorization': `Bearer ${app.token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            app.showQRCode(data.data.qrCode);
        } else {
            app.showError('QR Code não disponível');
        }
    } catch (error) {
        app.showError('Erro ao obter QR Code');
    }
}

async function deactivateUser(userId) {
    if (!confirm('Tem certeza que deseja desativar este usuário?')) return;

    try {
        const response = await fetch(`/api/users/${userId}/deactivate`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${app.token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            app.showSuccess('Usuário desativado com sucesso');
            app.loadUsersList();
        } else {
            app.showError(data.message);
        }
    } catch (error) {
        app.showError('Erro ao desativar usuário');
    }
}

// Initialize app
const app = new WhatsAppApp();