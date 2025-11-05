const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const dbUtils = require('../utils/database');
const { v4: uuidv4 } = require('uuid');

// POST /api/messages/send - Enqueue-first (202 Accepted)
router.post('/send', authenticateToken, async (req, res) => {
    try {
        const { targetId, isGroup, content, messageType, caption, replyToMessageId, filePath } = req.body;
        
        // Gerar client_msg_id único
        const clientMsgId = uuidv4();
        
        // Normalizar JID
        const jid = isGroup 
            ? (/@g\.us$/.test(targetId) ? targetId : `${targetId}@g.us`)
            : (/@c\.us$/.test(targetId) ? targetId : `${String(targetId).replace(/\D/g,'')}@c.us`);
        
        // Buscar ou criar conversa
        let conversation;
        if (isGroup) {
            conversation = await dbUtils.get(
                'SELECT * FROM conversations WHERE group_id = ? AND user_id = ?',
                [targetId, req.user.id]
            );
            if (!conversation) {
                const result = await dbUtils.run(
                    'INSERT INTO conversations (user_id, group_id, contact_name, conversation_type) VALUES (?, ?, ?, ?)',
                    [req.user.id, targetId, targetId, 'group']
                );
                conversation = { id: result.lastID, group_id: targetId, contact_name: targetId };
            }
        } else {
            const cleanNumber = String(targetId).replace(/\D/g, '');
            conversation = await dbUtils.get(
                'SELECT * FROM conversations WHERE contact_number = ? AND user_id = ?',
                [cleanNumber, req.user.id]
            );
            if (!conversation) {
                const result = await dbUtils.run(
                    'INSERT INTO conversations (user_id, contact_number, contact_name, conversation_type) VALUES (?, ?, ?, ?)',
                    [req.user.id, cleanNumber, cleanNumber, 'individual']
                );
                conversation = { id: result.lastID, contact_number: cleanNumber, contact_name: cleanNumber };
            }
        }
        
        // Salvar mensagem no BD com status 'queued'
        const messageResult = await dbUtils.run(`
            INSERT INTO messages (
                conversation_id, user_id, content, message_type, 
                media_url, client_msg_id, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            conversation.id,
            req.user.id,
            content || '',
            messageType || 'text',
            filePath || null,
            clientMsgId,
            'queued',
            new Date()
        ]);
        
        // Criar job na fila
        await dbUtils.run(`
            INSERT INTO send_jobs (
                instance_id, jid, payload, client_msg_id, 
                status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)
        `, [
            'main',
            jid,
            JSON.stringify({
                messageId: messageResult.lastID,
                conversationId: conversation.id,
                content,
                messageType,
                caption,
                replyToMessageId,
                filePath
            }),
            clientMsgId,
            'queued',
            new Date()
        ]);
        
        // Retornar 202 Accepted imediatamente
        res.status(202).json({
            success: true,
            client_msg_id: clientMsgId,
            message: 'Mensagem enfileirada com sucesso'
        });
        
    } catch (error) {
        console.error('❌ Erro ao enfileirar mensagem:', error);
        res.status(500).json({
            success: false,
            message: 'Erro interno do servidor'
        });
    }
});

module.exports = router;

