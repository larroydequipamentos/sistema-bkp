/**
 * 🌐 API Core Module
 * Centraliza todas as chamadas para o servidor
 * Database-First Architecture
 */

class APICore {
    constructor() {
        this.baseURL = '';
        this.token = null;
    }

    // Inicializar API com token
    init() {
        this.token = localStorage.getItem('token'); // Usar 'token' ao invés de 'authToken'
        console.log('🔑 API inicializada com token:', this.token ? 'Presente' : 'Ausente');
    }

    // Headers padrão para requisições
    getHeaders(contentType = 'application/json') {
        const headers = {};
        
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }
        
        if (contentType) {
            headers['Content-Type'] = contentType;
        }
        
        return headers;
    }

    // Requisição genérica com renovação automática de token
    async request(endpoint, options = {}) {
        const config = {
            headers: this.getHeaders(),
            ...options
        };

        try {
            console.log(`🌐 API Request: ${options.method || 'GET'} ${endpoint}`);
            const response = await fetch(endpoint, config);
            
            // Se token expirou (403), tentar renovar
            if (response.status === 403) {
                console.log('🔄 Token expirado, tentando renovar...');
                const renewed = await this.renewToken();
                
                if (renewed) {
                    // Tentar novamente com token renovado
                    config.headers = this.getHeaders();
                    const retryResponse = await fetch(endpoint, config);
                    
                    if (retryResponse.ok) {
                        const data = await retryResponse.json();
                        console.log(`✅ API Response (retry): ${endpoint}`, data.success ? 'Success' : 'Error');
                        return data;
                    }
                }
                
                // Se renovação falhou, redirecionar para login
                console.log('❌ Não foi possível renovar token, redirecionando...');
                window.location.href = '/login.html';
                throw new Error('Token expirado e não foi possível renovar');
            }
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const data = await response.json();
            console.log(`✅ API Response: ${endpoint}`, data.success ? 'Success' : 'Error');
            return data;
            
        } catch (error) {
            console.error(`❌ API Error: ${endpoint}`, error);
            throw error;
        }
    }

    // Renovar token automaticamente
    async renewToken() {
        try {
            console.log('🔄 Tentando renovar token...');
            
            const response = await fetch('/api/auth/refresh', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.token}`,
                    'Content-Type': 'application/json'
                }
            });
            
            if (response.ok) {
                const result = await response.json();
                if (result.success && result.token) {
                    this.token = result.token;
                    localStorage.setItem('authToken', result.token);
                    console.log('✅ Token renovado com sucesso');
                    return true;
                }
            }
            
            console.log('❌ Não foi possível renovar token');
            return false;
            
        } catch (error) {
            console.error('❌ Erro ao renovar token:', error);
            return false;
        }
    }

    // ===== FLUXOS =====
    
    async getFlows() {
        return await this.request('/api/fluxo/flows');
    }

    async createFlow(flowData) {
        return await this.request('/api/fluxo/flows', {
            method: 'POST',
            body: JSON.stringify(flowData)
        });
    }

    async updateFlow(flowId, flowData) {
        return await this.request(`/api/fluxo/flows/${flowId}`, {
            method: 'PUT',
            body: JSON.stringify(flowData)
        });
    }

    async deleteFlow(flowId) {
        return await this.request(`/api/fluxo/flows/${flowId}`, {
            method: 'DELETE'
        });
    }

    // ===== SEQUENCES =====
    
    async getSequences() {
        return await this.request('/api/fluxo/sequences');
    }

    async createSequencesFromFlow(flowId) {
        return await this.request('/api/fluxo/create-sequences-from-flow', {
            method: 'POST',
            body: JSON.stringify({ flowId })
        });
    }

    async updateSequencesFromFlow(flowId) {
        return await this.request('/api/fluxo/update-sequences-from-flow', {
            method: 'POST',
            body: JSON.stringify({ flowId })
        });
    }

    // ===== LEADS =====
    
    async getLeads() {
        return await this.request('/api/fluxo/leads');
    }

    async updateLead(leadId, leadData) {
        return await this.request(`/api/fluxo/leads/${leadId}`, {
            method: 'PUT',
            body: JSON.stringify(leadData)
        });
    }

    async pauseLead(leadId) {
        return await this.request(`/api/fluxo/leads/${leadId}/pause`, {
            method: 'POST'
        });
    }

    async resumeLead(leadId) {
        return await this.request(`/api/fluxo/leads/${leadId}/resume`, {
            method: 'POST'
        });
    }

    async deleteLead(leadId) {
        return await this.request(`/api/fluxo/leads/${leadId}`, {
            method: 'DELETE'
        });
    }

    // ===== CONVERSAS =====
    
    async getConversations() {
        return await this.request('/api/messages/conversations');
    }

    async getMessages(conversationId, offset = 0, limit = 50) {
        return await this.request(`/api/messages/conversations/${conversationId}?offset=${offset}&limit=${limit}`);
    }

    async sendMessage(conversationId, content, messageType = 'text') {
        return await this.request(`/api/messages/conversations/${conversationId}/send`, {
            method: 'POST',
            body: JSON.stringify({ content, messageType })
        });
    }

    async markAsRead(conversationId) {
        return await this.request(`/api/messages/conversations/${conversationId}/mark-read`, {
            method: 'POST'
        });
    }

    async markAsUnread(conversationId) {
        return await this.request(`/api/messages/conversations/${conversationId}/mark-unread`, {
            method: 'POST'
        });
    }

    // ===== WHATSAPP =====
    
    async getWhatsAppStatus() {
        return await this.request('/api/whatsapp/status');
    }

    async generateQR() {
        return await this.request('/api/whatsapp/qr');
    }

    async disconnectWhatsApp() {
        return await this.request('/api/whatsapp/disconnect', {
            method: 'POST'
        });
    }

    // ===== AUTOMAÇÃO =====
    
    async getAutomationStats() {
        return await this.request('/api/fluxo/stats');
    }

    async processAutomation() {
        return await this.request('/api/fluxo/automation/process', {
            method: 'POST'
        });
    }
}

// Instância global da API
const api = new APICore();

// Inicializar quando o DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
    api.init();
});

// Exportar para uso global
window.api = api;
