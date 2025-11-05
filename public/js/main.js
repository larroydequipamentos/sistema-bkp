/**
 * 🚀 Main Application Controller
 * Orquestra todos os módulos do sistema
 * Database-First Architecture
 */

class MainApp {
    constructor() {
        this.currentUser = null;
        this.currentTab = 'conversas';
        this.initialized = false;
        console.log('🚀 Main App inicializada');
    }

    // ===== INICIALIZAÇÃO =====

    async init() {
        if (this.initialized) return;

        try {
            console.log('🔄 Inicializando aplicação...');
            
            // 1. Verificar autenticação
            await this.checkAuth();
            
            // 2. Inicializar módulos core
            await this.initCoreModules();
            
            // 3. Inicializar módulos de interface
            await this.initUIModules();
            
            // 4. Configurar event listeners globais
            this.setupGlobalEventListeners();
            
            // 5. Carregar dados iniciais
            await this.loadInitialData();
            
            this.initialized = true;
            console.log('✅ Aplicação inicializada com sucesso');
            
        } catch (error) {
            console.error('❌ Erro na inicialização:', error);
            showAlert('error', 'Erro ao inicializar aplicação');
        }
    }

    async checkAuth() {
        const token = localStorage.getItem('authToken');
        if (!token) {
            console.log('❌ Token não encontrado, redirecionando para login');
            window.location.href = '/login.html';
            return;
        }

        // Verificar se token é válido fazendo uma requisição de teste
        try {
            await api.getWhatsAppStatus();
            console.log('✅ Token válido');
        } catch (error) {
            console.log('❌ Token inválido, redirecionando para login');
            localStorage.removeItem('authToken');
            window.location.href = '/login.html';
        }
    }

    async initCoreModules() {
        console.log('🔧 Inicializando módulos core...');
        
        // Inicializar API
        api.init();
        
        console.log('✅ Módulos core inicializados');
    }

    async initUIModules() {
        console.log('🎨 Inicializando módulos de interface...');
        
        // Inicializar módulos baseado na aba atual
        switch (this.currentTab) {
            case 'conversas':
                await chat.init();
                break;
            case 'fluxo-leads':
                await leads.init();
                break;
            case 'fluxo-sequencia':
                await flows.init();
                break;
        }
        
        console.log('✅ Módulos de interface inicializados');
    }

    setupGlobalEventListeners() {
        console.log('🔗 Configurando event listeners globais...');
        
        // Event listeners para tabs
        document.querySelectorAll('[data-tab]').forEach(tabButton => {
            tabButton.addEventListener('click', (e) => {
                const tabName = e.target.getAttribute('data-tab');
                this.showTab(tabName);
            });
        });
        
        // Event listener para logout
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => {
                this.logout();
            });
        }
        
        console.log('✅ Event listeners globais configurados');
    }

    async loadInitialData() {
        console.log('📊 Carregando dados iniciais...');
        
        // Carregar dados em paralelo para performance
        const promises = [
            cache.getFlows(),
            cache.getLeads(),
            cache.getConversations()
        ];
        
        try {
            await Promise.all(promises);
            console.log('✅ Dados iniciais carregados');
        } catch (error) {
            console.error('❌ Erro ao carregar dados iniciais:', error);
        }
    }

    // ===== NAVEGAÇÃO =====

    async showTab(tabName) {
        console.log('🔄 Mostrando aba:', tabName);
        
        // Esconder todas as abas
        document.querySelectorAll('.tab-content').forEach(tab => {
            tab.classList.remove('active');
        });
        
        // Mostrar aba selecionada
        const targetTab = document.getElementById(tabName);
        if (targetTab) {
            targetTab.classList.add('active');
            this.currentTab = tabName;
        }
        
        // Atualizar botões de navegação
        document.querySelectorAll('[data-tab]').forEach(btn => {
            btn.classList.remove('active');
        });
        
        const activeBtn = document.querySelector(`[data-tab="${tabName}"]`);
        if (activeBtn) {
            activeBtn.classList.add('active');
        }
        
        // Inicializar módulo específico se necessário
        await this.initTabModule(tabName);
    }

    async initTabModule(tabName) {
        switch (tabName) {
            case 'conversas':
                if (typeof chat !== 'undefined') {
                    await chat.init();
                }
                break;
            case 'fluxo-leads':
                if (typeof leads !== 'undefined') {
                    await leads.init();
                }
                break;
            case 'fluxo-sequencia':
                if (typeof flows !== 'undefined') {
                    await flows.init();
                }
                break;
            case 'administration':
                await this.loadAdministrationData();
                break;
        }
    }

    // ===== UTILITÁRIOS =====

    logout() {
        console.log('🚪 Fazendo logout...');
        localStorage.removeItem('authToken');
        sessionStorage.clear();
        
        // Limpar caches
        cache.invalidateAll();
        
        // Redirecionar para login
        window.location.href = '/login.html';
    }

    async loadAdministrationData() {
        console.log('👑 Carregando dados de administração...');
        // TODO: Implementar carregamento de dados administrativos
    }

    // ===== STATUS DO SISTEMA =====

    async updateSystemStatus() {
        try {
            const whatsappStatus = await api.getWhatsAppStatus();
            const automationStats = await api.getAutomationStats();
            
            // Atualizar indicadores na interface
            this.updateStatusIndicators(whatsappStatus, automationStats);
            
        } catch (error) {
            console.error('❌ Erro ao atualizar status:', error);
        }
    }

    updateStatusIndicators(whatsappStatus, automationStats) {
        // Atualizar indicador do WhatsApp
        const whatsappIndicator = document.getElementById('whatsappStatus');
        if (whatsappIndicator) {
            const isConnected = whatsappStatus.success && whatsappStatus.data.ready;
            whatsappIndicator.className = `badge ${isConnected ? 'bg-success' : 'bg-danger'}`;
            whatsappIndicator.textContent = isConnected ? 'Conectado' : 'Desconectado';
        }
        
        // Atualizar estatísticas de automação
        if (automationStats.success) {
            const stats = automationStats.data;
            
            const statsElements = {
                'leadsAtivos': stats.leads_ativos,
                'mensagensHoje': stats.mensagens_hoje,
                'falhsHoje': stats.falhas_hoje
            };
            
            Object.entries(statsElements).forEach(([elementId, value]) => {
                const element = document.getElementById(elementId);
                if (element) {
                    element.textContent = value || 0;
                }
            });
        }
    }

    // ===== DEBUG =====

    getDebugInfo() {
        return {
            currentUser: this.currentUser,
            currentTab: this.currentTab,
            initialized: this.initialized,
            cacheStats: cache.getStats(),
            currentConversation: chat.currentConversation?.id || null
        };
    }
}

// Instância global da aplicação
const app = new MainApp();

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', async () => {
    console.log('🌟 DOM carregado, inicializando aplicação...');
    await app.init();
});

// Atualizar status periodicamente
setInterval(async () => {
    if (app.initialized) {
        await app.updateSystemStatus();
    }
}, 30000); // A cada 30 segundos

// Exportar para uso global
window.app = app;

console.log('🚀 Main App carregada');


