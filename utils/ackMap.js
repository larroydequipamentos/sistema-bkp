/**
 * Mapeamento de ACKs do WhatsApp para status de mensagem
 * Baseado na documentação oficial do whatsapp-web.js
 */

/**
 * Converte ACK numérico para status textual
 * @param {number} ack - ACK do WhatsApp (-1 a 4)
 * @returns {string} Status da mensagem
 */
function ackToStatus(ack) {
  switch(ack) {
    case -1: return 'error';      // ACK_ERROR
    case  0: return 'pending';   // ACK_PENDING
    case  1: return 'sent';       // ACK_SERVER (✔)
    case  2: return 'delivered';  // ACK_DEVICE (✔✔)
    case  3: return 'read';       // ACK_READ (✔✔ azul)
    case  4: return 'played';     // ACK_PLAYED (▶)
    default: return 'pending';
  }
}

/**
 * Converte status textual para ACK numérico
 * @param {string} status - Status da mensagem
 * @returns {number} ACK do WhatsApp
 */
function statusToAck(status) {
  switch(status) {
    case 'error':     return -1;
    case 'pending':   return 0;
    case 'sent':      return 1;
    case 'delivered': return 2;
    case 'read':      return 3;
    case 'played':    return 4;
    default:          return 0;
  }
}

/**
 * Mapeia status para ícone e título
 * @param {string} status - Status da mensagem
 * @returns {object} { icon, title, color }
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
  return status === 'error';
}

/**
 * Verifica se o status indica que está pendente
 * @param {string} status - Status da mensagem
 * @returns {boolean}
 */
function isPending(status) {
  return status === 'pending';
}

module.exports = {
  ackToStatus,
  statusToAck,
  statusToIcon,
  isDelivered,
  isError,
  isPending
};






