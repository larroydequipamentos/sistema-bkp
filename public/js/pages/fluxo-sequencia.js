/**
 * 📋 Módulo Fluxo - Sequência
 * Gerenciamento de sequências e funis
 */

class FluxoSequenciaModule {
    constructor(app) {
        this.app = app;
        this.sequencias = [];
        this.currentEditingSequencia = null;
        
        console.log('📋 Fluxo Sequencia Module inicializado');
    }

    async init() {
        try {
            console.log('🔄 Inicializando módulo Fluxo - Sequência...');
            
            // Renderizar interface
            this.renderInterface();
            
            // Carregar dados
            await this.loadSequencias();
            
            // Setup event listeners
            this.setupEventListeners();
            
            console.log('✅ Módulo Fluxo - Sequência inicializado');
        } catch (error) {
            console.error('❌ Erro ao inicializar Fluxo - Sequência:', error);
        }
    }

    renderInterface() {
        const tabContent = document.getElementById('tabContent');
        
        tabContent.innerHTML = `
            <div class="card">
                <div class="card-header d-flex justify-content-between align-items-center">
                    <h5 class="mb-0">
                        <i class="fas fa-list-ol me-2"></i>Gerenciamento de Sequências
                    </h5>
                    <div class="d-flex gap-2">
                        <button class="btn btn-success btn-sm" onclick="fluxoSequenciaModule.showAddSequenciaModal()">
                            <i class="fas fa-plus me-1"></i>Nova Sequência
                        </button>
                        <button class="btn btn-info btn-sm" onclick="fluxoSequenciaModule.showFunnelManagementModal()">
                            <i class="fas fa-cogs me-1"></i>Gerenciar Funis
                        </button>
                    </div>
                </div>
                <div class="card-body">
                    <!-- Filtros de Sequência -->
                    <div class="row mb-3">
                        <div class="col-md-6">
                            <select class="form-select" id="sequenciaCategoryFilter">
                                <option value="">Todas as categorias</option>
                            </select>
                        </div>
                        <div class="col-md-6">
                            <select class="form-select" id="sequenciaInteresseFilter">
                                <option value="">Todos os interesses</option>
                            </select>
                        </div>
                    </div>
                    
                    <!-- Tabela de Sequências -->
                    <div class="table-responsive">
                        <table class="table table-striped">
                            <thead>
                                <tr>
                                    <th>Categoria</th>
                                    <th>Interesse</th>
                                    <th>Intervalo</th>
                                    <th>Status</th>
                                    <th>Mensagens</th>
                                    <th>Ações</th>
                                </tr>
                            </thead>
                            <tbody id="sequenciasTableBody">
                                <tr>
                                    <td colspan="6" class="text-center">
                                        <i class="fas fa-spinner fa-spin me-2"></i>Carregando sequências...
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Modal Adicionar Sequência -->
            <div class="modal fade" id="addSequenciaModal" tabindex="-1">
                <div class="modal-dialog">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                <i class="fas fa-list-plus me-2"></i>Adicionar Nova Sequência
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <form id="addSequenciaForm">
                                <div class="mb-3">
                                    <label for="seqCategoria" class="form-label">Categoria *</label>
                                    <input type="text" class="form-control" id="seqCategoria" required>
                                </div>
                                <div class="mb-3">
                                    <label for="seqInteresse" class="form-label">Interesse/Seção *</label>
                                    <input type="text" class="form-control" id="seqInteresse" required>
                                </div>
                                <div class="mb-3">
                                    <label for="seqIntervalo" class="form-label">Intervalo (dias) *</label>
                                    <input type="number" class="form-control" id="seqIntervalo" min="1" required>
                                </div>
                                <div class="mb-3">
                                    <div class="form-check">
                                        <input class="form-check-input" type="checkbox" id="seqAtivo" checked>
                                        <label class="form-check-label" for="seqAtivo">
                                            Sequência Ativa
                                        </label>
                                    </div>
                                </div>
                            </form>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-success" onclick="fluxoSequenciaModule.saveNewSequencia()">
                                <i class="fas fa-save me-1"></i>Salvar Sequência
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Modal Gerenciar Funis -->
            <div class="modal fade" id="funnelManagementModal" tabindex="-1">
                <div class="modal-dialog modal-xl">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                <i class="fas fa-cogs me-2"></i>Gerenciamento de Funis
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <div class="row">
                                <div class="col-md-6">
                                    <h6>Categorias/Funis Disponíveis</h6>
                                    <div class="table-responsive">
                                        <table class="table table-sm">
                                            <thead>
                                                <tr>
                                                    <th>Categoria</th>
                                                    <th>Sequências</th>
                                                    <th>Ações</th>
                                                </tr>
                                            </thead>
                                            <tbody id="funnelCategoriesTable">
                                                <tr>
                                                    <td colspan="3" class="text-center">Carregando...</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                                <div class="col-md-6">
                                    <h6>Intervalos de Progressão</h6>
                                    <div class="table-responsive">
                                        <table class="table table-sm">
                                            <thead>
                                                <tr>
                                                    <th>De</th>
                                                    <th>Para</th>
                                                    <th>Dias</th>
                                                    <th>Ações</th>
                                                </tr>
                                            </thead>
                                            <tbody id="intervalosTable">
                                                <tr>
                                                    <td colspan="4" class="text-center">Carregando...</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Fechar</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    setupEventListeners() {
        setTimeout(() => {
            // Filtros serão implementados
        }, 100);
    }

    async loadSequencias() {
        try {
            const response = await fetch('/fluxo/sequencias', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            const data = await response.json();
            
            if (data.success) {
                this.sequencias = data.data;
                this.renderSequenciasTable();
                console.log('✅ Sequências carregadas:', this.sequencias.length);
            } else {
                console.error('Erro ao carregar sequências:', data.message);
            }
        } catch (error) {
            console.error('❌ Erro ao carregar sequências:', error);
            document.getElementById('sequenciasTableBody').innerHTML = `
                <tr>
                    <td colspan="6" class="text-center text-danger">
                        <i class="fas fa-exclamation-triangle me-2"></i>Erro ao carregar sequências
                    </td>
                </tr>
            `;
        }
    }

    renderSequenciasTable() {
        const tbody = document.getElementById('sequenciasTableBody');
        
        if (this.sequencias.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="text-center text-muted py-4">
                        <i class="fas fa-list-ol fa-3x mb-3 d-block"></i>
                        <p>Nenhuma sequência encontrada</p>
                        <button class="btn btn-primary" onclick="fluxoSequenciaModule.showAddSequenciaModal()">
                            <i class="fas fa-plus me-1"></i>Cadastrar Primeira Sequência
                        </button>
                    </td>
                </tr>
            `;
            return;
        }
        
        tbody.innerHTML = this.sequencias.map(seq => `
            <tr>
                <td>
                    <span class="badge bg-info">${seq.categoria}</span>
                </td>
                <td>
                    <span class="badge bg-secondary">${seq.interesse}</span>
                </td>
                <td>
                    <span class="badge bg-warning">${seq.intervalo_dias} dias</span>
                </td>
                <td>
                    <span class="badge bg-${seq.ativo ? 'success' : 'danger'}">
                        ${seq.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                </td>
                <td>
                    <span class="badge bg-primary">${seq.total_mensagens || 0}</span>
                </td>
                <td>
                    <div class="btn-group btn-group-sm">
                        <button class="btn btn-outline-info" onclick="fluxoSequenciaModule.viewSequencia(${seq.id})" title="Visualizar">
                            <i class="fas fa-eye"></i>
                        </button>
                        <button class="btn btn-outline-primary" onclick="fluxoSequenciaModule.editSequencia(${seq.id})" title="Editar">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn btn-outline-danger" onclick="fluxoSequenciaModule.deleteSequencia(${seq.id})" title="Deletar">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    }

    async showAddSequenciaModal() {
        const modal = new bootstrap.Modal(document.getElementById('addSequenciaModal'));
        modal.show();
    }

    async showFunnelManagementModal() {
        try {
            // Carregar dados dos funis
            await this.loadFunnelManagementData();
            
            // Mostrar modal
            const modal = new bootstrap.Modal(document.getElementById('funnelManagementModal'));
            modal.show();
        } catch (error) {
            console.error('Erro ao abrir modal de funis:', error);
            alert('Erro ao carregar dados dos funis');
        }
    }

    async saveNewSequencia() {
        alert('Salvar nova sequência - será implementado');
    }

    async viewSequencia(seqId) {
        alert(`Visualizar sequência ${seqId} - será implementado`);
    }

    async editSequencia(seqId) {
        alert(`Editar sequência ${seqId} - será implementado`);
    }

    async deleteSequencia(seqId) {
        if (confirm('Deseja realmente deletar esta sequência?')) {
            alert(`Deletar sequência ${seqId} - será implementado`);
        }
    }

    async loadFunnelManagementData() {
        // Implementação simplificada
        const categoriesTable = document.getElementById('funnelCategoriesTable');
        const intervalosTable = document.getElementById('intervalosTable');
        
        if (categoriesTable) {
            categoriesTable.innerHTML = '<tr><td colspan="3" class="text-center">Funcionalidade em desenvolvimento</td></tr>';
        }
        
        if (intervalosTable) {
            intervalosTable.innerHTML = '<tr><td colspan="4" class="text-center">Funcionalidade em desenvolvimento</td></tr>';
        }
    }

    cleanup() {
        this.sequencias = [];
        this.currentEditingSequencia = null;
        console.log('🧹 Fluxo Sequencia Module limpo');
    }
}

// Instância global
window.FluxoSequenciaModule = FluxoSequenciaModule;
window.fluxoSequenciaModule = null; // Será criada pelo main app

console.log('📋 Fluxo Sequencia Module carregado');


