/**
 * 👥 Leads Module
 * Gerenciamento completo de leads
 * Database-First Architecture
 */

class LeadsModule {
    constructor() {
        this.currentEditingLead = null;
        this.filters = {
            search: '',
            category: ''
        };
        console.log('👥 Leads Module inicializado');
    }

    // ===== CARREGAMENTO =====

    async loadLeads() {
        try {
            const leads = await cache.getLeads();
            this.renderLeadsTable(leads);
            return leads;
        } catch (error) {
            console.error('❌ Erro ao carregar leads:', error);
            showAlert('error', 'Erro ao carregar leads');
            return [];
        }
    }

    async reloadLeads() {
        try {
            const leads = await cache.getLeads(true); // Force reload
            this.renderLeadsTable(leads);
            return leads;
        } catch (error) {
            console.error('❌ Erro ao recarregar leads:', error);
            return [];
        }
    }

    // ===== RENDERIZAÇÃO =====

    renderLeadsTable(leads) {
        const tbody = document.getElementById('fluxoTableBody');
        if (!tbody) return;

        if (leads.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-muted py-4">
                        <i class="fas fa-users fa-3x mb-3 d-block"></i>
                        <p>Nenhum lead encontrado</p>
                        <button class="btn btn-primary" onclick="leads.showCreateModal()">
                            <i class="fas fa-plus me-1"></i>Cadastrar Primeiro Lead
                        </button>
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = leads.map(lead => {
            const categoriaBase = lead.categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '');
            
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
                                `<button class="btn btn-outline-warning" onclick="leads.pauseAutomation(${lead.id})" title="Pausar Automação">
                                    <i class="fas fa-pause"></i>
                                </button>` :
                                `<button class="btn btn-outline-success" onclick="leads.resumeAutomation(${lead.id})" title="Retomar Automação">
                                    <i class="fas fa-play"></i>
                                </button>`
                            }
                            <button class="btn btn-outline-primary" onclick="leads.editLead(${lead.id})" title="Editar">
                                <i class="fas fa-edit"></i>
                            </button>
                            <button class="btn btn-outline-danger" onclick="leads.deleteLead(${lead.id})" title="Deletar">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    // ===== EDIÇÃO =====

    async editLead(leadId) {
        try {
            console.log('✏️ Editando lead:', leadId);
            
            const leads = await cache.getLeads();
            const lead = leads.find(l => l.id == leadId);
            
            if (!lead) {
                showAlert('error', 'Lead não encontrado');
                return;
            }

            this.currentEditingLead = lead;
            await this.showEditModal(lead);
            
        } catch (error) {
            console.error('❌ Erro ao editar lead:', error);
            showAlert('error', 'Erro ao carregar dados do lead');
        }
    }

    async showEditModal(lead) {
        // Carregar fluxos para o select
        const flows = await cache.getFlows();
        const categoriaBase = lead.categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '');
        
        // Encontrar fluxo atual
        const currentFlow = flows.find(f => f.categoria === categoriaBase);
        
        console.log('📝 Preparando modal de edição:', {
            lead: lead.nome,
            categoria: categoriaBase,
            fluxoAtual: currentFlow?.nome
        });

        // TODO: Implementar modal de edição modular
        // Por enquanto, usar a função existente
        if (typeof editLead === 'function') {
            editLead(lead.id);
        }
    }

    async updateLead(leadId, leadData) {
        try {
            console.log('💾 Atualizando lead:', leadId);
            
            const result = await api.updateLead(leadId, leadData);
            
            if (result.success) {
                showAlert('success', 'Lead atualizado com sucesso!');
                
                // Atualizar cache local imediatamente
                cache.updateLeadInCache(leadId, leadData);
                
                // Re-renderizar tabela
                const leads = await cache.getLeads();
                this.renderLeadsTable(leads);
                
                // Recarregar do banco em background
                setTimeout(() => {
                    cache.invalidateLeads();
                    this.reloadLeads();
                }, 500);
                
                return true;
            } else {
                showAlert('error', 'Erro ao atualizar lead: ' + result.message);
                return false;
            }
            
        } catch (error) {
            console.error('❌ Erro ao atualizar lead:', error);
            showAlert('error', 'Erro ao atualizar lead');
            return false;
        }
    }

    // ===== AUTOMAÇÃO =====

    async pauseAutomation(leadId) {
        try {
            console.log('⏸️ Pausando automação:', leadId);
            
            const result = await api.pauseLead(leadId);
            
            if (result.success) {
                showAlert('success', 'Automação pausada com sucesso!');
                
                // Atualizar cache local
                cache.updateLeadInCache(leadId, { status: 'pausado' });
                
                // Re-renderizar tabela
                const leads = await cache.getLeads();
                this.renderLeadsTable(leads);
                
                return true;
            } else {
                showAlert('error', 'Erro ao pausar automação: ' + result.message);
                return false;
            }
            
        } catch (error) {
            console.error('❌ Erro ao pausar automação:', error);
            showAlert('error', 'Erro ao pausar automação');
            return false;
        }
    }

    async resumeAutomation(leadId) {
        try {
            console.log('▶️ Retomando automação:', leadId);
            
            const result = await api.resumeLead(leadId);
            
            if (result.success) {
                showAlert('success', 'Automação retomada com sucesso!');
                
                // Atualizar cache local
                cache.updateLeadInCache(leadId, { 
                    status: 'ativo',
                    proximo_contato: new Date().toISOString()
                });
                
                // Re-renderizar tabela
                const leads = await cache.getLeads();
                this.renderLeadsTable(leads);
                
                return true;
            } else {
                showAlert('error', 'Erro ao retomar automação: ' + result.message);
                return false;
            }
            
        } catch (error) {
            console.error('❌ Erro ao retomar automação:', error);
            showAlert('error', 'Erro ao retomar automação');
            return false;
        }
    }

    // ===== FILTROS =====

    async filterLeads() {
        try {
            const leads = await cache.getLeads();
            
            let filteredLeads = leads;
            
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
                    const categoriaBase = lead.categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '');
                    return categoriaBase === this.filters.category;
                });
            }
            
            console.log(`🔍 Filtros aplicados: ${filteredLeads.length}/${leads.length} leads`);
            this.renderLeadsTable(filteredLeads);
            
        } catch (error) {
            console.error('❌ Erro ao filtrar leads:', error);
        }
    }

    setSearchFilter(searchTerm) {
        this.filters.search = searchTerm;
        this.filterLeads();
    }

    setCategoryFilter(category) {
        this.filters.category = category;
        this.filterLeads();
    }

    clearFilters() {
        this.filters.search = '';
        this.filters.category = '';
        
        const searchInput = document.getElementById('fluxoSearchInput');
        const categoryFilter = document.getElementById('fluxoCategoryFilter');
        
        if (searchInput) searchInput.value = '';
        if (categoryFilter) categoryFilter.value = '';
        
        this.loadLeads();
    }

    // ===== INICIALIZAÇÃO =====

    async init() {
        console.log('🚀 Inicializando Leads Module...');
        await this.loadLeads();
        this.setupEventListeners();
        console.log('✅ Leads Module inicializado');
    }

    setupEventListeners() {
        // Event listeners para filtros
        const searchInput = document.getElementById('fluxoSearchInput');
        const categoryFilter = document.getElementById('fluxoCategoryFilter');
        
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.setSearchFilter(e.target.value);
            });
        }
        
        if (categoryFilter) {
            categoryFilter.addEventListener('change', (e) => {
                this.setCategoryFilter(e.target.value);
            });
        }
    }
}

// Instância global do módulo de leads
const leads = new LeadsModule();

// Exportar para uso global
window.leads = leads;

console.log('👥 Leads Module carregado');


