/**
 * 📊 Módulo Status do Sistema
 * Monitoramento de banco de dados, WhatsApp e QR Code
 */

class StatusModule {
    constructor(app) {
        this.app = app;
        this.statusInterval = null;
        this.whatsappStatus = {
            connected: false,
            ready: false,
            phoneNumber: null,
            qrCode: null
        };
        this.databaseStatus = {
            connected: false,
            lastCheck: null,
            error: null
        };
        
        console.log('📊 Status Module inicializado');
    }

    async init() {
        try {
            console.log('🔄 Inicializando módulo Status...');
            
            // Renderizar interface
            this.renderInterface();
            
            // Carregar status inicial
            await this.loadInitialStatus();
            
            // Setup auto-refresh
            this.setupAutoRefresh();
            
            // Setup socket listeners
            this.setupSocketListeners();
            
            console.log('✅ Módulo Status inicializado');
        } catch (error) {
            console.error('❌ Erro ao inicializar Status:', error);
        }
    }

    renderInterface() {
        const tabContent = document.getElementById('tabContent');
        
        tabContent.innerHTML = `
            <div class="row">
                <div class="col-12">
                    <div class="card mb-4">
                        <div class="card-header d-flex justify-content-between align-items-center">
                            <h5 class="mb-0">
                                <i class="fas fa-heartbeat me-2"></i>Status do Sistema
                            </h5>
                            <button class="btn btn-outline-primary btn-sm" onclick="statusModule.refreshStatus()">
                                <i class="fas fa-sync-alt me-1"></i>Atualizar
                            </button>
                        </div>
                        <div class="card-body">
                            <div class="row">
                                <!-- Status do WhatsApp -->
                                <div class="col-md-6 mb-4">
                                    <div class="card h-100">
                                        <div class="card-header bg-success text-white">
                                            <h6 class="mb-0">
                                                <i class="fab fa-whatsapp me-2"></i>WhatsApp Web
                                            </h6>
                                        </div>
                                        <div class="card-body">
                                            <div id="whatsappStatusContent">
                                                <div class="text-center">
                                                    <i class="fas fa-spinner fa-spin fa-2x mb-3"></i>
                                                    <p>Verificando status...</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- Status do Banco de Dados -->
                                <div class="col-md-6 mb-4">
                                    <div class="card h-100">
                                        <div class="card-header bg-info text-white">
                                            <h6 class="mb-0">
                                                <i class="fas fa-database me-2"></i>Banco de Dados
                                            </h6>
                                        </div>
                                        <div class="card-body">
                                            <div id="databaseStatusContent">
                                                <div class="text-center">
                                                    <i class="fas fa-spinner fa-spin fa-2x mb-3"></i>
                                                    <p>Verificando conexão...</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- QR Code para Conexão -->
                            <div class="row">
                                <div class="col-12">
                                    <div class="card" id="qrCodeCard" style="display: none;">
                                        <div class="card-header bg-warning text-dark">
                                            <h6 class="mb-0">
                                                <i class="fas fa-qrcode me-2"></i>Conectar WhatsApp
                                            </h6>
                                        </div>
                                        <div class="card-body text-center">
                                            <p class="mb-3">Escaneie o QR Code com seu WhatsApp para conectar:</p>
                                            <div id="qrCodeContainer">
                                                <!-- QR Code será inserido aqui -->
                                            </div>
                                            <div class="mt-3">
                                                <button class="btn btn-primary" onclick="statusModule.generateNewQR()">
                                                    <i class="fas fa-sync-alt me-1"></i>Gerar Novo QR Code
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- Estatísticas do Sistema -->
                            <div class="row mt-4">
                                <div class="col-12">
                                    <div class="card">
                                        <div class="card-header">
                                            <h6 class="mb-0">
                                                <i class="fas fa-chart-line me-2"></i>Estatísticas do Sistema
                                            </h6>
                                        </div>
                                        <div class="card-body">
                                            <div class="row text-center">
                                                <div class="col-md-3">
                                                    <div class="border rounded p-3">
                                                        <h4 class="text-primary mb-1" id="totalConversations">-</h4>
                                                        <small class="text-muted">Conversas</small>
                                                    </div>
                                                </div>
                                                <div class="col-md-3">
                                                    <div class="border rounded p-3">
                                                        <h4 class="text-success mb-1" id="totalMessages">-</h4>
                                                        <small class="text-muted">Mensagens</small>
                                                    </div>
                                                </div>
                                                <div class="col-md-3">
                                                    <div class="border rounded p-3">
                                                        <h4 class="text-warning mb-1" id="totalLeads">-</h4>
                                                        <small class="text-muted">Leads</small>
                                                    </div>
                                                </div>
                                                <div class="col-md-3">
                                                    <div class="border rounded p-3">
                                                        <h4 class="text-info mb-1" id="automationStatus">-</h4>
                                                        <small class="text-muted">Automação</small>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    async loadInitialStatus() {
        try {
            console.log('🔄 Carregando status inicial...');
            
            // Carregar status geral do sistema
            await this.loadSystemStatus();
            
            // Carregar status do WhatsApp
            await this.checkWhatsAppStatus();
            
            // Carregar status do banco de dados
            await this.checkDatabaseStatus();
            
            // Carregar estatísticas
            await this.loadSystemStats();
            
            console.log('✅ Status inicial carregado');
        } catch (error) {
            console.error('❌ Erro ao carregar status inicial:', error);
        }
    }

    async loadSystemStatus() {
        try {
            console.log('🔍 Carregando status geral do sistema...');
            
            const response = await fetch('/api/system/status', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    this.updateSystemInfo(data.data);
                }
            }
        } catch (error) {
            console.error('❌ Erro ao carregar status do sistema:', error);
        }
    }

    updateSystemInfo(systemData) {
        // Atualizar informações do servidor
        const serverInfo = document.getElementById('serverInfo');
        if (serverInfo) {
            serverInfo.innerHTML = `
                <div class="row">
                    <div class="col-md-6">
                        <p><strong>Uptime:</strong> ${Math.floor(systemData.uptime / 3600)}h ${Math.floor((systemData.uptime % 3600) / 60)}m</p>
                        <p><strong>Node.js:</strong> ${systemData.nodeVersion}</p>
                        <p><strong>Plataforma:</strong> ${systemData.platform}</p>
                    </div>
                    <div class="col-md-6">
                        <p><strong>Memória:</strong> ${systemData.memory.used}MB / ${systemData.memory.total}MB</p>
                        <p><strong>Última Atualização:</strong> ${new Date().toLocaleTimeString('pt-BR')}</p>
                    </div>
                </div>
            `;
        }

        // Atualizar configurações ativas
        const activeConfig = document.getElementById('activeConfig');
        if (activeConfig) {
            activeConfig.innerHTML = `
                <div class="row">
                    <div class="col-md-4">
                        <span class="badge ${systemData.whatsapp.connected ? 'bg-success' : 'bg-danger'}">
                            ${systemData.whatsapp.connected ? 'WhatsApp: Conectado' : 'WhatsApp: Desconectado'}
                        </span>
                    </div>
                    <div class="col-md-4">
                        <span class="badge ${systemData.database.connected ? 'bg-success' : 'bg-danger'}">
                            ${systemData.database.connected ? 'Banco: Conectado' : 'Banco: Erro'}
                        </span>
                    </div>
                    <div class="col-md-4">
                        <span class="badge bg-success">WebSocket: Conectado</span>
                    </div>
                </div>
            `;
        }
    }

    setupAutoRefresh() {
        // Atualizar status a cada 10 segundos
        this.statusInterval = setInterval(async () => {
            await this.loadSystemStatus();
            await this.checkWhatsAppStatus();
            await this.checkDatabaseStatus();
            await this.loadSystemStats();
        }, 10000);
    }

    setupSocketListeners() {
        // Escutar mudanças de status do WhatsApp
        socketModule.on('whatsapp-status', (status) => {
            this.updateWhatsAppStatus(status);
        });
    }

    async checkWhatsAppStatus() {
        try {
            const response = await fetch('/api/whatsapp/status', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    this.updateWhatsAppStatus(data.data);
                } else {
                    this.showWhatsAppError(data.message);
                }
            } else {
                this.showWhatsAppError('Erro ao conectar com servidor');
            }
        } catch (error) {
            console.error('❌ Erro ao verificar status WhatsApp:', error);
            this.showWhatsAppError('Erro de conexão');
        }
    }

    updateWhatsAppStatus(status) {
        const container = document.getElementById('whatsappStatusContent');
        
        this.whatsappStatus = status;

        if (status.connected && status.ready) {
            // WhatsApp conectado
            container.innerHTML = `
                <div class="text-center">
                    <i class="fas fa-check-circle fa-3x text-success mb-3"></i>
                    <h6 class="text-success">Conectado</h6>
                    <p class="mb-2"><strong>Número:</strong> ${status.phoneNumber}</p>
                    <p class="mb-2"><strong>Status:</strong> Pronto para envio</p>
                    <small class="text-muted">Última verificação: ${new Date().toLocaleTimeString('pt-BR')}</small>
                </div>
            `;
            
            // Esconder QR Code se estiver visível
            document.getElementById('qrCodeCard').style.display = 'none';
            
        } else if (status.qrCode) {
            // Precisa escanear QR Code
            container.innerHTML = `
                <div class="text-center">
                    <i class="fas fa-qrcode fa-3x text-warning mb-3"></i>
                    <h6 class="text-warning">Aguardando QR Code</h6>
                    <p class="mb-2">Escaneie o QR Code abaixo</p>
                    <small class="text-muted">Use o WhatsApp do seu celular</small>
                </div>
            `;
            
            // Mostrar QR Code
            this.showQRCode(status.qrCode);
            
        } else {
            // Desconectado
            container.innerHTML = `
                <div class="text-center">
                    <i class="fas fa-times-circle fa-3x text-danger mb-3"></i>
                    <h6 class="text-danger">Desconectado</h6>
                    <p class="mb-3">WhatsApp não está conectado</p>
                    <button class="btn btn-warning btn-sm" onclick="statusModule.reconnectWhatsApp()">
                        <i class="fas fa-plug me-1"></i>Reconectar
                    </button>
                </div>
            `;
            
            // Esconder QR Code
            document.getElementById('qrCodeCard').style.display = 'none';
        }
    }

    showWhatsAppError(message) {
        const container = document.getElementById('whatsappStatusContent');
        container.innerHTML = `
            <div class="text-center">
                <i class="fas fa-exclamation-triangle fa-3x text-danger mb-3"></i>
                <h6 class="text-danger">Erro</h6>
                <p class="mb-3">${message}</p>
                <button class="btn btn-primary btn-sm" onclick="statusModule.checkWhatsAppStatus()">
                    <i class="fas fa-sync-alt me-1"></i>Tentar Novamente
                </button>
            </div>
        `;
    }

    showQRCode(qrCodeData) {
        const qrCard = document.getElementById('qrCodeCard');
        const qrContainer = document.getElementById('qrCodeContainer');
        
        qrCard.style.display = 'block';
        qrContainer.innerHTML = `
            <img src="data:image/png;base64,${qrCodeData}" alt="QR Code WhatsApp" class="img-fluid" style="max-width: 300px;">
        `;
    }

    async checkDatabaseStatus() {
        try {
            const response = await fetch('/api/database/status', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    this.updateDatabaseStatus(data.data);
                } else {
                    this.showDatabaseError(data.message);
                }
            } else {
                this.showDatabaseError('Erro ao conectar com servidor');
            }
        } catch (error) {
            console.error('❌ Erro ao verificar status do banco:', error);
            this.showDatabaseError('Erro de conexão');
        }
    }

    updateDatabaseStatus(status) {
        const container = document.getElementById('databaseStatusContent');
        
        this.databaseStatus = status;

        if (status.connected) {
            container.innerHTML = `
                <div class="text-center">
                    <i class="fas fa-check-circle fa-3x text-success mb-3"></i>
                    <h6 class="text-success">Conectado</h6>
                    <p class="mb-2"><strong>Arquivo:</strong> ${status.filename || 'whatsapp_multiuser.db'}</p>
                    <p class="mb-2"><strong>Tamanho:</strong> ${status.size || 'N/A'}</p>
                    <p class="mb-2"><strong>Tabelas:</strong> ${status.tables || 'N/A'}</p>
                    <small class="text-muted">Última verificação: ${new Date().toLocaleTimeString('pt-BR')}</small>
                </div>
            `;
        } else {
            this.showDatabaseError('Banco de dados não está acessível');
        }
    }

    showDatabaseError(message) {
        const container = document.getElementById('databaseStatusContent');
        container.innerHTML = `
            <div class="text-center">
                <i class="fas fa-times-circle fa-3x text-danger mb-3"></i>
                <h6 class="text-danger">Erro</h6>
                <p class="mb-3">${message}</p>
                <button class="btn btn-primary btn-sm" onclick="statusModule.checkDatabaseStatus()">
                    <i class="fas fa-sync-alt me-1"></i>Verificar Novamente
                </button>
            </div>
        `;
    }

    async loadSystemStats() {
        try {
            const response = await fetch('/api/system/stats', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    this.updateSystemStats(data.data);
                }
            }
        } catch (error) {
            console.error('❌ Erro ao carregar estatísticas:', error);
        }
    }

    updateSystemStats(stats) {
        // Atualizar contadores
        document.getElementById('totalConversations').textContent = stats.conversations || '-';
        document.getElementById('totalMessages').textContent = stats.messages || '-';
        document.getElementById('totalLeads').textContent = stats.flows || '-';
        document.getElementById('automationStatus').textContent = stats.activeConversations || '-';
    }

    async refreshStatus() {
        console.log('🔄 Atualizando status completo...');
        
        // Mostrar loading nos containers
        this.showLoadingInContainers();
        
        // Carregar todos os status
        await Promise.all([
            this.checkWhatsAppStatus(),
            this.checkDatabaseStatus(),
            this.loadSystemStats()
        ]);
        
        console.log('✅ Status atualizado');
    }

    showLoadingInContainers() {
        const whatsappContainer = document.getElementById('whatsappStatusContent');
        const databaseContainer = document.getElementById('databaseStatusContent');
        
        const loadingHTML = `
            <div class="text-center">
                <i class="fas fa-spinner fa-spin fa-2x mb-3"></i>
                <p>Verificando...</p>
            </div>
        `;
        
        whatsappContainer.innerHTML = loadingHTML;
        databaseContainer.innerHTML = loadingHTML;
    }

    async reconnectWhatsApp() {
        try {
            console.log('🔄 Tentando reconectar WhatsApp...');
            
            const response = await fetch('/api/whatsapp/reconnect', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    alert('Reconexão iniciada! Aguarde alguns segundos...');
                    
                    // Verificar status após alguns segundos
                    setTimeout(() => {
                        this.checkWhatsAppStatus();
                    }, 5000);
                } else {
                    alert('Erro ao reconectar: ' + data.message);
                }
            } else {
                alert('Erro ao conectar com servidor');
            }
        } catch (error) {
            console.error('❌ Erro ao reconectar:', error);
            alert('Erro ao reconectar WhatsApp');
        }
    }

    async generateNewQR() {
        try {
            console.log('🔄 Gerando novo QR Code...');
            
            const response = await fetch('/api/whatsapp/generate-qr', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success && data.data.qrCode) {
                    this.showQRCode(data.data.qrCode);
                    alert('Novo QR Code gerado! Escaneie com seu WhatsApp.');
                } else {
                    alert('Erro ao gerar QR Code: ' + data.message);
                }
            } else {
                alert('Erro ao conectar com servidor');
            }
        } catch (error) {
            console.error('❌ Erro ao gerar QR Code:', error);
            alert('Erro ao gerar QR Code');
        }
    }

    cleanup() {
        // Limpar interval
        if (this.statusInterval) {
            clearInterval(this.statusInterval);
            this.statusInterval = null;
        }
        
        // Reset status
        this.whatsappStatus = { connected: false, ready: false, phoneNumber: null, qrCode: null };
        this.databaseStatus = { connected: false, lastCheck: null, error: null };
        
        console.log('🧹 Status Module limpo');
    }
}

// Instância global
window.StatusModule = StatusModule;
window.statusModule = null; // Será criada pelo main app

console.log('📊 Status Module carregado');


