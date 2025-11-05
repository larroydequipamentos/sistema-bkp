/**
 * 💬 Módulo de Conversas
 * Gerencia chat do WhatsApp com funcionalidades completas
 */

class ConversasModule {
    constructor(app) {
        this.app = app;
        this.conversations = [];
        this.currentConversation = null;
        this.messages = [];
        
        console.log('💬 Conversas Module inicializado');
    }

    async init() {
        try {
            console.log('🔄 Inicializando módulo de conversas...');
            
            // Renderizar interface
            this.renderInterface();
            
            // Verificar se API está funcionando
            await this.checkAPIConnection();
            
            // Carregar conversas
            await this.loadConversations();
            
            // Setup event listeners
            this.setupEventListeners();
            
            // Setup socket listeners
            this.setupSocketListeners();
            
            console.log('✅ Módulo de conversas inicializado');
        } catch (error) {
            console.error('❌ Erro ao inicializar conversas:', error);
        }
    }

    async checkAPIConnection() {
        try {
            const response = await fetch('/api/auth/verify', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            if (response.ok) {
                console.log('✅ API conectada e funcionando');
                return true;
            } else {
                console.log('⚠️ API não respondeu corretamente');
                return false;
            }
        } catch (error) {
            console.log('❌ Erro na conexão com API:', error);
            return false;
        }
    }

    renderInterface() {
        const tabContent = document.getElementById('tabContent');
        
        tabContent.innerHTML = `
            <div class="row main-chat-container">
                <!-- Lista de Conversas -->
                <div class="col-md-4">
                    <div class="card conversations-panel">
                        <div class="card-header d-flex justify-content-between align-items-center">
                            <h6 class="mb-0">
                                <i class="fas fa-comments me-2"></i>Conversas
                                <span class="badge bg-primary ms-2" id="conversationCount">0</span>
                            </h6>
                            <div class="btn-group">
                                <button class="btn btn-sm btn-outline-primary" onclick="conversasModule.refreshConversations()" title="Atualizar Lista">
                                    <i class="fas fa-sync-alt"></i>
                                </button>
                                <button class="btn btn-sm btn-outline-success" onclick="conversasModule.syncConversations()" title="Sincronizar WhatsApp">
                                    <i class="fas fa-download"></i>
                                </button>
                                <button class="btn btn-sm btn-outline-info" onclick="conversasModule.syncMessages()" title="Sincronizar Mensagens">
                                    <i class="fas fa-envelope"></i>
                                </button>
                            </div>
                        </div>
                        <div class="card-body p-0 d-flex flex-column">
                            <div class="p-3 border-bottom">
                                <input type="text" class="form-control" id="searchConversations" placeholder="Buscar conversas...">
                            </div>
                            <!-- Lista de conversas com scroll independente -->
                            <div id="conversationsList" class="conversations-list-container">
                                <div class="text-center p-4 text-muted">
                                    <i class="fas fa-spinner fa-spin fa-2x mb-3"></i>
                                    <p>Carregando conversas...</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Área do Chat -->
                <div class="col-md-8">
                    <div class="card chat-panel">
                        <div class="card-header d-flex justify-content-between align-items-center">
                            <div>
                                <h6 class="mb-0" id="chatTitle">Selecione uma conversa</h6>
                                <small class="text-muted" id="chatSubtitle">Clique em uma conversa para visualizar</small>
                            </div>
                            <div id="chatActions" class="d-none">
                                <div class="btn-group">
                                    <button class="btn btn-sm btn-outline-primary" onclick="conversasModule.markCurrentAsRead()">
                                        <i class="fas fa-check-double me-1"></i>Marcar como lida
                                    </button>
                                    <button class="btn btn-sm btn-outline-info" onclick="conversasModule.loadMoreMessages()">
                                        <i class="fas fa-history me-1"></i>Carregar histórico
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div class="card-body d-flex flex-column p-0">
                            <!-- Área de mensagens com scroll independente -->
                            <div id="messagesArea" class="chat-messages-container">
                                <div class="text-center text-muted" style="margin-top: 50px;">
                                    <i class="fas fa-comments fa-3x mb-3"></i>
                                    <p>Selecione uma conversa para ver as mensagens</p>
                                </div>
                            </div>
                            
                            <!-- Campo de input fixo na parte inferior -->
                            <div id="messageInput" class="p-3 border-top d-none">
                                <form id="sendMessageForm">
                                    <div class="input-group">
                                        <input type="text" class="form-control" id="messageText" placeholder="Digite sua mensagem...">
                                        <button class="btn btn-whatsapp" type="submit">
                                            <i class="fas fa-paper-plane"></i>
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    setupEventListeners() {
        // Form de envio de mensagem
        const messageForm = document.getElementById('sendMessageForm');
        if (messageForm) {
            messageForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.sendMessage();
            });
        }

        // Busca de conversas
        const searchInput = document.getElementById('searchConversations');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.filterConversations(e.target.value);
            });
        }
    }

    setupSocketListeners() {
        // Escutar novas mensagens
        socketModule.on('new-message', (data) => {
            this.handleNewMessage(data);
        });

        // Escutar atualizações de conversa
        socketModule.on('conversation-updated', (data) => {
            this.handleConversationUpdate(data);
        });

        // Escutar status do WhatsApp
        socketModule.on('whatsapp-status', (status) => {
            this.app.updateWhatsAppStatus(status);
        });
        
        // 🔥 NOVO: Escutar atualizações de mídia (quando download completa)
        socketModule.on('message-media-updated', (data) => {
            console.log('📥 Mídia atualizada via WebSocket:', data);
            this.handleMediaUpdate(data);
        });
    }
    
    // 🔥 NOVO: Atualizar mensagem quando mídia for baixada
    handleMediaUpdate(data) {
        try {
            const messageId = data.messageId || data.message_id;
            const mediaUrl = data.media_url || data.mediaUrl;
            
            if (!messageId || !mediaUrl) {
                console.warn('⚠️ Dados incompletos em message-media-updated:', data);
                return;
            }
            
            // Limpar ; codecs=opus da URL se existir
            const cleanUrl = mediaUrl.replace(/; codecs=[^/]*/g, '').trim();
            
            // Encontrar a mensagem na lista atual
            const msgIndex = this.messages.findIndex(m => 
                m.id === messageId || 
                m.messageId === messageId ||
                (m.message_id && m.message_id === messageId)
            );
            
            if (msgIndex >= 0) {
                // Atualizar URL na mensagem
                const msg = this.messages[msgIndex];
                msg.media_url = cleanUrl;
                msg.mediaUrl = cleanUrl;
                
                // Limpar filename se tiver ; codecs=
                if (msg.media_filename) {
                    msg.media_filename = msg.media_filename.replace(/; codecs=[^.]*/g, '').trim();
                }
                if (msg.mediaFilename) {
                    msg.mediaFilename = msg.mediaFilename.replace(/; codecs=[^.]*/g, '').trim();
                }
                
                console.log(`✅ Atualizando mídia na UI para mensagem ${messageId}: ${cleanUrl}`);
                console.log(`📋 Mensagem encontrada - ID: ${msg.id}, tipo: ${msg.message_type || msg.messageType}, content: ${msg.content}`);
                
                // Re-renderizar a mensagem específica
                const el = document.getElementById(`message-content-${msg.id}`);
                console.log(`🔍 Elemento encontrado: ${el ? 'SIM' : 'NÃO'}`);
                if (el) {
                    // Re-renderizar mídia usando a função renderMedia local
                    const type = (msg.message_type || msg.messageType || '').toLowerCase();
                    if (type === 'image' || type === 'video' || type === 'audio' || type === 'ptt') {
                        // Usar a função renderMedia que está no escopo de renderMessages
                        // Para isso, vamos recarregar as mensagens ou atualizar manualmente
                        const timeEl = el.querySelector('.message-time');
                        let mediaHtml = '';
                        
                        // 🔥 CRÍTICO: Normalizar URL para absoluta antes de usar
                        // Usar a função normalizeMediaUrl que está no escopo de renderMessages
                        const normalizedUrl = cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://') 
                            ? cleanUrl 
                            : cleanUrl.startsWith('/')
                                ? `${window.location.protocol}//${window.location.host}${cleanUrl}`
                                : `${window.location.protocol}//${window.location.host}/media/${cleanUrl}`;
                        
                        console.log(`🔍 [handleMediaUpdate] URL original: ${cleanUrl}`);
                        console.log(`🔍 [handleMediaUpdate] URL normalizada: ${normalizedUrl}`);
                        
                        // 🔥 CRÍTICO: Atualizar URL na mensagem para a normalizada
                        msg.media_url = normalizedUrl;
                        msg.mediaUrl = normalizedUrl;
                        
                        // Construir HTML da mídia baseado no tipo
                        if (type === 'image') {
                            mediaHtml = `<div class="media-wrapper"><img src="${normalizedUrl}" alt="imagem" class="img-fluid rounded" style="max-width:320px;cursor:zoom-in" onclick="window.open('${normalizedUrl}','_blank')" onerror="this.onerror=null; this.parentElement.innerHTML='<small class=\\'text-muted\\'>⚠️ Imagem não disponível</small>';" />${msg.content && msg.content !== '[Imagem]' ? `<div class="mt-2">${msg.content}</div>` : ''}</div>`;
                        } else if (type === 'video') {
                            mediaHtml = `<div class="media-wrapper"><video src="${normalizedUrl}" class="rounded" style="max-width:360px;max-height:240px" controls onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\\'alert alert-warning p-2 mb-0\\'><i class=\\'fas fa-video-slash me-2\\'></i>Vídeo não disponível</div>';"></video>${msg.content && msg.content !== '[Vídeo]' ? `<div class="mt-2">${msg.content}</div>` : ''}</div>`;
                        } else if (type === 'audio' || type === 'ptt') {
                            mediaHtml = `<div class="media-wrapper"><audio src="${normalizedUrl}" controls onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\\'alert alert-warning p-2 mb-0\\'><i class=\\'fas fa-volume-mute me-2\\'></i>Áudio não disponível</div>';"></audio>${msg.content && msg.content !== '[Áudio]' ? `<div class="mt-2">${msg.content}</div>` : ''}</div>`;
                        }
                        
                        if (mediaHtml) {
                            el.innerHTML = mediaHtml + (timeEl ? timeEl.outerHTML : '');
                            console.log(`✅ Mídia renderizada na UI: ${cleanUrl}`);
                        }
                    }
                } else {
                    // Se elemento não existe, recarregar mensagens da conversa atual
                    if (this.currentConversation) {
                        console.log('🔄 Recarregando mensagens para aplicar atualização de mídia...');
                        setTimeout(() => {
                            this.loadMessages(this.currentConversation.id);
                        }, 500);
                    }
                }
            } else {
                console.log(`⚠️ Mensagem ${messageId} não encontrada na lista atual. Pode estar em outra conversa.`);
            }
        } catch (error) {
            console.error('❌ Erro ao processar atualização de mídia:', error);
        }
    }

    async loadConversations() {
        try {
            console.log('📞 Carregando conversas...');
            
            const response = await fetch('/api/conversations', {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            const data = await response.json();
            
            if (data.success) {
                // Garantir telefones únicos - agrupar por telefone
                const uniqueConversations = this.removeDuplicatePhones(data.data);
                
                // Mapear dados do banco para o formato esperado
                this.conversations = uniqueConversations.map(conv => ({
                    id: conv.id,
                    contact_name: conv.contact_name,
                    phone_number: conv.contact_number,
                    contact_number: conv.contact_number,
                    last_message: conv.last_message,
                    last_message_time: conv.last_message_time,
                    unread_count: conv.unread_count || 0,
                    conversation_type: conv.conversation_type === 'group' ? 'group' : 'chat',
                    is_pinned: conv.pinned || false,
                    etiqueta: conv.labels || '',
                    group_id: conv.group_id
                }));
                
                this.renderConversations();
                console.log('✅ Conversas reais carregadas:', this.conversations.length, 'contatos únicos');
            } else {
                console.error('Erro ao carregar conversas:', data.message);
                this.showNoConversationsMessage();
            }
        } catch (error) {
            console.error('❌ Erro ao carregar conversas:', error);
            this.showNoConversationsMessage();
        }
    }

    showNoConversationsMessage() {
        const container = document.getElementById('conversationsList');
        if (container) {
            container.innerHTML = `
                <div class="text-center p-4 text-muted">
                    <i class="fas fa-exclamation-triangle fa-2x mb-3"></i>
                    <p>Erro ao carregar conversas</p>
                    <button class="btn btn-primary btn-sm" onclick="conversasModule.syncConversations()">
                        <i class="fas fa-sync me-1"></i>Sincronizar Conversas
                    </button>
                </div>
            `;
        }
    }

    removeDuplicatePhones(conversations) {
        const phoneMap = new Map();
        
        conversations.forEach(conv => {
            const phone = conv.phone_number || conv.contact_number || '';
            
            if (phone) {
                // Se já existe este telefone, manter o mais recente
                if (!phoneMap.has(phone) || 
                    new Date(conv.last_message_time || 0) > new Date(phoneMap.get(phone).last_message_time || 0)) {
                    phoneMap.set(phone, conv);
                }
            } else {
                // Para conversas sem telefone (grupos), usar ID como identificador
                phoneMap.set(`group_${conv.id}`, conv);
            }
        });
        
        const uniqueConversations = Array.from(phoneMap.values());
        console.log('📱 Telefones únicos processados:', uniqueConversations.length);
        
        return uniqueConversations;
    }


    renderConversations() {
        const container = document.getElementById('conversationsList');
        const countElement = document.getElementById('conversationCount');
        
        if (!container) return;
        
        countElement.textContent = this.conversations.length;

        if (this.conversations.length === 0) {
            container.innerHTML = `
                <div class="text-center p-4 text-muted">
                    <i class="fas fa-comments fa-2x mb-3"></i>
                    <p>Nenhuma conversa encontrada</p>
                </div>
            `;
            return;
        }

        // Ordenar conversas: fixadas primeiro, depois por data
        const sortedConversations = [...this.conversations].sort((a, b) => {
            if (a.is_pinned && !b.is_pinned) return -1;
            if (!a.is_pinned && b.is_pinned) return 1;
            return new Date(b.last_message_time || 0) - new Date(a.last_message_time || 0);
        });

        container.innerHTML = '';

        sortedConversations.forEach(conversation => {
            const item = document.createElement('div');
            const isPinned = conversation.is_pinned || false;
            const isRead = conversation.unread_count === 0;
            const etiqueta = conversation.etiqueta || '';
            
            item.className = `conversation-item ${isPinned ? 'pinned-conversation' : ''}`;
            item.setAttribute('data-conversation-id', conversation.id);
            item.onclick = () => this.selectConversation(conversation);

            const lastMessageTime = conversation.last_message_time 
                ? new Date(conversation.last_message_time).toLocaleTimeString('pt-BR', { 
                    hour: '2-digit', 
                    minute: '2-digit' 
                })
                : '';

            // Definir cor da etiqueta
            let etiquetaColor = '';
            switch(etiqueta) {
                case 'Interessado': etiquetaColor = 'bg-warning'; break;
                case 'Importante': etiquetaColor = 'bg-danger'; break;
                case 'Vendido': etiquetaColor = 'bg-success'; break;
                default: etiquetaColor = '';
            }

            item.innerHTML = `
                ${isPinned ? '<i class="fas fa-thumbtack position-absolute" style="top: 5px; left: 5px; color: #25D366; font-size: 12px;"></i>' : ''}
                
                <div class="conversation-avatar">
                    ${(conversation.contact_name || conversation.contact_number || '?').charAt(0).toUpperCase()}
                </div>
                
                <div class="flex-grow-1">
                    <div class="d-flex align-items-center">
                        <div class="fw-bold ${!isRead ? 'text-primary' : ''}">${conversation.contact_name || conversation.contact_number}</div>
                        ${etiqueta ? `<span class="badge ${etiquetaColor} ms-2" style="font-size: 10px;">${etiqueta}</span>` : ''}
                    </div>
                    <div class="text-muted small">${conversation.last_message || 'Nenhuma mensagem'}</div>
                </div>
                
                <div class="text-end d-flex flex-column align-items-end">
                    <div class="d-flex align-items-center gap-2">
                        <div class="small text-muted">${lastMessageTime}</div>
                        
                        <!-- Dropdown de 3 pontinhos -->
                        <div class="dropdown" onclick="event.stopPropagation();">
                            <button class="btn btn-sm btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" style="border: none; background: none; padding: 2px 6px;">
                                <i class="fas fa-ellipsis-v"></i>
                            </button>
                            <ul class="dropdown-menu dropdown-menu-end">
                                <!-- Etiquetas -->
                                <li><h6 class="dropdown-header">Etiquetas</h6></li>
                                <li><a class="dropdown-item ${etiqueta === 'Interessado' ? 'active' : ''}" href="#" onclick="conversasModule.setEtiqueta('${conversation.id}', 'Interessado')">
                                    <i class="fas fa-tag text-warning me-2"></i>Interessado
                                </a></li>
                                <li><a class="dropdown-item ${etiqueta === 'Importante' ? 'active' : ''}" href="#" onclick="conversasModule.setEtiqueta('${conversation.id}', 'Importante')">
                                    <i class="fas fa-tag text-danger me-2"></i>Importante
                                </a></li>
                                <li><a class="dropdown-item ${etiqueta === 'Vendido' ? 'active' : ''}" href="#" onclick="conversasModule.setEtiqueta('${conversation.id}', 'Vendido')">
                                    <i class="fas fa-tag text-success me-2"></i>Vendido
                                </a></li>
                                ${etiqueta ? `<li><a class="dropdown-item" href="#" onclick="conversasModule.setEtiqueta('${conversation.id}', '')">
                                    <i class="fas fa-times text-muted me-2"></i>Remover etiqueta
                                </a></li>` : ''}
                                
                                <li><hr class="dropdown-divider"></li>
                                
                                <!-- Status de leitura -->
                                ${isRead ? 
                                    `<li><a class="dropdown-item" href="#" onclick="conversasModule.markAsUnread('${conversation.id}')">
                                        <i class="fas fa-envelope text-primary me-2"></i>Marcar como não lida
                                    </a></li>` :
                                    `<li><a class="dropdown-item" href="#" onclick="conversasModule.markAsRead('${conversation.id}')">
                                        <i class="fas fa-envelope-open text-success me-2"></i>Marcar como lida
                                    </a></li>`
                                }
                                
                                <!-- Fixar/Desafixar -->
                                ${isPinned ? 
                                    `<li><a class="dropdown-item" href="#" onclick="conversasModule.unpinConversation('${conversation.id}')">
                                        <i class="fas fa-thumbtack text-muted me-2"></i>Desafixar do topo
                                    </a></li>` :
                                    `<li><a class="dropdown-item" href="#" onclick="conversasModule.pinConversation('${conversation.id}')">
                                        <i class="fas fa-thumbtack text-success me-2"></i>Fixar no topo
                                    </a></li>`
                                }
                            </ul>
                        </div>
                    </div>
                    
                    ${conversation.unread_count > 0 ? `<span class="badge bg-primary mt-1">${conversation.unread_count}</span>` : ''}
                </div>
            `;

            container.appendChild(item);
        });
    }

    async selectConversation(conversation) {
        try {
            console.log('📱 Selecionando conversa:', conversation.contact_name || conversation.phone_number);
            
            this.currentConversation = conversation;
            
            // Atualizar interface visual
            this.updateConversationSelection(conversation.id);
            
            // Carregar mensagens da conversa
            await this.loadMessages(conversation.id);
            
            // Mostrar área de input e ações
            const messageInput = document.getElementById('messageInput');
            const chatActions = document.getElementById('chatActions');
            
            if (messageInput) messageInput.classList.remove('d-none');
            if (chatActions) chatActions.classList.remove('d-none');
            
            // Atualizar título do chat
            const chatTitle = document.getElementById('chatTitle');
            const chatSubtitle = document.getElementById('chatSubtitle');
            
            if (chatTitle) {
                chatTitle.textContent = conversation.contact_name || conversation.phone_number || 'Conversa';
            }
            
            if (chatSubtitle) {
                if (conversation.conversation_type === 'group') {
                    chatSubtitle.textContent = 'Grupo';
                } else {
                    chatSubtitle.textContent = conversation.phone_number || 'Contato';
                }
            }
            
            console.log('✅ Conversa selecionada com sucesso');
            
        } catch (error) {
            console.error('❌ Erro ao selecionar conversa:', error);
            alert('Erro ao abrir conversa');
        }
    }

    updateConversationSelection(conversationId) {
        // Remover seleção anterior
        document.querySelectorAll('.conversation-item').forEach(item => {
            item.classList.remove('active');
        });
        
        // Adicionar seleção atual
        const selectedItem = document.querySelector(`[data-conversation-id="${conversationId}"]`);
        if (selectedItem) {
            selectedItem.classList.add('active');
        }
    }

    async loadMessages(conversationId) {
        try {
            console.log('📨 Carregando mensagens para conversa:', conversationId);
            
            const response = await fetch(`/api/messages/conversations/${conversationId}`, {
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                
                if (data.success) {
                    this.messages = data.data || [];
                    console.log('✅ Mensagens carregadas:', this.messages.length);
                    // Debug: mostrar primeiras mensagens com mídia
                    const mediaMessages = this.messages.filter(m => m.message_type && m.message_type !== 'text');
                    console.log('📷 Mensagens com mídia:', mediaMessages.length);
                    if (mediaMessages.length > 0) {
                        console.log('📷 Primeira mensagem com mídia:', mediaMessages[0]);
                        console.log('📷 URL da mídia:', mediaMessages[0].media_url || mediaMessages[0].mediaUrl || 'NÃO TEM');
                        console.log('📷 Tipo da mensagem:', mediaMessages[0].message_type || mediaMessages[0].messageType);
                    }
                    this.renderMessages();
                } else {
                    console.log('⚠️ Nenhuma mensagem encontrada para esta conversa');
                    this.messages = [];
                    this.renderMessages();
                }
            } else {
                console.log('⚠️ API não respondeu');
                this.messages = [];
                this.renderMessages();
            }
        } catch (error) {
            console.error('❌ Erro ao carregar mensagens:', error);
            this.messages = [];
            this.renderMessages();
        }
    }

    renderMessages() {
        const container = document.getElementById('messagesArea');
        
        if (this.messages.length === 0) {
            container.innerHTML = `
                <div class="text-center text-muted mt-5">
                    <i class="fas fa-comments fa-3x mb-3"></i>
                    <p>Nenhuma mensagem nesta conversa</p>
                </div>
            `;
            return;
        }

        const getMessageType = (msg) => {
            // 🔥 CRÍTICO: Verificar message_type PRIMEIRO (vem do banco, mais confiável)
            let raw = (msg.message_type || msg.messageType || '').toString().toLowerCase().trim();
            
            // Normalizar "ptt" (push-to-talk) para "audio"
            if (raw === 'ptt') raw = 'audio';
            
            // Se tem tipo válido do banco, usar ele (exceto 'text' e 'media' genéricos)
            if (raw && raw !== 'text' && raw !== 'media') {
                console.log(`✅ [getMessageType] Tipo encontrado no message_type: ${raw}`);
                return raw;
            }
            
            // Fallback: tentar detectar pelo conteúdo
            const c = (msg.content || '').toLowerCase();
            if (c.includes('[áudio]') || c.includes('[audio]')) return 'audio';
            if (c.includes('[imagem]') || c.includes('[image]') || c.includes('[foto]')) return 'image';
            if (c.includes('[vídeo]') || c.includes('[video]')) return 'video';
            if (c.includes('[documento]') || c.includes('[arquivo]') || c.includes('[document]')) return 'document';
            
            // Se tem media_url mas tipo não detectado, tentar pelo nome do arquivo
            const mediaUrl = msg.media_url || msg.mediaUrl || '';
            if (mediaUrl) {
                const urlLower = mediaUrl.toLowerCase();
                if (urlLower.includes('/image_') || urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png')) {
                    console.log(`🔄 [getMessageType] Tipo detectado como 'image' pela URL: ${mediaUrl.substring(0, 50)}...`);
                    return 'image';
                }
                if (urlLower.includes('/video_') || urlLower.includes('.mp4') || urlLower.includes('.avi')) return 'video';
                if (urlLower.includes('/audio_') || urlLower.includes('.mp3') || urlLower.includes('.ogg')) return 'audio';
            }
            
            console.log(`⚠️ [getMessageType] Tipo não detectado para msg.id=${msg.id}, raw=${raw}`);
            return '';
        };

    const normalizeMediaUrl = (url) => {
        if (!url) return null;
        if (url.startsWith('http://') || url.startsWith('https://')) return url;
        // Caminhos locais /media/... ou /uploads/... -> transformar em URL absoluta
        if (url.startsWith('/')) {
            return `${window.location.protocol}//${window.location.host}${url}`;
        }
        // Se não começa com /, assumir que é um caminho relativo e adicionar /uploads/
        if (!url.includes('/') && !url.startsWith('data:')) {
            return `${window.location.protocol}//${window.location.host}/uploads/${url}`;
        }
        return url;
    };

        const renderMedia = (msg) => {
            const type = getMessageType(msg);
            // 🔥 CRÍTICO: Verificar TODOS os formatos possíveis (snake_case, camelCase, kebab-case)
            let url = msg.media_url || msg.mediaUrl || msg['media-url'] || msg.media || null;
            
            console.log(`🔍 [DEBUG] renderMedia - msg.id: ${msg.id}, type: ${type}`);
            console.log(`🔍 [DEBUG] renderMedia - msg object keys:`, Object.keys(msg).filter(k => k.toLowerCase().includes('media')));
            console.log(`🔍 [DEBUG] renderMedia - media_url: ${msg.media_url || 'NÃO TEM'}`);
            console.log(`🔍 [DEBUG] renderMedia - mediaUrl: ${msg.mediaUrl || 'NÃO TEM'}`);
            console.log(`🔍 [DEBUG] renderMedia - url encontrada: ${url || 'NÃO TEM'}`);
            
            // 🔥 CRÍTICO: Limpar ; codecs=opus da URL antes de normalizar
            if (url) {
                url = url.replace(/; codecs=[^/]*/g, '').trim();
                url = url.replace(/codecs=[^/]*/g, '').trim();
            }
            
            url = normalizeMediaUrl(url);
            console.log(`🔍 [DEBUG] renderMedia - normalized_url: ${url}`);
            // 🔥 CRÍTICO: Se content for apenas placeholder "[Imagem]", "[Vídeo]", "[Áudio]", não mostrar
            let caption = msg.content || '';
            if (caption === '[Imagem]' || caption === '[Vídeo]' || caption === '[Áudio]' || caption === '[Audio]' || caption === '[Documento]') {
                caption = ''; // Não mostrar placeholder quando mídia está disponível
            }
            
            // 🔥 CRÍTICO: Se tem URL mas tipo não detectado, tentar detectar pelo nome do arquivo OU pelo message_type
            if (url && !type) {
                console.log(`🔄 [DEBUG] Tipo não detectado, tentando detectar...`);
                // Tentar usar message_type do banco se disponível
                const msgType = (msg.message_type || msg.messageType || '').toLowerCase();
                if (msgType && ['image', 'video', 'audio', 'ptt', 'document'].includes(msgType)) {
                    console.log(`✅ [DEBUG] Tipo encontrado no message_type: ${msgType}`);
                    // Renderizar baseado no tipo do banco
                    if (msgType === 'image') {
                        return `
                    <div class="media-wrapper">
                        <img src="${url}" alt="imagem" 
                             class="img-fluid rounded" 
                             style="max-width:320px;cursor:zoom-in" 
                             onclick="window.open('${url}','_blank')"
                             onerror="this.onerror=null; this.src='data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiB2aWV3Qm94PSIwIDAgMjAwIDIwMCI+PHJlY3Qgd2lkdGg9IjIwMCIgaGVpZ2h0PSIyMDAiIGZpbGw9IiNmOGY5ZmEiLz48dGV4dCB4PSI1MCUiIHk9IjQ1JSIgZm9udC1mYW1pbHk9IkFyaWFsIiBmb250LXNpemU9IjE0IiBmaWxsPSIjNmM3NTdkIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj7imqDvuI88L3RleHQ+PHRleHQgeD0iNTAlIiB5PSI2MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxMiIgZmlsbD0iIzZjNzU3ZCIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SW1hZ2VtIG7Do28gZGlzcG9uw612ZWw8L3RleHQ+PC9zdmc+'; this.style.cursor='default'; this.onclick=null; this.parentElement.innerHTML+='<small class=\"text-muted d-block mt-1\">⚠️ Mídia não disponível</small>';" />
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
                    }
                }
                // Tentar detectar pelo nome do arquivo
                const urlLower = url.toLowerCase();
                if (urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.gif') || urlLower.includes('.webp') || urlLower.includes('/image_')) {
                    console.log(`🔄 [DEBUG] Tipo detectado como 'image' pelo nome do arquivo`);
                    return `
                    <div class="media-wrapper">
                        <img src="${url}" alt="imagem" 
                             class="img-fluid rounded" 
                             style="max-width:320px;cursor:zoom-in" 
                             onclick="window.open('${url}','_blank')"
                             onerror="this.onerror=null; this.src='data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiB2aWV3Qm94PSIwIDAgMjAwIDIwMCI+PHJlY3Qgd2lkdGg9IjIwMCIgaGVpZ2h0PSIyMDAiIGZpbGw9IiNmOGY5ZmEiLz48dGV4dCB4PSI1MCUiIHk9IjQ1JSIgZm9udC1mYW1pbHk9IkFyaWFsIiBmb250LXNpemU9IjE0IiBmaWxsPSIjNmM3NTdkIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj7imqDvuI88L3RleHQ+PHRleHQgeD0iNTAlIiB5PSI2MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxMiIgZmlsbD0iIzZjNzU3ZCIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SW1hZ2VtIG7Do28gZGlzcG9uw612ZWw8L3RleHQ+PC9zdmc+'; this.style.cursor='default'; this.onclick=null; this.parentElement.innerHTML+='<small class=\"text-muted d-block mt-1\">⚠️ Mídia não disponível</small>';" />
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
                }
            }
            
            if (!url || !type) {
                console.log(`⚠️ [DEBUG] renderMedia - Skipping: url=${url}, type=${type}`);
                return null;
            }
            if (type === 'image') {
                return `
                    <div class="media-wrapper">
                        <img src="${url}" alt="imagem" 
                             class="img-fluid rounded" 
                             style="max-width:320px;cursor:zoom-in" 
                             onclick="window.open('${url}','_blank')"
                             onerror="this.onerror=null; this.src='data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiB2aWV3Qm94PSIwIDAgMjAwIDIwMCI+PHJlY3Qgd2lkdGg9IjIwMCIgaGVpZ2h0PSIyMDAiIGZpbGw9IiNmOGY5ZmEiLz48dGV4dCB4PSI1MCUiIHk9IjQ1JSIgZm9udC1mYW1pbHk9IkFyaWFsIiBmb250LXNpemU9IjE0IiBmaWxsPSIjNmM3NTdkIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIj7imqDvuI88L3RleHQ+PHRleHQgeD0iNTAlIiB5PSI2MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxMiIgZmlsbD0iIzZjNzU3ZCIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SW1hZ2VtIG7Do28gZGlzcG9uw612ZWw8L3RleHQ+PC9zdmc+'; this.style.cursor='default'; this.onclick=null; this.parentElement.innerHTML+='<small class=\"text-muted d-block mt-1\">⚠️ Mídia não disponível</small>';" />
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
            }
            if (type === 'video') {
                return `
                    <div class="media-wrapper">
                        <video src="${url}" 
                               class="rounded" 
                               style="max-width:360px;max-height:240px" 
                               controls
                               onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\'alert alert-warning p-2 mb-0\'><i class=\'fas fa-video-slash me-2\'></i>Vídeo não disponível</div>${caption ? `<div class=\'mt-2\'>${caption}</div>` : ''}';">
                        </video>
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
            }
            if (type === 'audio' || type === 'ptt') {
                return `
                    <div class="media-wrapper">
                        <audio src="${url}" 
                               controls
                               onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\'alert alert-warning p-2 mb-0\'><i class=\'fas fa-volume-mute me-2\'></i>Áudio não disponível</div>${caption ? `<div class=\'mt-2\'>${caption}</div>` : ''}';">
                        </audio>
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
            }
            if (type === 'document') {
                const name = msg.media_filename || msg.mediaFilename || 'arquivo';
                return `
                    <div class="media-wrapper">
                        <a href="${url}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-secondary">
                            <i class="fas fa-file-download me-1"></i>${name}
                        </a>
                        ${caption ? `<div class="mt-2">${caption}</div>` : ''}
                    </div>
                `;
            }
            return null;
        };

        container.innerHTML = this.messages.map(msg => {
            const isFromUser = msg.is_from_user;
            const messageClass = isFromUser ? 'sent' : 'received';
            const time = new Date(msg.timestamp).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit'
            });

            let mediaHtml = renderMedia(msg);
            
            // 🔥 CRÍTICO: Se não renderizou mídia mas tem mediaUrl, tentar novamente
            if (!mediaHtml && (msg.media_url || msg.mediaUrl) && msg.message_type && msg.message_type !== 'text') {
                console.log(`⚠️ [RENDER] Mídia não renderizada mas tem URL! msg.id: ${msg.id}, url: ${msg.media_url || msg.mediaUrl}, type: ${msg.message_type}`);
                // Tentar renderizar novamente forçando
                mediaHtml = renderMedia(msg);
            }
            
            if (!mediaHtml) {
                // Fallback: oferecer carregamento sob demanda quando for mídia sem URL resolvida
                const type = getMessageType(msg);
                if (['image','video','audio','document'].includes(type)) {
                    console.log(`⚠️ [RENDER] Mídia sem HTML gerado - msg.id: ${msg.id}, type: ${type}, url: ${msg.media_url || msg.mediaUrl || 'NÃO TEM'}`);
                    mediaHtml = `
                        <div class="media-wrapper">
                            <button class="btn btn-sm btn-outline-primary" onclick="window.conversasModule && conversasModule.loadMediaForMessage(${msg.id})">
                                <i class="fas fa-cloud-download-alt me-1"></i>Carregar ${type}
                            </button>
                        </div>
                    `;
                }
            }
            // 🔥 CRÍTICO: Se tem mídia renderizada OU se content é apenas placeholder, NÃO mostrar texto
            const isPlaceholder = ['[Imagem]', '[Vídeo]', '[Áudio]', '[Audio]', '[Documento]'].includes((msg.content || '').trim());
            const shouldShowText = msg.content && !mediaHtml && !isPlaceholder;
            const textHtml = shouldShowText ? `<div class="message-text">${msg.content}</div>` : '';
            
            // 🔥 DEBUG: Log se tem mídia mas não renderizou
            if ((msg.media_url || msg.mediaUrl) && !mediaHtml) {
                console.log(`⚠️ [RENDER] PROBLEMA: msg.id=${msg.id} tem URL mas não renderizou!`);
                console.log(`   - media_url: ${msg.media_url || 'NÃO TEM'}`);
                console.log(`   - mediaUrl: ${msg.mediaUrl || 'NÃO TEM'}`);
                console.log(`   - message_type: ${msg.message_type || msg.messageType || 'NÃO TEM'}`);
                console.log(`   - getMessageType retornou: ${getMessageType(msg)}`);
            }

            return `
                <div class="message ${messageClass}">
                    <div class="message-content" id="message-content-${msg.id}">
                        ${mediaHtml || textHtml || ''}
                        <div class="message-time">${time}</div>
                    </div>
                </div>
            `;
        }).join('');

        // Scroll para o final
        container.scrollTop = container.scrollHeight;

        // Tentativa automática de resolver URL de mídia ausente
        this.messages.forEach((m) => {
            const type = getMessageType(m);
            const url = m.media_url || m.mediaUrl || '';
            // Só tentar resolver se não houver URL ou se for uma chave S3 (sem barra ou http)
            const needsResolve = ['image','video','audio','document'].includes(type) && 
                                url && 
                                !url.startsWith('http') && 
                                !url.startsWith('/') &&
                                !url.includes('://');
            if (needsResolve) {
                console.log(`🔄 Tentando resolver URL de mídia para mensagem ${m.id}: ${url}`);
                this.autoResolveMediaUrl(m);
            }
        });
    }

    async sendMessage() {
        if (!this.currentConversation) return;

        const messageText = document.getElementById('messageText');
        const message = messageText.value.trim();

        if (!message) return;

        try {
            const response = await fetch('/api/messages/send', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.app.getToken()}`
                },
                body: JSON.stringify({
                    conversationId: this.currentConversation.id,
                    message: message
                })
            });

            const data = await response.json();

            if (data.success) {
                messageText.value = '';
                console.log('✅ Mensagem enviada');
                // A mensagem será adicionada via socket
            } else {
                alert('Erro ao enviar mensagem: ' + data.message);
            }
        } catch (error) {
            console.error('❌ Erro ao enviar mensagem:', error);
            alert('Erro ao enviar mensagem');
        }
    }

    // ===== FUNÇÕES DOS 3 PONTINHOS =====

    async loadMediaForMessage(messageId) {
        try {
            const msg = this.messages.find(m => m.id === messageId);
            if (!msg) return;
            const type = (msg.message_type || msg.messageType || '').toLowerCase();

            // Se já existe URL http, apenas re-renderiza
            const currentUrl = msg.media_url || msg.mediaUrl || '';
            if (currentUrl && currentUrl.startsWith('http')) {
                this.renderMessages();
                return;
            }

            // Verificar se é URL local - se for, usar direto sem chamar backend
            const directUrl = this.resolveLocalOrS3(currentUrl);
            if (directUrl) {
                // URL local encontrada - usar direto
                msg.media_url = directUrl;
                this.renderMessages();
                return;
            }
            
            // Só tenta resolver via backend se não for URL local (trata como S3)
            const s3Key = currentUrl;
            if (s3Key) {
                const resp = await fetch(`/api/media/url/${encodeURIComponent(s3Key)}`, {
                    headers: { 'Authorization': `Bearer ${this.app.getToken()}` }
                });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data.success && data.data && data.data.url) {
                        msg.media_url = data.data.url;
                        this.renderMessages();
                        return;
                    }
                }
            }

            // Fallback: disparar sincronização de mídias faltantes e recarregar conversa
            await fetch('/api/messages/sync-missing-media', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.app.getToken()}`
                },
                body: JSON.stringify({ limit: 200, maxDays: 120 })
            });
            // Aguardar um pouco e recarregar mensagens
            setTimeout(() => {
                if (this.currentConversation) {
                    this.loadMessages(this.currentConversation.id);
                }
            }, 1200);
        } catch (error) {
            console.error('Erro ao carregar mídia:', error);
        }
    }

    // Resolver URL local ou S3 - evitar chamada desnecessária ao backend
    resolveLocalOrS3(url) {
        if (!url) return null;
        // Se já é URL local (/media/) ou absoluta (http/https), usar direto
        if (url.startsWith('/media/') || url.startsWith('/uploads/') || 
            url.startsWith('http://') || url.startsWith('https://')) {
            return url; // URL local ou absoluta -> usar direto
        }
        return null; // Retorna null para tratar como chave S3 e chamar backend
    }

    async autoResolveMediaUrl(msg) {
        try {
            const el = document.getElementById(`message-content-${msg.id}`);
            if (!el) return;
            const rawUrl = msg.media_url || msg.mediaUrl || '';
            if (!rawUrl) return;
            
            // Verificar se é URL local - se for, usar direto sem chamar backend
            const directUrl = this.resolveLocalOrS3(rawUrl);
            if (directUrl) {
                // URL local encontrada - atualizar e renderizar
                msg.media_url = directUrl;
                const type = (msg.message_type || msg.messageType || '').toLowerCase();
                const caption = msg.content || '';
                let html = '';
                if (type === 'image') {
                    html = `<div class="media-wrapper"><img src="${directUrl}" class="img-fluid rounded" style="max-width:320px;cursor:zoom-in" onclick="window.open('${directUrl}','_blank')"/>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                } else if (type === 'video') {
                    html = `<div class="media-wrapper"><video src="${directUrl}" class="rounded" style="max-width:360px;max-height:240px" controls></video>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                } else if (type === 'audio' || type === 'ptt') {
                    html = `<div class="media-wrapper"><audio src="${directUrl}" controls></audio>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                } else if (type === 'document') {
                    const name = msg.media_filename || msg.mediaFilename || 'arquivo';
                    html = `<div class="media-wrapper"><a href="${directUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-secondary"><i class="fas fa-file-download me-1"></i>${name}</a>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                }
                if (html) {
                    const timeEl = el.querySelector('.message-time');
                    el.innerHTML = html + (timeEl ? timeEl.outerHTML : '');
                }
                return; // Sair aqui se for URL local
            }
            
            // Só tenta resolver via backend se não for URL local (trata como S3)
            const s3Key = rawUrl;
            const resp = await fetch(`/api/media/url/${encodeURIComponent(s3Key)}`, {
                headers: { 'Authorization': `Bearer ${this.app.getToken()}` }
            });
            if (resp.ok) {
                const data = await resp.json();
                if (data.success && data.data && data.data.url) {
                    const resolvedUrl = data.data.url;
                    const type = (msg.message_type || msg.messageType || '').toLowerCase();
                    const caption = msg.content || '';
                    let html = '';
                    if (type === 'image') {
                        html = `<div class="media-wrapper"><img src="${resolvedUrl}" class="img-fluid rounded" style="max-width:320px;cursor:zoom-in" onclick="window.open('${resolvedUrl}','_blank')"/>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                    } else if (type === 'video') {
                        html = `<div class="media-wrapper"><video src="${resolvedUrl}" class="rounded" style="max-width:360px;max-height:240px" controls></video>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                    } else if (type === 'audio') {
                        html = `<div class="media-wrapper"><audio src="${resolvedUrl}" controls></audio>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                    } else if (type === 'document') {
                        const name = msg.media_filename || msg.mediaFilename || 'arquivo';
                        html = `<div class="media-wrapper"><a href="${resolvedUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-secondary"><i class="fas fa-file-download me-1"></i>${name}</a>${caption?`<div class=\"mt-2\">${caption}</div>`:''}</div>`;
                    }
                    if (html) {
                        const timeEl = el.querySelector('.message-time');
                        el.innerHTML = html + (timeEl ? timeEl.outerHTML : '');
                    }
                    return;
                }
            }
            // Se não conseguiu, chamar sync e recarregar
            await fetch('/api/messages/sync-missing-media', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.app.getToken()}`
                },
                body: JSON.stringify({ limit: 200, maxDays: 120 })
            });
            setTimeout(() => {
                if (this.currentConversation) this.loadMessages(this.currentConversation.id);
            }, 1500);
        } catch (e) {
            console.error('autoResolveMediaUrl error', e);
        }
    }
    
    async setEtiqueta(conversationId, etiqueta) {
        try {
            console.log('🏷️ Definindo etiqueta:', conversationId, etiqueta);
            
            const response = await fetch(`/api/conversations/${conversationId}/etiqueta`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.app.getToken()}`
                },
                body: JSON.stringify({ etiqueta })
            });
            
            const data = await response.json();
            
            if (data.success) {
                // Atualizar conversa local
                const conversation = this.conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.etiqueta = etiqueta;
                }
                
                // Re-renderizar conversas
                this.renderConversations();
                
                console.log('✅ Etiqueta definida:', etiqueta);
            } else {
                alert('Erro ao definir etiqueta: ' + data.message);
            }
        } catch (error) {
            console.error('❌ Erro ao definir etiqueta:', error);
            alert('Erro ao definir etiqueta');
        }
    }
    
    async markAsRead(conversationId) {
        try {
            const response = await fetch(`/api/conversations/${conversationId}/mark-read`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                const conversation = this.conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.unread_count = 0;
                }
                this.renderConversations();
                console.log('✅ Marcada como lida');
            }
        } catch (error) {
            console.error('❌ Erro ao marcar como lida:', error);
        }
    }
    
    async markAsUnread(conversationId) {
        try {
            const response = await fetch(`/api/conversations/${conversationId}/mark-unread`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                const conversation = this.conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.unread_count = 1;
                }
                this.renderConversations();
                console.log('✅ Marcada como não lida');
            }
        } catch (error) {
            console.error('❌ Erro ao marcar como não lida:', error);
        }
    }
    
    async pinConversation(conversationId) {
        try {
            const response = await fetch(`/api/conversations/${conversationId}/pin`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                const conversation = this.conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.is_pinned = true;
                }
                this.renderConversations();
                console.log('✅ Conversa fixada no topo');
            }
        } catch (error) {
            console.error('❌ Erro ao fixar conversa:', error);
        }
    }
    
    async unpinConversation(conversationId) {
        try {
            const response = await fetch(`/api/conversations/${conversationId}/unpin`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            const data = await response.json();
            
            if (data.success) {
                const conversation = this.conversations.find(c => c.id == conversationId);
                if (conversation) {
                    conversation.is_pinned = false;
                }
                this.renderConversations();
                console.log('✅ Conversa desfixada');
            }
        } catch (error) {
            console.error('❌ Erro ao desfixar conversa:', error);
        }
    }

    // ===== UTILITÁRIOS =====

    async refreshConversations() {
        console.log('🔄 Atualizando conversas...');
        await this.loadConversations();
    }

    async syncMessages() {
        console.log('🔄 Sincronizando mensagens...');
        
        try {
            const response = await fetch('/api/sync/messages', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    alert('Sincronização de mensagens iniciada com sucesso!');
                    // Recarregar conversas após sincronização
                    setTimeout(() => {
                        this.refreshConversations();
                    }, 2000);
                } else {
                    alert('Erro na sincronização: ' + data.message);
                }
            } else {
                alert('Endpoint de sincronização não encontrado');
            }
        } catch (error) {
            console.error('Erro na sincronização:', error);
            alert('Erro na sincronização de mensagens');
        }
    }

    async syncConversations() {
        console.log('🔄 Sincronizando conversas do WhatsApp...');
        
        // Mostrar loading
        const container = document.getElementById('conversationsList');
        if (container) {
            container.innerHTML = `
                <div class="text-center p-4 text-muted">
                    <i class="fas fa-spinner fa-spin fa-2x mb-3"></i>
                    <p>Sincronizando conversas do WhatsApp...</p>
                    <small>Isso pode levar alguns minutos</small>
                </div>
            `;
        }
        
        try {
            const response = await fetch('/api/sync/conversations', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.app.getToken()}`
                }
            });
            
            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    console.log('✅ Sincronização concluída:', data.data);
                    alert(`Sincronização concluída! ${data.data.synced} novas conversas, ${data.data.updated} atualizadas`);
                    
                    // Recarregar conversas
                    await this.loadConversations();
                } else {
                    alert('Erro na sincronização: ' + data.message);
                    this.showNoConversationsMessage();
                }
            } else {
                alert('Erro ao conectar com o servidor');
                this.showNoConversationsMessage();
            }
        } catch (error) {
            console.error('Erro na sincronização:', error);
            alert('Erro na sincronização de conversas');
            this.showNoConversationsMessage();
        }
    }

    async markCurrentAsRead() {
        if (this.currentConversation) {
            await this.markAsRead(this.currentConversation.id);
        }
    }

    async loadMoreMessages() {
        if (this.currentConversation) {
            console.log('📜 Carregando mais mensagens...');
            // TODO: Implementar carregamento de histórico
            alert('Carregar histórico em desenvolvimento');
        }
    }

    filterConversations(searchTerm) {
        if (!searchTerm) {
            this.renderConversations();
            return;
        }

        const filtered = this.conversations.filter(conv => 
            (conv.contact_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            (conv.contact_number || '').includes(searchTerm) ||
            (conv.last_message || '').toLowerCase().includes(searchTerm.toLowerCase())
        );

        // Renderizar resultados filtrados
        const container = document.getElementById('conversationsList');
        container.innerHTML = '';

        filtered.forEach(conversation => {
            // Usar a mesma lógica de renderização
            // TODO: Refatorar para evitar duplicação
        });
    }

    handleNewMessage(data) {
        console.log('📨 Nova mensagem recebida:', data);
        
        // Atualizar lista de conversas
        this.refreshConversations();
        
        // Se é da conversa atual, adicionar à lista de mensagens
        if (this.currentConversation && data.conversation_id === this.currentConversation.id) {
            console.log('✅ Adicionando mensagem à conversa atual:', data.message.content);
            this.messages.push(data.message);
            this.renderMessages();
        } else {
            console.log('⚠️ Mensagem não é da conversa atual:', {
                currentConversationId: this.currentConversation?.id,
                messageConversationId: data.conversation_id
            });
        }
    }

    handleConversationUpdate(data) {
        console.log('🔄 Conversa atualizada:', data);
        this.refreshConversations();
    }

    cleanup() {
        this.conversations = [];
        this.currentConversation = null;
        this.messages = [];
        console.log('🧹 Conversas Module limpo');
    }
}

// Instância global
window.ConversasModule = ConversasModule;
window.conversasModule = null; // Será criada pelo main app

console.log('💬 Conversas Module carregado');
