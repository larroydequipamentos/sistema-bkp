/**
 * 📧 Módulo Fluxo - Mensagens
 * Gerenciamento de mensagens por categoria
 */

class FluxoMensagensModule {
    constructor(app) {
        this.app = app;
        this.mensagens = [];
        this.currentEditingMensagem = null;
        
        console.log('📧 Fluxo Mensagens Module inicializado');
    }

    async init() {
        try {
            console.log('🔄 Inicializando módulo Fluxo - Mensagens...');
            
            // Renderizar interface
            this.renderInterface();
            
            // Carregar dados
            await this.loadMensagens();
            
            // Setup event listeners
            this.setupEventListeners();
            
            console.log('✅ Módulo Fluxo - Mensagens inicializado');
        } catch (error) {
            console.error('❌ Erro ao inicializar Fluxo - Mensagens:', error);
        }
    }

    renderInterface() {
        const tabContent = document.getElementById('tabContent');
        
        tabContent.innerHTML = `
            <div class="card">
                <div class="card-header d-flex justify-content-between align-items-center">
                    <h5 class="mb-0">
                        <i class="fas fa-envelope me-2"></i>Gerenciamento de Mensagens
                    </h5>
                    <button class="btn btn-success btn-sm" onclick="fluxoMensagensModule.showAddMensagemModal()">
                        <i class="fas fa-plus me-1"></i>Nova Mensagem
                    </button>
                </div>
                <div class="card-body">
                    <!-- Filtros de Mensagens -->
                    <div class="row mb-3">
                        <div class="col-md-6">
                            <select class="form-select" id="mensagemCategoryFilter">
                                <option value="">Todas as categorias</option>
                            </select>
                        </div>
                        <div class="col-md-6">
                            <input type="text" class="form-control" id="mensagemSearchInput" placeholder="Buscar mensagem...">
                        </div>
                    </div>
                    
                    <!-- Tabela de Mensagens -->
                    <div class="table-responsive">
                        <table class="table table-striped">
                            <thead>
                                <tr>
                                    <th>Categoria</th>
                                    <th>Interesse</th>
                                    <th>Posição</th>
                                    <th>Tipo</th>
                                    <th>Conteúdo</th>
                                    <th>Ações</th>
                                </tr>
                            </thead>
                            <tbody id="mensagensTableBody">
                                <tr>
                                    <td colspan="6" class="text-center">
                                        <i class="fas fa-spinner fa-spin me-2"></i>Carregando mensagens...
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Modal Adicionar Mensagem -->
            <div class="modal fade" id="addMensagemModal" tabindex="-1">
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                <i class="fas fa-envelope-plus me-2"></i>Adicionar Nova Mensagem
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <form id="addMensagemForm">
                                <div class="row">
                                    <div class="col-md-6">
                                        <div class="mb-3">
                                            <label for="msgCategoria" class="form-label">Categoria *</label>
                                            <select class="form-select" id="msgCategoria" required>
                                                <option value="">Selecione uma categoria...</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div class="col-md-6">
                                        <div class="mb-3">
                                            <label for="msgInteresse" class="form-label">Interesse/Seção *</label>
                                            <select class="form-select" id="msgInteresse" required>
                                                <option value="">Selecione um interesse...</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <div class="row">
                                    <div class="col-md-6">
                                        <div class="mb-3">
                                            <label for="msgPosicao" class="form-label">Posição *</label>
                                            <input type="number" class="form-control" id="msgPosicao" min="1" required>
                                        </div>
                                    </div>
                                    <div class="col-md-6">
                                        <div class="mb-3">
                                            <label for="msgTipo" class="form-label">Tipo *</label>
                                            <select class="form-select" id="msgTipo" required>
                                                <option value="">Selecione o tipo...</option>
                                                <option value="texto">Texto</option>
                                                <option value="imagem">Imagem</option>
                                                <option value="video">Vídeo</option>
                                                <option value="audio">Áudio</option>
                                                <option value="documento">Documento</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <div class="mb-3">
                                    <label for="msgConteudo" class="form-label">Conteúdo da Mensagem *</label>
                                    <textarea class="form-control" id="msgConteudo" rows="4" required placeholder="Digite o conteúdo da mensagem..."></textarea>
                                </div>
                                <div class="mb-3" id="msgArquivoDiv" style="display: none;">
                                    <label for="msgArquivo" class="form-label">Arquivo</label>
                                    <input type="text" class="form-control" id="msgArquivo" placeholder="Caminho do arquivo (ex: /arquivos/imagem.jpg)">
                                </div>
                            </form>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-success" onclick="fluxoMensagensModule.saveNewMensagem()">
                                <i class="fas fa-save me-1"></i>Salvar Mensagem
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    setupEventListeners() {
        setTimeout(() => {
            // Filtro de categoria
            const categoryFilter = document.getElementById('mensagemCategoryFilter');
            if (categoryFilter) {
                categoryFilter.addEventListener('change', (e) => {
                    this.filterMensagens();
                });
            }

            // Busca de mensagem
            const searchInput = document.getElementById('mensagemSearchInput');
            if (searchInput) {
                searchInput.addEventListener('input', (e) => {
                    this.filterMensagens();
                });
            }
        }, 100);
    }

    async loadMensagens() {
        try {
            const response = await fetch('/fluxo/mensagens', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            const data = await response.json();
            
            if (data.success) {
                this.mensagens = data.data;
                this.renderMensagensTable();
                console.log('✅ Mensagens carregadas:', this.mensagens.length);
            } else {
                console.error('Erro ao carregar mensagens:', data.message);
            }
        } catch (error) {
            console.error('❌ Erro ao carregar mensagens:', error);
            document.getElementById('mensagensTableBody').innerHTML = `
                <tr>
                    <td colspan="6" class="text-center text-danger">
                        <i class="fas fa-exclamation-triangle me-2"></i>Erro ao carregar mensagens
                    </td>
                </tr>
            `;
        }
    }

    renderMensagensTable() {
        const tbody = document.getElementById('mensagensTableBody');
        
        if (this.mensagens.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="text-center text-muted py-4">
                        <i class="fas fa-envelope fa-3x mb-3 d-block"></i>
                        <p>Nenhuma mensagem encontrada</p>
                        <button class="btn btn-primary" onclick="fluxoMensagensModule.showAddMensagemModal()">
                            <i class="fas fa-plus me-1"></i>Cadastrar Primeira Mensagem
                        </button>
                    </td>
                </tr>
            `;
            return;
        }
        
        tbody.innerHTML = this.mensagens.map(msg => `
            <tr>
                <td>
                    <span class="badge bg-info">${msg.categoria}</span>
                </td>
                <td>
                    <span class="badge bg-secondary">${msg.interesse}</span>
                </td>
                <td>
                    <span class="badge bg-primary">${msg.posicao}</span>
                </td>
                <td>
                    <span class="badge bg-${msg.tipo === 'texto' ? 'success' : 'warning'}">${msg.tipo}</span>
                </td>
                <td>
                    <div class="text-truncate" style="max-width: 200px;" title="${msg.conteudo}">
                        ${msg.conteudo}
                    </div>
                </td>
                <td>
                    <div class="btn-group btn-group-sm">
                        <button class="btn btn-outline-primary" onclick="fluxoMensagensModule.editMensagem(${msg.id})" title="Editar">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn btn-outline-danger" onclick="fluxoMensagensModule.deleteMensagem(${msg.id})" title="Deletar">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    }

    async showAddMensagemModal() {
        try {
            // Setup do evento de mudança de tipo
            setTimeout(() => {
                const tipoSelect = document.getElementById('msgTipo');
                if (tipoSelect) {
                    tipoSelect.addEventListener('change', function() {
                        const arquivoDiv = document.getElementById('msgArquivoDiv');
                        if (this.value !== 'texto' && this.value !== '') {
                            arquivoDiv.style.display = 'block';
                        } else {
                            arquivoDiv.style.display = 'none';
                        }
                    });
                }

                // Setup do evento de mudança de categoria
                const categoriaSelect = document.getElementById('msgCategoria');
                if (categoriaSelect) {
                    categoriaSelect.addEventListener('change', function() {
                        fluxoMensagensModule.loadInteressesForModal('msgInteresse', this.value);
                    });
                }
            }, 100);
            
            // Carregar categorias
            await this.loadCategoriasForModal('msgCategoria');
            
            // Mostrar modal
            const modal = new bootstrap.Modal(document.getElementById('addMensagemModal'));
            modal.show();
        } catch (error) {
            console.error('Erro ao abrir modal de mensagem:', error);
            alert('Erro ao carregar dados para o modal');
        }
    }

    async saveNewMensagem() {
        alert('Salvar nova mensagem - será implementado');
    }

    async editMensagem(msgId) {
        alert(`Editar mensagem ${msgId} - será implementado`);
    }

    async deleteMensagem(msgId) {
        if (confirm('Deseja realmente deletar esta mensagem?')) {
            alert(`Deletar mensagem ${msgId} - será implementado`);
        }
    }

    filterMensagens() {
        // TODO: Implementar filtros
        console.log('Filtros de mensagens - será implementado');
    }

    async loadCategoriasForModal(selectId, selectedValue = null) {
        // Reutilizar função similar do módulo de leads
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

    async loadInteressesForModal(selectId, categoria, selectedValue = null) {
        try {
            if (!categoria) {
                const select = document.getElementById(selectId);
                if (select) {
                    select.innerHTML = '<option value="">Selecione uma categoria primeiro...</option>';
                }
                return;
            }
            
            const response = await fetch(`/fluxo/interesses/${encodeURIComponent(categoria)}`, {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            if (response.ok) {
                const data = await response.json();
                const select = document.getElementById(selectId);
                
                if (select) {
                    select.innerHTML = '<option value="">Selecione um interesse...</option>';
                    
                    if (data.success && data.data) {
                        data.data.forEach(interesse => {
                            const option = document.createElement('option');
                            option.value = interesse;
                            option.textContent = interesse;
                            
                            if (selectedValue && interesse === selectedValue) {
                                option.selected = true;
                            }
                            
                            select.appendChild(option);
                        });
                    }
                }
            }
        } catch (error) {
            console.error('Erro ao carregar interesses:', error);
        }
    }

    cleanup() {
        this.mensagens = [];
        this.currentEditingMensagem = null;
        console.log('🧹 Fluxo Mensagens Module limpo');
    }
}

// Instância global
window.FluxoMensagensModule = FluxoMensagensModule;
window.fluxoMensagensModule = null; // Será criada pelo main app

console.log('📧 Fluxo Mensagens Module carregado');


