/**
 * Utilitário para status de mensagens no frontend
 * Mapeia status para ícones e cores
 */

/**
 * Mapeia status para ícone e informações visuais
 * @param {string} status - Status da mensagem
 * @returns {object} { icon, title, color, html }
 */
function statusToIcon(status) {
  switch (status) {
    case 'pending':
      return { 
        icon: 'clock', 
        title: 'Aguardando envio', 
        color: 'text-gray-400',
        html: '⏳'
      };
    case 'sent':
      return { 
        icon: 'check', 
        title: 'Enviado', 
        color: 'text-gray-500',
        html: '✓'
      };
    case 'delivered':
      return { 
        icon: 'checks', 
        title: 'Entregue', 
        color: 'text-gray-600',
        html: '✓✓'
      };
    case 'read':
      return { 
        icon: 'checks-blue', 
        title: 'Lida', 
        color: 'text-blue-500',
        html: '✓✓'
      };
    case 'played':
      return { 
        icon: 'play', 
        title: 'Reproduzido', 
        color: 'text-green-500',
        html: '▶'
      };
    case 'error':
      return { 
        icon: 'x', 
        title: 'Erro', 
        color: 'text-red-500',
        html: '✖'
      };
    case 'revoked':
      return { 
        icon: 'x', 
        title: 'Revogada', 
        color: 'text-red-400',
        html: '🗑️'
      };
    default:
      return { 
        icon: 'clock', 
        title: 'Desconhecido', 
        color: 'text-gray-400',
        html: '?'
      };
  }
}

/**
 * Cria o HTML do ícone de status
 * @param {string} status - Status da mensagem
 * @returns {string} HTML do ícone
 */
function createStatusIcon(status) {
  const statusInfo = statusToIcon(status);
  
  return `
    <span class="message-status ${statusInfo.color}" title="${statusInfo.title}">
      ${statusInfo.html}
    </span>
  `;
}

/**
 * Verifica se o status indica que a mensagem foi entregue
 * @param {string} status - Status da mensagem
 * @returns {boolean}
 */
function isDelivered(status) {
  return ['delivered', 'read', 'played'].includes(status);
}

/**
 * Verifica se o status indica erro
 * @param {string} status - Status da mensagem
 * @returns {boolean}
 */
function isError(status) {
  return ['error', 'revoked'].includes(status);
}

/**
 * Verifica se o status indica que está pendente
 * @param {string} status - Status da mensagem
 * @returns {boolean}
 */
function isPending(status) {
  return status === 'pending';
}

/**
 * Atualiza o ícone de status de uma mensagem
 * @param {string} messageId - ID da mensagem
 * @param {string} status - Novo status
 */
function updateMessageStatusIcon(messageId, status) {
  const messageElement = document.querySelector(`[data-message-id="${messageId}"]`);
  if (!messageElement) {
    console.log(`⚠️ Mensagem ${messageId} não encontrada no DOM`);
    return;
  }
  
  const statusElement = messageElement.querySelector('.message-status');
  if (statusElement) {
    const statusInfo = statusToIcon(status);
    statusElement.className = `message-status ${statusInfo.color}`;
    statusElement.title = statusInfo.title;
    statusElement.innerHTML = statusInfo.html;
    
    console.log(`✅ Status da mensagem ${messageId} atualizado para: ${status}`);
  } else {
    console.log(`⚠️ Elemento de status não encontrado para mensagem ${messageId}`);
  }
}

/**
 * Adiciona ícone de status a uma mensagem se não existir
 * @param {HTMLElement} messageElement - Elemento da mensagem
 * @param {string} status - Status da mensagem
 */
function addStatusIconToMessage(messageElement, status) {
  // Verificar se já tem ícone de status
  const existingStatus = messageElement.querySelector('.message-status');
  if (existingStatus) {
    return; // Já tem ícone
  }
  
  // Adicionar ícone de status
  const statusIcon = createStatusIcon(status);
  
  // Encontrar o container de timestamp/status
  const timestampContainer = messageElement.querySelector('.message-timestamp');
  if (timestampContainer) {
    timestampContainer.insertAdjacentHTML('beforeend', statusIcon);
  } else {
    // Se não encontrar container de timestamp, adicionar no final da mensagem
    messageElement.insertAdjacentHTML('beforeend', statusIcon);
  }
}

// Exportar funções para uso global
window.messageStatusUtils = {
  statusToIcon,
  createStatusIcon,
  isDelivered,
  isError,
  isPending,
  updateMessageStatusIcon,
  addStatusIconToMessage
};


