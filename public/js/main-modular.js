/**
 * 🚀 Controlador Principal Modular
 * Gerencia navegação entre páginas e inicialização
 */

class WhatsAppModularApp {
    constructor() {
        this.currentUser = null;
        this.currentTab = 'conversas';
        this.token = localStorage.getItem('token');
        this.modules = {};
        
        console.log('🚀 WhatsApp Modular App inicializada');
        this.init();
    }

    async init() {
        try {
            // Inicializar módulo API
            if (window.api) {
                window.api.init();
            }
            
            // Verificar autenticação
            if (this.token) {
                await this.checkToken();
            } else {
                this.showLogin();
            }
            
            // Setup event listeners
            this.setupEventListeners();
            
            console.log('✅ App inicializada com sucesso');
        } catch (error) {
            console.error('❌ Erro na inicialização:', error);
            this.showLogin();
        }
    }

    setupEventListeners() {
        // Login form
        document.getElementById('loginForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.login();
        });

        // Navigation links
        document.querySelectorAll('[data-tab]').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const tabName = e.currentTarget.getAttribute('data-tab');
                this.showTab(tabName);
            });
        });

        // Logout button
        document.getElementById('logoutBtn').addEventListener('click', () => {
            this.logout();
        });
    }

    async checkToken() {
        try {
            const response = await fetch('/api/auth/verify', {
                headers: {
                    'Authorization': `Bearer ${this.token}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                this.currentUser = data.user;
                // Entrar na sala do usuário para eventos em tempo real
                if (window.socketModule && typeof window.socketModule.joinUserRoom === 'function') {
                    window.socketModule.joinUserRoom(this.currentUser.id);
                }
                this.showApp();
                this.showTab('conversas'); // Mostrar aba padrão
            } else {
                this.showLogin();
            }
        } catch (error) {
            console.error('Erro ao verificar token:', error);
            this.showLogin();
        }
    }

    showLogin() {
        document.getElementById('loginScreen').classList.remove('d-none');
        document.getElementById('app').classList.add('d-none');
    }

    showApp() {
        document.getElementById('loginScreen').classList.add('d-none');
        document.getElementById('app').classList.remove('d-none');
    }

    async login() {
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        const errorDiv = document.getElementById('loginError');
        const errorText = document.getElementById('loginErrorText');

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
                // Entrar na sala do usuário para receber eventos sem precisar F5
                if (window.socketModule && typeof window.socketModule.joinUserRoom === 'function') {
                    window.socketModule.joinUserRoom(this.currentUser.id);
                }
                
                this.showApp();
                this.showTab('conversas');
            } else {
                errorText.textContent = data.message;
                errorDiv.classList.remove('d-none');
            }
        } catch (error) {
            console.error('Erro ao fazer login:', error);
            errorText.textContent = 'Erro de conexão. Verifique se o servidor está rodando.';
            errorDiv.classList.remove('d-none');
        }
    }

    logout() {
        localStorage.removeItem('token');
        this.token = null;
        this.currentUser = null;
        this.currentTab = 'conversas';
        
        // Limpar módulos
        Object.values(this.modules).forEach(module => {
            if (module.cleanup) {
                module.cleanup();
            }
        });
        this.modules = {};
        
        location.reload();
    }

    async showTab(tabName) {
        console.log('🔄 Navegando para aba:', tabName);
        
        try {
            // Atualizar navegação visual
            this.updateNavigation(tabName);
            
            // Carregar conteúdo da aba
            await this.loadTabContent(tabName);
            
            this.currentTab = tabName;
            console.log('✅ Aba carregada:', tabName);
            
        } catch (error) {
            console.error('❌ Erro ao carregar aba:', error);
            document.getElementById('tabContent').innerHTML = `
                <div class="alert alert-danger m-3">
                    <i class="fas fa-exclamation-triangle me-2"></i>
                    Erro ao carregar página: ${error.message}
                </div>
            `;
        }
    }

    updateNavigation(activeTab) {
        // Atualizar links de navegação
        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.remove('active');
        });
        
        const activeLink = document.querySelector(`[data-tab="${activeTab}"]`);
        if (activeLink) {
            activeLink.classList.add('active');
        }
    }

    async loadTabContent(tabName) {
        const tabContent = document.getElementById('tabContent');
        
        // Mostrar loading
        tabContent.innerHTML = `
            <div class="d-flex justify-content-center align-items-center" style="height: 400px;">
                <div class="text-center">
                    <i class="fas fa-spinner fa-spin fa-3x text-muted mb-3"></i>
                    <p class="text-muted">Carregando ${tabName}...</p>
                </div>
            </div>
        `;

        try {
            // Carregar HTML da página
            const response = await fetch(`/pages/${tabName}.html`);
            if (response.ok) {
                const html = await response.text();
                tabContent.innerHTML = html;
                
                // Inicializar módulo específico
                await this.initModule(tabName);
            } else {
                throw new Error(`Página ${tabName} não encontrada`);
            }
        } catch (error) {
            console.error('Erro ao carregar conteúdo:', error);
            
            // Fallback: carregar módulo diretamente
            await this.initModule(tabName);
        }
    }

    async initModule(tabName) {
        try {
            switch(tabName) {
                case 'conversas':
                    if (typeof ConversasModule !== 'undefined') {
                        if (!this.modules.conversas) {
                            this.modules.conversas = new ConversasModule(this);
                            window.conversasModule = this.modules.conversas;
                        }
                        await this.modules.conversas.init();
                    }
                    break;
                    
                case 'fluxo-leads':
                    if (typeof FluxoLeadsModule !== 'undefined') {
                        if (!this.modules.fluxoLeads) {
                            this.modules.fluxoLeads = new FluxoLeadsModule(this);
                            window.fluxoLeadsModule = this.modules.fluxoLeads;
                        }
                        await this.modules.fluxoLeads.init();
                    }
                    break;
                    
                case 'fluxo-mensagens':
                    if (typeof FluxoMensagensModule !== 'undefined') {
                        if (!this.modules.fluxoMensagens) {
                            this.modules.fluxoMensagens = new FluxoMensagensModule(this);
                            window.fluxoMensagensModule = this.modules.fluxoMensagens;
                        }
                        await this.modules.fluxoMensagens.init();
                    }
                    break;
                    
                case 'fluxo-sequencia':
                    if (typeof FluxoSequenciaModule !== 'undefined') {
                        if (!this.modules.fluxoSequencia) {
                            this.modules.fluxoSequencia = new FluxoSequenciaModule(this);
                            window.fluxoSequenciaModule = this.modules.fluxoSequencia;
                        }
                        await this.modules.fluxoSequencia.init();
                    }
                    break;
                    
                case 'status':
                    if (typeof StatusModule !== 'undefined') {
                        if (!this.modules.status) {
                            this.modules.status = new StatusModule(this);
                            window.statusModule = this.modules.status;
                        }
                        await this.modules.status.init();
                    }
                    break;
                    
                default:
                    throw new Error(`Módulo ${tabName} não encontrado`);
            }
        } catch (error) {
            console.error(`Erro ao inicializar módulo ${tabName}:`, error);
            document.getElementById('tabContent').innerHTML = `
                <div class="alert alert-warning m-3">
                    <i class="fas fa-exclamation-triangle me-2"></i>
                    Módulo ${tabName} em desenvolvimento
                </div>
            `;
        }
    }

    // ===== UTILITÁRIOS =====

    getToken() {
        return this.token;
    }

    getCurrentUser() {
        return this.currentUser;
    }

    updateWhatsAppStatus(status) {
        const statusElement = document.getElementById('whatsappStatus');
        if (statusElement) {
            if (status.connected && status.ready) {
                statusElement.className = 'badge bg-success me-3';
                statusElement.textContent = 'Conectado';
            } else {
                statusElement.className = 'badge bg-danger me-3';
                statusElement.textContent = 'Desconectado';
            }
        }
    }
}

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
    console.log('🌟 DOM carregado, inicializando app modular...');
    window.app = new WhatsAppModularApp();
});

console.log('📦 Main Modular App carregado');
