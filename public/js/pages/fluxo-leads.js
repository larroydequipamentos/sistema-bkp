/**
 * 👥 Módulo Fluxo - Leads
 * Gerenciamento completo de leads
 */

class FluxoLeadsModule {
    constructor(app) {
        this.app = app;
        this.leads = [];
        this.currentEditingLead = null;
        this.filters = {
            search: '',
            category: ''
        };
        
        console.log('👥 Fluxo Leads Module inicializado');
    }

    async init() {
        try {
            console.log('🔄 Inicializando módulo Fluxo - Leads...');
            
            // Renderizar interface
            this.renderInterface();
            
            // Carregar dados
            await this.loadLeads();
            
            // Setup event listeners
            this.setupEventListeners();
            
            console.log('✅ Módulo Fluxo - Leads inicializado');
        } catch (error) {
            console.error('❌ Erro ao inicializar Fluxo - Leads:', error);
        }
    }

    renderInterface() {
        const tabContent = document.getElementById('tabContent');
        
        tabContent.innerHTML = `
            <div class="card">
                <div class="card-header d-flex justify-content-between align-items-center">
                    <h5 class="mb-0">
                        <i class="fas fa-users me-2"></i>Gerenciamento de Leads
                    </h5>
                    <div class="d-flex gap-2">
                        <button class="btn btn-success btn-sm" onclick="fluxoLeadsModule.showAddLeadModal()">
                            <i class="fas fa-plus me-1"></i>Adicionar Lead
                        </button>
                        <button class="btn btn-info btn-sm" onclick="fluxoLeadsModule.showAddFluxoModal()">
                            <i class="fas fa-flow me-1"></i>Adicionar ao Fluxo
                        </button>
                    </div>
                </div>
                <div class="card-body">
                    <!-- Filtros -->
                    <div class="row mb-3">
                        <div class="col-md-6">
                            <input type="text" class="form-control" id="fluxoSearchInput" placeholder="Buscar por nome ou telefone...">
                        </div>
                        <div class="col-md-4">
                            <select class="form-select" id="fluxoCategoryFilter">
                                <option value="">Todas as categorias</option>
                            </select>
                        </div>
                        <div class="col-md-2">
                            <button class="btn btn-outline-secondary w-100" onclick="fluxoLeadsModule.clearFilters()">
                                <i class="fas fa-times me-1"></i>Limpar
                            </button>
                        </div>
                    </div>
                    
                    <!-- Tabela de Leads -->
                    <div class="table-responsive">
                        <table class="table table-striped">
                            <thead>
                                <tr>
                                    <th>Nome</th>
                                    <th>Telefone</th>
                                    <th>Categoria</th>
                                    <th>Fluxo</th>
                                    <th>Seção</th>
                                    <th>Status</th>
                                    <th>Mensagens</th>
                                    <th>Próximo Contato</th>
                                    <th>Ações</th>
                                </tr>
                            </thead>
                            <tbody id="leadsTableBody">
                                <tr>
                                    <td colspan="9" class="text-center">
                                        <i class="fas fa-spinner fa-spin me-2"></i>Carregando leads...
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Modal Adicionar Lead -->
            <div class="modal fade" id="addLeadModal" tabindex="-1">
                <div class="modal-dialog">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                <i class="fas fa-user-plus me-2"></i>Adicionar Novo Lead
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <form id="addLeadForm">
                                <div class="mb-3">
                                    <label for="leadNome" class="form-label">Nome *</label>
                                    <input type="text" class="form-control" id="leadNome" required>
                                </div>
                                <div class="mb-3">
                                    <label for="leadTelefone" class="form-label">Telefone *</label>
                                    <input type="text" class="form-control" id="leadTelefone" placeholder="5548999999999" required>
                                </div>
                                <div class="mb-3">
                                    <label for="leadCategoria" class="form-label">Categoria *</label>
                                    <select class="form-select" id="leadCategoria" required>
                                        <option value="">Selecione uma categoria...</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="leadInteresse" class="form-label">Interesse/Seção</label>
                                    <select class="form-select" id="leadInteresse">
                                        <option value="">Selecione um interesse...</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="leadProximoContato" class="form-label">Próximo Contato</label>
                                    <input type="datetime-local" class="form-control" id="leadProximoContato">
                                </div>
                            </form>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-success" onclick="fluxoLeadsModule.saveNewLead()">
                                <i class="fas fa-save me-1"></i>Salvar Lead
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Modal Editar Lead -->
            <div class="modal fade" id="editLeadModal" tabindex="-1">
                <div class="modal-dialog">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                <i class="fas fa-edit me-2"></i>Editar Lead
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <form id="editLeadForm">
                                <input type="hidden" id="editLeadId">
                                <div class="mb-3">
                                    <label for="editLeadNome" class="form-label">Nome *</label>
                                    <input type="text" class="form-control" id="editLeadNome" required>
                                </div>
                                <div class="mb-3">
                                    <label for="editLeadTelefone" class="form-label">Telefone *</label>
                                    <input type="text" class="form-control" id="editLeadTelefone" required>
                                </div>
                                <div class="mb-3">
                                    <label for="editLeadCategoria" class="form-label">Categoria *</label>
                                    <select class="form-select" id="editLeadCategoria" required>
                                        <option value="">Selecione uma categoria...</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="editLeadInteresse" class="form-label">Interesse/Seção</label>
                                    <select class="form-select" id="editLeadInteresse">
                                        <option value="">Selecione um interesse...</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="editLeadProximoContato" class="form-label">Próximo Contato</label>
                                    <input type="datetime-local" class="form-control" id="editLeadProximoContato">
                                </div>
                                <div class="mb-3">
                                    <label for="editLeadStatus" class="form-label">Status</label>
                                    <select class="form-select" id="editLeadStatus">
                                        <option value="ativo">Ativo</option>
                                        <option value="pausado">Pausado</option>
                                        <option value="inativo">Inativo</option>
                                    </select>
                                </div>
                            </form>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-primary" onclick="fluxoLeadsModule.saveLeadEdit()">
                                <i class="fas fa-save me-1"></i>Salvar Alterações
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    setupEventListeners() {
        // Filtro de busca
        const searchInput = document.getElementById('fluxoSearchInput');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.filters.search = e.target.value;
                this.filterLeads();
            });
        }

        // Filtro de categoria
        const categoryFilter = document.getElementById('fluxoCategoryFilter');
        if (categoryFilter) {
            categoryFilter.addEventListener('change', (e) => {
                this.filters.category = e.target.value;
                this.filterLeads();
            });
        }
    }

    async loadLeads() {
        try {
            const response = await fetch('/fluxo/leads', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            const data = await response.json();
            
            if (data.success) {
                this.leads = data.data;
                this.renderLeadsTable();
                console.log('✅ Leads carregados:', this.leads.length);
            } else {
                console.error('Erro ao carregar leads:', data.message);
            }
        } catch (error) {
            console.error('❌ Erro ao carregar leads:', error);
            document.getElementById('leadsTableBody').innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-danger">
                        <i class="fas fa-exclamation-triangle me-2"></i>Erro ao carregar leads
                    </td>
                </tr>
            `;
        }
    }

    renderLeadsTable() {
        const tbody = document.getElementById('leadsTableBody');
        
        if (this.leads.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-muted py-4">
                        <i class="fas fa-users fa-3x mb-3 d-block"></i>
                        <p>Nenhum lead encontrado</p>
                        <button class="btn btn-primary" onclick="fluxoLeadsModule.showAddLeadModal()">
                            <i class="fas fa-plus me-1"></i>Cadastrar Primeiro Lead
                        </button>
                    </td>
                </tr>
            `;
            return;
        }
        
        tbody.innerHTML = this.leads.map(lead => {
            const categoriaBase = lead.categoria ? lead.categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '') : '';
            
            return `
                <tr>
                    <td>
                        <div class="fw-bold">${lead.nome}</div>
                    </td>
                    <td>
                        <code>${lead.telefone}</code>
                    </td>
                    <td>
                        <span class="badge bg-info">${categoriaBase}</span>
                    </td>
                    <td>
                        <span class="badge bg-secondary">${categoriaBase} - Inicial</span>
                    </td>
                    <td>
                        <span class="badge bg-primary">${lead.interesse || 'N/A'}</span>
                    </td>
                    <td>
                        <span class="badge bg-${lead.status === 'ativo' ? 'success' : lead.status === 'pausado' ? 'warning' : 'secondary'}">
                            ${lead.status === 'ativo' ? 'Ativo' : lead.status === 'pausado' ? 'Pausado' : 'Inativo'}
                        </span>
                    </td>
                    <td>
                        <div class="d-flex align-items-center">
                            <span class="badge bg-primary me-2">${lead.mensagens_enviadas || 0}</span>
                            <small class="text-muted">enviadas</small>
                        </div>
                    </td>
                    <td>
                        <div class="small">
                            ${lead.proximo_contato ? 
                                new Date(lead.proximo_contato).toLocaleDateString('pt-BR') + ' ' + 
                                new Date(lead.proximo_contato).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}) : 
                                'Não agendado'
                            }
                        </div>
                    </td>
                    <td>
                        <div class="btn-group btn-group-sm">
                            ${lead.status === 'ativo' ? 
                                `<button class="btn btn-outline-warning" onclick="fluxoLeadsModule.pauseAutomation(${lead.id})" title="Pausar Automação">
                                    <i class="fas fa-pause"></i>
                                </button>` :
                                `<button class="btn btn-outline-success" onclick="fluxoLeadsModule.resumeAutomation(${lead.id})" title="Retomar Automação">
                                    <i class="fas fa-play"></i>
                                </button>`
                            }
                            <button class="btn btn-outline-primary" onclick="fluxoLeadsModule.editLead(${lead.id})" title="Editar">
                                <i class="fas fa-edit"></i>
                            </button>
                            <button class="btn btn-outline-danger" onclick="fluxoLeadsModule.deleteLead(${lead.id})" title="Deletar">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    setupEventListeners() {
        // Event listeners serão configurados após renderização
        setTimeout(() => {
            const searchInput = document.getElementById('fluxoSearchInput');
            const categoryFilter = document.getElementById('fluxoCategoryFilter');
            
            if (searchInput) {
                searchInput.addEventListener('input', (e) => {
                    this.filters.search = e.target.value;
                    this.filterLeads();
                });
            }
            
            if (categoryFilter) {
                categoryFilter.addEventListener('change', (e) => {
                    this.filters.category = e.target.value;
                    this.filterLeads();
                });
            }
        }, 100);
    }

    async showAddLeadModal() {
        try {
            // Carregar categorias disponíveis
            await this.loadCategoriasForModal('leadCategoria');
            
            // Mostrar modal
            const modal = new bootstrap.Modal(document.getElementById('addLeadModal'));
            modal.show();
        } catch (error) {
            console.error('Erro ao abrir modal de lead:', error);
            alert('Erro ao carregar dados para o modal');
        }
    }

    async showAddFluxoModal() {
        alert('Modal Adicionar ao Fluxo - será implementado');
    }

    async editLead(leadId) {
        alert(`Editar lead ${leadId} - será implementado`);
    }

    async deleteLead(leadId) {
        if (confirm('Deseja realmente deletar este lead?')) {
            alert(`Deletar lead ${leadId} - será implementado`);
        }
    }

    async pauseAutomation(leadId) {
        alert(`Pausar automação ${leadId} - será implementado`);
    }

    async resumeAutomation(leadId) {
        alert(`Retomar automação ${leadId} - será implementado`);
    }

    async saveNewLead() {
        alert('Salvar novo lead - será implementado');
    }

    async saveLeadEdit() {
        alert('Salvar edição de lead - será implementado');
    }

    clearFilters() {
        this.filters.search = '';
        this.filters.category = '';
        
        const searchInput = document.getElementById('fluxoSearchInput');
        const categoryFilter = document.getElementById('fluxoCategoryFilter');
        
        if (searchInput) searchInput.value = '';
        if (categoryFilter) categoryFilter.value = '';
        
        this.renderLeadsTable();
    }

    filterLeads() {
        let filteredLeads = [...this.leads];
        
        // Filtro por busca
        if (this.filters.search) {
            filteredLeads = filteredLeads.filter(lead => 
                lead.nome.toLowerCase().includes(this.filters.search.toLowerCase()) ||
                lead.telefone.includes(this.filters.search)
            );
        }
        
        // Filtro por categoria
        if (this.filters.category) {
            filteredLeads = filteredLeads.filter(lead => {
                const categoriaBase = lead.categoria ? lead.categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '') : '';
                return categoriaBase === this.filters.category;
            });
        }
        
        // Renderizar com dados filtrados
        const originalLeads = this.leads;
        this.leads = filteredLeads;
        this.renderLeadsTable();
        this.leads = originalLeads; // Restaurar dados originais
    }

    async loadCategoriasForModal(selectId, selectedValue = null) {
        try {
            const response = await fetch('/fluxo/categorias', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            if (response.ok) {
                const data = await response.json();
                const select = document.getElementById(selectId);
                
                if (select) {
                    select.innerHTML = '<option value="">Selecione uma categoria...</option>';
                    
                    if (data.success && data.data) {
                        data.data.forEach(categoria => {
                            const option = document.createElement('option');
                            option.value = categoria;
                            option.textContent = categoria;
                            
                            if (selectedValue && categoria === selectedValue) {
                                option.selected = true;
                            }
                            
                            select.appendChild(option);
                        });
                    }
                }
            }
        } catch (error) {
            console.error('Erro ao carregar categorias:', error);
        }
    }

    cleanup() {
        this.leads = [];
        this.currentEditingLead = null;
        this.filters = { search: '', category: '' };
        console.log('🧹 Fluxo Leads Module limpo');
    }
}

// Instância global
window.FluxoLeadsModule = FluxoLeadsModule;
window.fluxoLeadsModule = null; // Será criada pelo main app

console.log('👥 Fluxo Leads Module carregado');


