const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const dbUtils = require('../utils/database');
const { SendQueue } = require('./send-queue');
const { ensureReady } = require('./whatsapp');
const { isSessionClosedError, isTransient, backoffMs, sleep } = require('./retry');

class WaBrokerEnqueue {
    constructor() {
        this.client = null;
        this.isReady = false;
        this.instanceId = 'main';
        this.sendQueue = new SendQueue({ label: 'wa-broker-enqueue' });
        this.isProcessing = false;
    }
    
    async initialize() {
        console.log('🚀 Inicializando WA Broker Enqueue...');
        
        // Configurar client
        this.client = new Client({
            authStrategy: new LocalAuth({ 
                dataPath: '.wwebjs_auth', 
                clientId: 'main' 
            }),
            puppeteer: {
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            }
        });
        
        // Event listeners
        this.client.on('ready', () => {
            console.log('✅ WA Broker pronto!');
            this.isReady = true;
            this.startProcessing();
        });
        
        this.client.on('message', (message) => {
            this.handleIncomingMessage(message);
        });
        
        this.client.on('message_ack', (message, ack) => {
            this.handleMessageAck(message, ack);
        });
        
        // Inicializar client
        await this.client.initialize();
    }
    
    async startProcessing() {
        if (this.isProcessing) return;
        this.isProcessing = true;
        
        console.log('🔄 Iniciando processamento da fila...');
        
        // Processar jobs a cada 2 segundos
        setInterval(async () => {
            await this.processSendJobs();
        }, 2000);
    }
    
    async processSendJobs() {
        try {
            // Buscar jobs pendentes
            const jobs = await dbUtils.all(`
                SELECT * FROM send_jobs 
                WHERE status = 'queued' 
                AND instance_id = ?
                ORDER BY created_at ASC
                LIMIT 5
            `, [this.instanceId]);
            
            if (jobs.length === 0) return;
            
            console.log(`📋 Processando ${jobs.length} jobs...`);
            
            for (const job of jobs) {
                await this.sendQueue.enqueue(() => this.processJob(job));
            }
            
        } catch (error) {
            console.error('❌ Erro ao processar jobs:', error);
        }
    }
    
    async processJob(job) {
        try {
            console.log(`🔄 Processando job ${job.client_msg_id}...`);
            
            // Marcar como processando
            await dbUtils.run(
                'UPDATE send_jobs SET status = ?, attempts = attempts + 1 WHERE id = ?',
                ['processing', job.id]
            );
            
            // Aguardar WhatsApp estar pronto
            const ready = await ensureReady({ timeoutMs: 30000 });
            if (!ready) {
                throw new Error('WhatsApp não está pronto');
            }
            
            // Parse payload
            const payload = JSON.parse(job.payload);
            
            // Enviar mensagem
            let sentMessage;
            if (payload.filePath) {
                // Enviar mídia
                const media = MessageMedia.fromFilePath(payload.filePath);
                const options = {
                    caption: payload.caption || null
                };
                sentMessage = await this.client.sendMessage(job.jid, media, options);
            } else {
                // Enviar texto
                sentMessage = await this.client.sendMessage(job.jid, payload.content);
            }
            
            // Atualizar mensagem no BD
            await dbUtils.run(`
                UPDATE messages 
                SET status = ?, wa_message_id = ?, updated_at = ?
                WHERE client_msg_id = ?
            `, [
                'sent',
                sentMessage.id._serialized,
                new Date(),
                job.client_msg_id
            ]);
            
            // Marcar job como concluído
            await dbUtils.run(
                'UPDATE send_jobs SET status = ? WHERE id = ?',
                ['done', job.id]
            );
            
            console.log(`✅ Job ${job.client_msg_id} concluído!`);
            
            // Emitir status via WebSocket
            if (global.io) {
                global.io.emit('message-status-update', {
                    messageId: payload.messageId,
                    client_msg_id: job.client_msg_id,
                    status: 'sent',
                    ack: 1,
                    timestamp: new Date().toISOString()
                });
            }
            
        } catch (error) {
            console.error(`❌ Erro no job ${job.client_msg_id}:`, error);
            
            // Classificar erro
            const isTransientError = isTransient(error);
            const maxAttempts = isTransientError ? 3 : 1;
            
            if (job.attempts >= maxAttempts) {
                // Marcar como falhado
                await dbUtils.run(`
                    UPDATE send_jobs 
                    SET status = ?, error = ?
                    WHERE id = ?
                `, ['failed', error.message, job.id]);
                
                await dbUtils.run(`
                    UPDATE messages 
                    SET status = ?, error_message = ?
                    WHERE client_msg_id = ?
                `, ['failed', error.message, job.client_msg_id]);
                
                console.log(`❌ Job ${job.client_msg_id} falhado definitivamente`);
            } else {
                // Re-enfileirar com backoff
                const backoff = backoffMs(job.attempts);
                console.log(`⏳ Re-enfileirando job ${job.client_msg_id} em ${backoff}ms`);
                
                await dbUtils.run(`
                    UPDATE send_jobs 
                    SET status = ?, error = ?
                    WHERE id = ?
                `, ['queued', error.message, job.id]);
                
                // Aguardar backoff
                await sleep(backoff);
            }
        }
    }
    
    async handleIncomingMessage(message) {
        try {
            console.log('📨 Mensagem recebida via Broker:', message.body);
            
            // Determinar se é grupo ou individual
            const isGroup = message.from.includes('@g.us');
            let conversationId;
            
            if (isGroup) {
                const groupId = message.from;
                let conversation = await dbUtils.get(
                    'SELECT * FROM conversations WHERE group_id = ?',
                    [groupId]
                );
                
                if (!conversation) {
                    const result = await dbUtils.run(
                        'INSERT INTO conversations (group_id, contact_name, conversation_type) VALUES (?, ?, ?)',
                        [groupId, groupId, 'group']
                    );
                    conversation = { id: result.lastID };
                }
                conversationId = conversation.id;
            } else {
                const contactNumber = message.from.replace('@c.us', '');
                let conversation = await dbUtils.get(
                    'SELECT * FROM conversations WHERE contact_number = ?',
                    [contactNumber]
                );
                
                if (!conversation) {
                    const result = await dbUtils.run(
                        'INSERT INTO conversations (contact_number, contact_name, conversation_type) VALUES (?, ?, ?)',
                        [contactNumber, contactNumber, 'individual']
                    );
                    conversation = { id: result.lastID };
                }
                conversationId = conversation.id;
            }
            
            // Salvar mensagem
            await dbUtils.run(`
                INSERT INTO messages (
                    conversation_id, user_id, content, message_type,
                    wa_message_id, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [
                conversationId,
                1, // Usuário padrão
                message.body || '',
                'text',
                message.id._serialized,
                'received',
                new Date()
            ]);
            
            // Emitir via WebSocket
            if (global.io) {
                global.io.emit('new-message', {
                    conversation: { id: conversationId },
                    message: {
                        content: message.body,
                        is_from_user: false,
                        status: 'received'
                    }
                });
            }
            
        } catch (error) {
            console.error('❌ Erro ao processar mensagem recebida:', error);
        }
    }
    
    async handleMessageAck(message, ack) {
        try {
            console.log(`📊 ACK recebido: ${ack} para ${message.id._serialized}`);
            
            // Mapear ACK para status
            const statusMap = {
                1: 'sent',
                2: 'delivered', 
                3: 'read',
                4: 'played'
            };
            
            const status = statusMap[ack] || 'sent';
            
            // Atualizar no BD
            await dbUtils.run(`
                UPDATE messages 
                SET status = ?, ack = ?, updated_at = ?
                WHERE wa_message_id = ?
            `, [status, ack, new Date(), message.id._serialized]);
            
            // Emitir via WebSocket
            if (global.io) {
                global.io.emit('message-status-update', {
                    wa_message_id: message.id._serialized,
                    status: status,
                    ack: ack,
                    timestamp: new Date().toISOString()
                });
            }
            
        } catch (error) {
            console.error('❌ Erro ao processar ACK:', error);
        }
    }
}

module.exports = WaBrokerEnqueue;

