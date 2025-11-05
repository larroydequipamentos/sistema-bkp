const { dbUtils } = require('../database/database');
const cron = require('node-cron');

class AutomationService {
    constructor() {
        this.isRunning = false;
        this.startScheduler();
    }

    // Iniciar o scheduler que roda a cada minuto
    startScheduler() {
        console.log('🕐 Iniciando scheduler de automação...');
        
        // Executar a cada minuto
        cron.schedule('* * * * *', async () => {
            if (!this.isRunning) {
                await this.processarMensagensPendentes();
            }
        });
        
        console.log('✅ Scheduler de automação iniciado (executa a cada minuto)');
    }

    // Processar mensagens pendentes
    async processarMensagensPendentes() {
        try {
            this.isRunning = true;
            console.log('🔄 Processando mensagens pendentes...');
            
            // Buscar leads que devem receber mensagem agora
            const leads = await this.buscarLeadsPendentes();
            
            if (leads.length === 0) {
                console.log('📭 Nenhum lead pendente encontrado');
                return;
            }
            
            console.log(`📋 Encontrados ${leads.length} leads pendentes`);
            
            // Processar cada lead
            for (const lead of leads) {
                await this.processarLead(lead);
            }
            
            console.log('✅ Processamento de mensagens concluído');
            
        } catch (error) {
            console.error('❌ Erro no processamento de mensagens:', error);
        } finally {
            this.isRunning = false;
        }
    }

    // Buscar leads que devem receber mensagem (como Python: lógica de data)
    async buscarLeadsPendentes() {
        const now = new Date();
        const hoje = now.toISOString().split('T')[0]; // YYYY-MM-DD
        const hojeStr = now.toLocaleDateString('pt-BR'); // DD/MM/YYYY
        
        console.log(`🔍 Buscando leads pendentes para hoje: ${hojeStr}`);
        
        // Buscar leads seguindo lógica do Python
        const leads = await dbUtils.all(`
            SELECT l.*
            FROM leads l
            WHERE l.status = 'ativo'
            AND (
                -- Caso 1: Tem próximo contato definido e já chegou a data
                (l.proximo_contato IS NOT NULL 
                 AND DATE(l.proximo_contato) <= ? 
                 AND (l.ultimo_contato IS NULL OR DATE(l.ultimo_contato) != ?))
                OR
                -- Caso 2: Nunca foi contatado (como Python: not ultimo_contato)
                (l.ultimo_contato IS NULL AND l.proximo_contato IS NULL)
            )
            ORDER BY l.id DESC
        `, [hoje, hoje]);
        
        console.log(`📋 Encontrados ${leads.length} leads candidatos`);
        
        // Filtrar leads que têm mensagens disponíveis
        const leadsComMensagens = [];
        
        for (const lead of leads) {
            // Verificar se há mensagens para esta categoria/interesse
            const temMensagens = await this.verificarMensagensDisponiveis(lead.categoria, lead.interesse);
            
            if (temMensagens) {
                leadsComMensagens.push(lead);
                console.log(`✅ Lead válido: ${lead.nome} (${lead.categoria}/${lead.interesse})`);
            } else {
                console.log(`⚠️ Sem mensagens para: ${lead.nome} (${lead.categoria}/${lead.interesse})`);
            }
        }
        
        console.log(`📊 Total de leads prontos para envio: ${leadsComMensagens.length}`);
        return leadsComMensagens;
    }

    // Verificar se há mensagens disponíveis para categoria/interesse
    async verificarMensagensDisponiveis(categoria, interesse) {
        const sequence = await dbUtils.get(`
            SELECT mensagem1 FROM sequences 
            WHERE categoria = ? AND secao = ?
        `, [categoria, interesse]);
        
        return sequence && sequence.mensagem1 && sequence.mensagem1.trim();
    }

    // Processar um lead específico (lógica adaptada do sistema Python)
    async processarLead(lead) {
        try {
            console.log(`👤 Processando lead: ${lead.nome} (${lead.telefone}) - Categoria: ${lead.categoria}`);
            console.log(`📂 Interesse: ${lead.interesse}`);
            
            // Verificar se já enviou para esta categoria/interesse hoje (como Python)
            const jaEnviouHoje = await this.verificarEnvioHoje(lead.id, lead.categoria, lead.interesse);
            if (jaEnviouHoje) {
                console.log(`⚠️ Já enviou para ${lead.categoria}/${lead.interesse} hoje. Aguardando próximo envio.`);
                return;
            }
            
            // Buscar TODAS as mensagens da categoria/interesse (como Python: mensagens_dict)
            const mensagens = await this.buscarMensagensPorCategoriaInteresse(lead.categoria, lead.interesse);
            
            if (!mensagens || mensagens.length === 0) {
                console.log(`⚠️ Nenhuma mensagem encontrada para ${lead.categoria}/${lead.interesse}`);
                return;
            }
            
            console.log(`📝 Encontradas ${mensagens.length} mensagens para enviar`);
            mensagens.forEach((msg, index) => {
                console.log(`   ${index + 1}. ${msg.substring(0, 60)}...`);
            });
            
            // Personalizar TODAS as mensagens (como Python)
            const mensagensPersonalizadas = mensagens.map(msg => 
                this.personalizarMensagemTexto(msg, lead)
            );
            
            console.log(`✨ ${mensagensPersonalizadas.length} mensagens personalizadas`);
            
            // Enviar TODAS as mensagens para o contato (como Python: enviar_para_contato)
            console.log(`🚀 Iniciando envio de ${mensagensPersonalizadas.length} mensagens para ${lead.telefone}...`);
            const resultado = await this.enviarTodasMensagensParaContato(lead.telefone, mensagensPersonalizadas, lead);
            
            if (resultado.success) {
                // Atualizar lead após sucesso (como Python: atualiza planilha)
                await this.atualizarLeadAposSucesso(lead.id, lead.categoria, mensagensPersonalizadas.length);
                
                console.log(`✅ ${mensagensPersonalizadas.length} mensagens enviadas para ${lead.nome}`);
                console.log(`📅 Lead atualizado com sucesso`);
            } else {
                console.log(`❌ Erro ao enviar para ${lead.nome}: ${resultado.error}`);
                await this.salvarLog(lead.id, null, mensagensPersonalizadas.join(' | '), 'falha', resultado.error);
            }
            
        } catch (error) {
            console.error(`❌ Erro ao processar lead ${lead.nome}:`, error);
            await this.salvarLog(lead.id, null, null, 'falha', error.message);
        }
    }

    // Obter todas as mensagens da seção atual (como sistema Python)
    async obterMensagensDaSecao(lead) {
        console.log(`🔍 Buscando TODAS as mensagens da seção para ${lead.nome}`);
        console.log(`📂 Seção atual: ${lead.interesse}`);
        
        try {
            // Buscar por flow_id (novo sistema)
            if (lead.flow_id) {
                console.log(`🆔 Usando flow_id: ${lead.flow_id}`);
                
                const currentSequence = await dbUtils.get(`
                    SELECT * FROM sequences 
                    WHERE flow_id = ? AND secao = ?
                `, [lead.flow_id, lead.interesse]);
                
                if (currentSequence) {
                    console.log(`📋 Sequence encontrada: ${currentSequence.categoria} - ${currentSequence.secao}`);
                    
                    // Coletar TODAS as mensagens da seção
                    const mensagens = [];
                    
                    for (let i = 1; i <= 10; i++) {
                        const mensagemKey = `mensagem${i}`;
                        const mensagemContent = currentSequence[mensagemKey];
                        
                        if (mensagemContent && mensagemContent.trim()) {
                            mensagens.push({
                                numero: i,
                                conteudo: mensagemContent,
                                tipo: mensagemContent.includes('C:\\') || mensagemContent.includes('/arquivos/') ? 'media' : 'texto'
                            });
                        }
                    }
                    
                    console.log(`📝 Encontradas ${mensagens.length} mensagens na seção "${currentSequence.secao}"`);
                    return {
                        secao: currentSequence.secao,
                        mensagens: mensagens
                    };
                }
            }
            
            // Fallback: buscar pelo sistema antigo
            console.log(`🔄 Fallback: buscando por categoria/seção (${lead.categoria}/${lead.interesse})`);
            
            const sequence = await dbUtils.get(
                'SELECT * FROM sequences WHERE categoria = ? AND secao = ?',
                [lead.categoria, lead.interesse]
            );
            
            if (sequence) {
                const mensagens = [];
                
                for (let i = 1; i <= 10; i++) {
                    const mensagemKey = `mensagem${i}`;
                    const mensagemContent = sequence[mensagemKey];
                    
                    if (mensagemContent && mensagemContent.trim()) {
                        mensagens.push({
                            numero: i,
                            conteudo: mensagemContent,
                            tipo: mensagemContent.includes('C:\\') || mensagemContent.includes('/arquivos/') ? 'media' : 'texto'
                        });
                    }
                }
                
                console.log(`📝 Encontradas ${mensagens.length} mensagens na seção (fallback)`);
                return {
                    secao: sequence.secao,
                    mensagens: mensagens
                };
            }
            
            console.log(`❌ Nenhuma sequence encontrada para ${lead.categoria}/${lead.interesse}`);
            return null;
            
        } catch (error) {
            console.error('❌ Erro ao buscar mensagens da seção:', error);
            return null;
        }
    }

    // Personalizar mensagem com placeholders
    personalizarMensagem(mensagem, lead) {
        let personalizada = mensagem.conteudo;
        
        // Substituir {{nome}}
        personalizada = personalizada.replace(/\{\{nome\}\}/g, lead.nome);
        
        // Substituir {{bom-dia}}
        const saudacao = this.obterSaudacao();
        personalizada = personalizada.replace(/\{\{bom-dia\}\}/g, saudacao);
        
        return personalizada;
    }

    // Obter saudação baseada no horário
    obterSaudacao() {
        const hora = new Date().getHours();
        
        if (hora >= 5 && hora < 12) {
            return 'Bom dia';
        } else if (hora >= 12 && hora < 18) {
            return 'Boa tarde';
        } else {
            return 'Boa noite';
        }
    }

    // Enviar todas as mensagens para um contato (como Python: enviar_para_contato)
    async enviarTodasMensagensParaContato(telefone, mensagens, lead) {
        try {
            console.log(`📤 Iniciando envio de ${mensagens.length} mensagens para ${telefone}`);
            
            // Integrar com o serviço real do WhatsApp
            const whatsappService = require('./whatsapp');
            
            // Verificar se o WhatsApp está realmente pronto
            const { ensureReady } = require('./whatsapp');
            const ok = await ensureReady({ timeoutMs: 25000 });
            if (!ok) {
                console.log('❌ WhatsApp ainda iniciando (sem READY)');
                return { success: false, error: 'WhatsApp iniciando. Tente novamente em instantes.' };
            }
            
            
            console.log('✅ WhatsApp disponível e pronto para envio');
            
            // Limpar número de telefone
            const cleanPhone = telefone.replace(/\D/g, '');
            console.log(`📞 Número limpo: ${cleanPhone}`);
            
            // Enviar cada mensagem com intervalo (como Python)
            let mensagensEnviadas = 0;
            
            for (let i = 0; i < mensagens.length; i++) {
                const mensagem = mensagens[i];
                console.log(`📤 Enviando mensagem ${i + 1}/${mensagens.length}: ${mensagem.substring(0, 50)}...`);
                
                // Verificar se é arquivo ou texto
                let isFile = false;
                let caminho = '';
                let legenda = '';
                
                if (mensagem.includes('=')) {
                    const parts = mensagem.split('=', 2);
                    caminho = parts[0].trim();
                    legenda = parts[1].trim();
                    isFile = true;
                } else if (mensagem.includes('C:\\') || mensagem.includes('/arquivos/')) {
                    caminho = mensagem.trim();
                    isFile = true;
                }
                
                if (isFile) {
                    console.log(`📎 Enviando arquivo: ${caminho}`);
                    if (legenda) {
                        console.log(`📝 Com legenda: ${legenda}`);
                    }
                    
                    // Verificar se arquivo existe no sistema
                    const fs = require('fs');
                    const path = require('path');
                    
                    // Converter caminho do sistema Python para nosso sistema
                    let caminhoLocal = caminho;
                    if (caminho.startsWith('/arquivos/')) {
                        caminhoLocal = path.join(__dirname, '..', 'public', caminho);
                    } else if (caminho.startsWith('C:\\')) {
                        // Tentar mapear para nosso diretório público
                        const nomeArquivo = path.basename(caminho);
                        caminhoLocal = path.join(__dirname, '..', 'public', 'arquivos', 'videos', nomeArquivo);
                    }
                    
                    console.log(`📂 Caminho local: ${caminhoLocal}`);
                    
                    if (fs.existsSync(caminhoLocal)) {
                        console.log(`✅ Arquivo encontrado, enviando mídia`);
                        
                        // Simular digitação da legenda se houver
                        if (legenda) {
                            const typingTime = Math.min(legenda.length * 0.01 * 1000, 3000);
                            console.log(`⌨️ Simulando digitação da legenda por ${typingTime}ms...`);
                            await new Promise(resolve => setTimeout(resolve, typingTime));
                        }
                        
                        // Enviar arquivo com legenda
                        const result = await whatsappService.sendMessage(
                            1, 
                            cleanPhone, 
                            false, 
                            caminhoLocal, 
                            'media',
                            legenda // Caption/legenda
                        );
                        
                        if (result && result.message) {
                            console.log(`✅ Arquivo enviado com legenda`);
                            mensagensEnviadas++;
                        } else {
                            console.log(`❌ Falha ao enviar arquivo, tentando como texto`);
                            // Fallback: enviar legenda como texto
                            const fallbackResult = await whatsappService.sendMessage(1, cleanPhone, false, legenda || `Arquivo: ${caminho}`, 'text');
                            if (fallbackResult && fallbackResult.message) {
                                console.log(`✅ Legenda enviada como texto (fallback)`);
                                mensagensEnviadas++;
                            } else {
                                return { success: false, error: 'Falha ao enviar arquivo e legenda' };
                            }
                        }
                    } else {
                        console.log(`❌ Arquivo não encontrado: ${caminhoLocal}`);
                        console.log(`🔄 Enviando legenda como texto...`);
                        
                        // Se arquivo não existe, enviar apenas a legenda como texto
                        const textoParaEnviar = legenda || `Arquivo não encontrado: ${caminho}`;
                        const result = await whatsappService.sendMessage(1, cleanPhone, false, textoParaEnviar, 'text');
                        
                        if (result && result.message) {
                            console.log(`✅ Legenda enviada como texto`);
                            mensagensEnviadas++;
                        } else {
                            console.log(`❌ Falha ao enviar legenda`);
                            return { success: false, error: 'Falha ao enviar legenda' };
                        }
                    }
                } else {
                    // Texto simples
                    console.log(`📝 Enviando texto: ${mensagem.substring(0, 50)}...`);
                    
                    // Simular digitação (como Python: for letra in texto)
                    const typingTime = Math.min(mensagem.length * 0.01 * 1000, 5000); // DIGITACAO_DELAY
                    console.log(`⌨️ Simulando digitação por ${typingTime}ms...`);
                    await new Promise(resolve => setTimeout(resolve, typingTime));
                    
                    // Enviar mensagem
                    const result = await whatsappService.sendMessage(1, cleanPhone, false, mensagem, 'text');
                    
                    if (result && result.message) {
                        console.log(`✅ Mensagem ${i + 1} enviada com sucesso`);
                        mensagensEnviadas++;
                    } else {
                        console.log(`❌ Falha ao enviar mensagem ${i + 1}`);
                        return { success: false, error: `Falha ao enviar mensagem ${i + 1}` };
                    }
                }
                
                // Aguardar intervalo entre mensagens (como Python: INTERVALO_MSG)
                if (i < mensagens.length - 1) {
                    const intervalo = Math.floor(Math.random() * 2000) + 2000; // 2-4 segundos
                    console.log(`⏱️ Aguardando ${intervalo}ms antes da próxima mensagem...`);
                    await new Promise(resolve => setTimeout(resolve, intervalo));
                }
            }
            
            // Aguardar intervalo antes do próximo contato (como Python: INTERVALO_CONVERSA)
            console.log(`⏱️ Aguardando 3s antes do próximo contato...`);
            await new Promise(resolve => setTimeout(resolve, 3000));
            
            console.log(`✅ Todas as ${mensagensEnviadas} mensagens enviadas para ${telefone}`);
            return { success: true, mensagensEnviadas: mensagensEnviadas };
            
        } catch (error) {
            console.error(`❌ Erro ao enviar mensagens para ${telefone}:`, error);
            return { success: false, error: error.message };
        }
    }

    // Verificar se já enviou para esta categoria/interesse hoje (como Python)
    async verificarEnvioHoje(leadId, categoria, interesse) {
        const hoje = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        
        const envioHoje = await dbUtils.get(`
            SELECT COUNT(*) as count FROM automation_logs 
            WHERE lead_id = ? 
            AND mensagem LIKE ?
            AND DATE(created_at) = ?
        `, [leadId, `%${categoria}%${interesse}%`, hoje]);
        
        return envioHoje.count > 0;
    }

    // Buscar mensagens da seção atual do fluxo (adaptado para nosso sistema)
    async buscarMensagensPorCategoriaInteresse(categoria, interesse) {
        try {
            console.log(`🔍 Buscando mensagens para: ${categoria}/${interesse}`);
            
            // Extrair categoria base (remover sufixos como "- Enviado", "- Inicial")
            const categoriaBase = categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '');
            console.log(`📂 Categoria base: ${categoriaBase}`);
            
            // Buscar fluxo pela categoria base
            const flow = await dbUtils.get(`
                SELECT id FROM flows WHERE categoria = ? OR categoria LIKE ?
            `, [categoriaBase, `${categoriaBase}%`]);
            
            if (flow) {
                console.log(`🆔 Fluxo encontrado: ${flow.id}`);
                
                // Buscar sequence por flow_id e seção
                const sequence = await dbUtils.get(`
                    SELECT * FROM sequences 
                    WHERE flow_id = ? AND secao = ?
                `, [flow.id, interesse]);
                
                if (sequence) {
                    console.log(`📋 Sequence encontrada por flow_id: ${sequence.secao}`);
                    return this.extrairMensagensDaSequence(sequence);
                }
            }
            
            // Fallback: buscar por categoria base + seção
            console.log(`🔄 Fallback: buscando por categoria base/seção`);
            const sequence = await dbUtils.get(`
                SELECT * FROM sequences 
                WHERE categoria = ? AND secao = ?
            `, [categoriaBase, interesse]);
            
            if (!sequence) {
                // Último fallback: buscar por categoria original
                console.log(`🔄 Último fallback: categoria original`);
                const sequenceFinal = await dbUtils.get(`
                    SELECT * FROM sequences 
                    WHERE categoria = ? AND secao = ?
                `, [categoria, interesse]);
                
                if (!sequenceFinal) {
                    console.log(`❌ Sequence não encontrada para ${categoria}/${interesse}`);
                    return [];
                }
                
                return this.extrairMensagensDaSequence(sequenceFinal);
            }
            
            console.log(`📋 Sequence encontrada (fallback): ${sequence.secao}`);
            return this.extrairMensagensDaSequence(sequence);
            
        } catch (error) {
            console.error('❌ Erro ao buscar mensagens:', error);
            return [];
        }
    }

    // Extrair todas as mensagens de uma sequence (como Python)
    extrairMensagensDaSequence(sequence) {
        const mensagens = [];
        
        for (let i = 1; i <= 10; i++) {
            const mensagemKey = `mensagem${i}`;
            const mensagem = sequence[mensagemKey];
            
            if (mensagem && mensagem.trim()) {
                mensagens.push(mensagem.trim());
            }
        }
        
        console.log(`📝 Extraídas ${mensagens.length} mensagens da sequence "${sequence.secao}"`);
        return mensagens;
    }

    // Personalizar texto de mensagem (como Python: replace)
    personalizarMensagemTexto(mensagem, leadNome) {
        if (!mensagem) return '';
        
        let personalizada = mensagem;
        
        // Extrair primeiro nome (como Python: primeiro_nome_formatado)
        const nome = typeof leadNome === 'string' ? leadNome : (leadNome?.nome || 'Cliente');
        const primeiroNome = nome.trim().split(' ')[0];
        
        // Substituir {{nome}} pelo primeiro nome
        personalizada = personalizada.replace(/\{\{nome\}\}/g, primeiroNome);
        
        // Substituir {{bom-dia}} pela saudação atual
        const saudacao = this.obterSaudacao();
        personalizada = personalizada.replace(/\{\{bom-dia\}\}/g, saudacao);
        
        return personalizada;
    }

    // Verificar se já enviou para esta categoria/interesse hoje (como Python)
    async verificarEnvioHoje(leadId, categoria, interesse) {
        const hoje = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        
        const envioHoje = await dbUtils.get(`
            SELECT COUNT(*) as count FROM automation_logs 
            WHERE lead_id = ? 
            AND mensagem LIKE ?
            AND DATE(created_at) = ?
        `, [leadId, `%${categoria}%${interesse}%`, hoje]);
        
        return envioHoje.count > 0;
    }

    // Atualizar lead após sucesso (avançando para próxima seção)
    async atualizarLeadAposSucesso(leadId, categoria, mensagensEnviadas) {
        const now = new Date();
        const hoje = now.toISOString().split('T')[0]; // YYYY-MM-DD
        const hojeStr = now.toLocaleDateString('pt-BR'); // DD/MM/YYYY
        
        console.log(`📅 Atualizando lead após envio de ${mensagensEnviadas} mensagens`);
        
        try {
            const lead = await dbUtils.get('SELECT * FROM leads WHERE id = ?', [leadId]);
            
            // Buscar fluxo original (categoria base, sem sufixos como "- Enviado")
            const categoriaBase = categoria.replace(/ - Enviado$/, '').replace(/ - Inicial$/, '');
            console.log(`🔍 Buscando fluxo para categoria base: ${categoriaBase}`);
            
            const flow = await dbUtils.get(`
                SELECT * FROM flows WHERE categoria = ? OR categoria LIKE ?
            `, [categoriaBase, `${categoriaBase}%`]);
            
            if (!flow) {
                console.log(`❌ Fluxo não encontrado para categoria: ${categoriaBase}`);
                return;
            }
            
            const passos = JSON.parse(flow.passos);
            console.log(`📋 Fluxo encontrado: ${flow.nome} com ${passos.length} passos`);
            
            // Encontrar passo atual e próximo passo
            const currentStepIndex = passos.findIndex(p => p.secao === lead.interesse);
            const currentStep = passos[currentStepIndex];
            
            if (!currentStep) {
                console.log(`❌ Passo atual não encontrado: ${lead.interesse}`);
                return;
            }
            
            console.log(`📍 Passo atual: ${currentStep.secao} (intervalo: ${currentStep.intervalo} dia(s))`);
            
            // Calcular próximo contato baseado no intervalo do passo atual
            const intervaloDias = currentStep.intervalo || 1;
            const proximaData = new Date(Date.now() + intervaloDias * 24 * 60 * 60 * 1000);
            const proximoContato = proximaData.toISOString();
            
            // Determinar próxima seção
            let proximaSecao = lead.interesse; // Manter atual por padrão
            let novaCategoria = categoria;
            
            if (currentStepIndex + 1 < passos.length) {
                // Há próximo passo no fluxo
                const nextStep = passos[currentStepIndex + 1];
                proximaSecao = nextStep.secao;
                console.log(`🔄 Próxima seção: ${proximaSecao} (em ${intervaloDias} dia(s))`);
            } else {
                // Último passo do fluxo - buscar configuração de progressão
                console.log(`✅ Último passo do fluxo alcançado`);
                const intervalConfig = await this.buscarConfiguracaoIntervalo(categoriaBase);
                if (intervalConfig) {
                    novaCategoria = intervalConfig.nova_categoria;
                    console.log(`🔄 Avançando para nova categoria: ${novaCategoria}`);
                }
            }
            
            // Atualizar lead
            await dbUtils.run(`
                UPDATE leads 
                SET ultimo_contato = ?,
                    proximo_contato = ?,
                    categoria = ?,
                    interesse = ?,
                    notas = COALESCE(notas, '') || ' | enviado + ' || ?,
                    mensagens_enviadas = mensagens_enviadas + ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [hoje, proximoContato, novaCategoria, proximaSecao, hojeStr, mensagensEnviadas, leadId]);
            
            console.log(`✅ Lead atualizado:`);
            console.log(`   Último contato: ${hojeStr}`);
            console.log(`   Próximo contato: ${proximaData.toLocaleDateString('pt-BR')} (${intervaloDias} dia(s))`);
            console.log(`   Categoria: ${categoria} → ${novaCategoria}`);
            console.log(`   Interesse: ${lead.interesse} → ${proximaSecao}`);
            console.log(`   Mensagens enviadas: +${mensagensEnviadas}`);
            
        } catch (error) {
            console.error('❌ Erro ao atualizar lead:', error);
        }
    }

    // Buscar configuração de intervalo do banco (como Python: intervalos_dict)
    async buscarConfiguracaoIntervalo(categoria) {
        try {
            console.log(`🔍 Buscando configuração de intervalo para: ${categoria}`);
            
            const config = await dbUtils.get(`
                SELECT nova_categoria, dias FROM intervalos 
                WHERE categoria_atual = ?
            `, [categoria]);
            
            if (config) {
                console.log(`✅ Configuração encontrada: ${categoria} → ${config.nova_categoria} (${config.dias} dias)`);
                return {
                    nova_categoria: config.nova_categoria,
                    dias: config.dias
                };
            } else {
                console.log(`⚠️ Configuração não encontrada para categoria: ${categoria}`);
                return null;
            }
            
        } catch (error) {
            console.error('❌ Erro ao buscar configuração de intervalo:', error);
            return null;
        }
    }

    // Verificar e avançar para próxima seção se necessário
    async verificarProximaSecao(leadId) {
        const lead = await dbUtils.get('SELECT * FROM leads WHERE id = ?', [leadId]);
        
        if (!lead.flow_id) return;
        
        const flow = await dbUtils.get('SELECT passos FROM flows WHERE id = ?', [lead.flow_id]);
        if (!flow) return;
        
        const passos = JSON.parse(flow.passos);
        const currentStepIndex = passos.findIndex(p => p.secao === lead.interesse);
        
        if (currentStepIndex !== -1 && currentStepIndex + 1 < passos.length) {
            const nextStep = passos[currentStepIndex + 1];
            console.log(`🔄 Preparando próxima seção: ${nextStep.secao} (em ${nextStep.intervalo} dia(s))`);
            
            // NÃO atualizar interesse agora - será atualizado quando chegar a hora
            // O interesse só muda quando for realmente enviar a próxima seção
        } else {
            console.log(`✅ Todas as seções do fluxo foram completadas para ${lead.nome}`);
            await dbUtils.run(`
                UPDATE leads SET status = 'concluido' WHERE id = ?
            `, [leadId]);
        }
    }

    // Salvar log de automação
    async salvarLog(leadId, mensagem, conteudo, status, erroDetalhes = null) {
        try {
            await dbUtils.run(`
                INSERT INTO automation_logs (lead_id, sequence_message_id, mensagem, status, erro_detalhes)
                VALUES (?, ?, ?, ?, ?)
            `, [
                leadId,
                mensagem ? mensagem.numero : null,
                conteudo || '',
                status,
                erroDetalhes
            ]);
        } catch (error) {
            console.error('❌ Erro ao salvar log:', error);
        }
    }

    // Pausar automação para um lead
    async pausarAutomação(leadId) {
        await dbUtils.run(`
            UPDATE leads 
            SET status = 'pausado', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [leadId]);
        
        console.log(`⏸️ Automação pausada para lead ${leadId}`);
    }

    // Retomar automação para um lead
    async retomarAutomação(leadId) {
        const now = new Date().toISOString();
        
        await dbUtils.run(`
            UPDATE leads 
            SET status = 'ativo', 
                proximo_contato = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [now, leadId]);
        
        console.log(`▶️ Automação retomada para lead ${leadId} - próximo contato definido para agora`);
        
        // Processar imediatamente este lead
        setTimeout(() => {
            this.processarLeadImediato(leadId);
        }, 1000);
    }

    // Alterar categoria de um lead
    async alterarCategoria(leadId, novaCategoria) {
        await dbUtils.run(`
            UPDATE leads 
            SET categoria = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [novaCategoria, leadId]);
        
        console.log(`🔄 Categoria alterada para lead ${leadId}: ${novaCategoria}`);
    }

    // Processar um lead específico imediatamente
    async processarLeadImediato(leadId) {
        try {
            console.log(`🚀 Processando lead ${leadId} imediatamente...`);
            
            // Buscar o lead específico
            const lead = await dbUtils.get(`
                SELECT l.*, s.*
                FROM leads l
                LEFT JOIN sequences s ON l.categoria = s.categoria
                WHERE l.id = ? AND l.status = 'ativo'
            `, [leadId]);
            
            if (!lead) {
                console.log(`❌ Lead ${leadId} não encontrado ou não está ativo`);
                return;
            }
            
            console.log(`👤 Lead encontrado: ${lead.nome} (${lead.telefone})`);
            
            // Processar o lead
            await this.processarLead(lead);
            
        } catch (error) {
            console.error(`❌ Erro ao processar lead ${leadId} imediatamente:`, error);
        }
    }

    // Obter estatísticas de automação
    async obterEstatisticas() {
        const stats = await dbUtils.get(`
            SELECT 
                (SELECT COUNT(*) FROM leads WHERE status = 'ativo') as leads_ativos,
                (SELECT COUNT(*) FROM leads WHERE status = 'pausado') as leads_pausados,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'enviado' AND DATE(created_at) = DATE('now')) as mensagens_hoje,
                (SELECT COUNT(*) FROM automation_logs WHERE status = 'falha' AND DATE(created_at) = DATE('now')) as falhas_hoje
        `);
        
        return stats;
    }
}

module.exports = new AutomationService();
