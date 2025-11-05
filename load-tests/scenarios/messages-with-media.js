/**
 * Teste de Carga com Mídia - Mensagens WhatsApp
 * @fileoverview Simula 50-100 mensagens por minuto incluindo mídia ocasional
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// Métricas customizadas
export const errorRate = new Rate('errors');
export const messageResponseTime = new Trend('message_response_time');
export const mediaResponseTime = new Trend('media_response_time');

// Configuração do teste
export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '3m', target: 10 }, // 3 minutos para capturar mais mídia
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<3000'], // Mídia pode ser mais lenta
    http_req_failed: ['rate<0.02'], // 2% de tolerância para mídia
    message_response_time: ['p(95)<5000'],
    media_response_time: ['p(95)<10000'], // 10s para mídia
    errors: ['rate<0.02'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';

// Dados de teste
const testMessages = [
  'Mensagem com imagem anexa 📸',
  'Enviando vídeo de teste 🎥',
  'Documento em anexo 📄',
  'Áudio de teste 🎵',
  'Mensagem de texto normal',
  'Teste com mídia múltipla',
  'Verificando upload de arquivo',
  'Mensagem sem mídia',
];

const testRecipients = [
  '5511999999999',
  '5511888888888',
  '5511777777777',
  '5511666666666',
  '5511555555555',
];

// Mídias de teste (base64 encoded samples)
const testMedia = {
  image: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/8A',
  document: 'data:application/pdf;base64,JVBERi0xLjQKJcfsj6IKNSAwIG9iago8PAovVHlwZSAvUGFnZQovUGFyZW50IDMgMCBSCi9NZWRpYUJveCBbMCAwIDYxMiA3OTJdCi9SZXNvdXJjZXMgPDwKL0ZvbnQgPDwKL0YxIDQgMCBSCj4+Cj4+Ci9Db250ZW50cyA2IDAgUgo+Pgo1IDAgb2JqCjw8Ci9MZW5ndGggMjQ4Cj4+CnN0cmVhbQpCVApxCjcyIDAgMCA2MTIgNzkyIHJlClYKUQpRCkVUCmVuZHN0cmVhbQplbmRvYmoKNiAwIG9iago8PAovTGVuZ3RoIDQ0Cj4+CnN0cmVhbQovRjEgNzIgVGYKNzIgNzIwIFRkCihIZWxsbyBXb3JsZCkgVGoKRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNwowMDAwMDAwMDAwIDY1NTM1IGYKMDAwMDAwMDAwOSAwMDAwMCBuCjAwMDAwMDAwNTggMDAwMDAgbgowMDAwMDAwMTE1IDAwMDAwIG4KMDAwMDAwMDI2OSAwMDAwMCBuCjAwMDAwMDAzMjUgMDAwMDAgbgowMDAwMDAwNDA3IDAwMDAwIG4KdHJhaWxlcgo8PAovU2l6ZSA3Ci9Sb290IDEgMCBSCj4+CnN0YXJ0eHJlZgo0OTMKJSVFT0Y=',
  audio: 'data:audio/ogg;base64,T2dnUwACAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAA==',
};

const headers = {
  'Content-Type': 'application/json',
  'Authorization': AUTH_TOKEN ? `Bearer ${AUTH_TOKEN}` : '',
};

function sendTextMessage(recipient, message) {
  const payload = {
    to: recipient,
    message: message,
    type: 'text'
  };

  const response = http.post(
    `${BASE_URL}/api/messages/send`,
    JSON.stringify(payload),
    { headers }
  );

  const success = check(response, {
    'text message status is 200-201': (r) => r.status >= 200 && r.status <= 201,
    'text message response time < 5s': (r) => r.timings.duration < 5000,
  });

  errorRate.add(!success);
  messageResponseTime.add(response.timings.duration);
  return { response, success };
}

function sendMediaMessage(recipient, message, mediaType, mediaData) {
  const payload = {
    to: recipient,
    message: message,
    type: mediaType,
    media: {
      data: mediaData,
      filename: `test_${mediaType}_${Date.now()}.${mediaType === 'image' ? 'jpg' : mediaType === 'audio' ? 'ogg' : 'pdf'}`
    }
  };

  const response = http.post(
    `${BASE_URL}/api/messages/send`,
    JSON.stringify(payload),
    { headers, timeout: '30s' } // Timeout maior para mídia
  );

  const success = check(response, {
    'media message status is 200-201': (r) => r.status >= 200 && r.status <= 201,
    'media message response time < 10s': (r) => r.timings.duration < 10000,
    'media upload successful': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.success || body.id || body.messageId;
      } catch {
        return false;
      }
    },
  });

  errorRate.add(!success);
  mediaResponseTime.add(response.timings.duration);
  return { response, success };
}

function uploadMediaToMinIO(mediaType, mediaData) {
  const payload = {
    type: mediaType,
    data: mediaData,
    filename: `load_test_${mediaType}_${Date.now()}`
  };

  const response = http.post(
    `${BASE_URL}/api/media/upload`,
    JSON.stringify(payload),
    { headers, timeout: '30s' }
  );

  const success = check(response, {
    'media upload status is 200-201': (r) => r.status >= 200 && r.status <= 201,
    'media upload response time < 15s': (r) => r.timings.duration < 15000,
  });

  return { response, success };
}

export default function() {
  const recipient = testRecipients[Math.floor(Math.random() * testRecipients.length)];
  const message = testMessages[Math.floor(Math.random() * testMessages.length)];
  
  // 30% de chance de enviar mídia
  const shouldSendMedia = Math.random() < 0.3;
  
  if (shouldSendMedia) {
    const mediaTypes = Object.keys(testMedia);
    const mediaType = mediaTypes[Math.floor(Math.random() * mediaTypes.length)];
    const mediaData = testMedia[mediaType];
    
    console.log(`📸 Enviando mídia ${mediaType} para ${recipient}...`);
    
    // Primeiro fazer upload da mídia
    const uploadResult = uploadMediaToMinIO(mediaType, mediaData);
    
    if (uploadResult.success) {
      // Depois enviar mensagem com mídia
      const mediaResult = sendMediaMessage(recipient, message, mediaType, mediaData);
      
      if (mediaResult.success) {
        console.log(`✅ Mídia ${mediaType} enviada com sucesso para ${recipient}`);
      } else {
        console.log(`❌ Falha ao enviar mídia ${mediaType} para ${recipient}`);
      }
    } else {
      console.log(`❌ Falha no upload da mídia ${mediaType}`);
    }
    
    // Pausa maior para mídia
    sleep(Math.random() * 3 + 2); // 2-5 segundos
  } else {
    console.log(`💬 Enviando texto para ${recipient}...`);
    
    const textResult = sendTextMessage(recipient, message);
    
    if (textResult.success) {
      console.log(`✅ Texto enviado com sucesso para ${recipient}`);
    } else {
      console.log(`❌ Falha ao enviar texto para ${recipient}`);
    }
    
    // Pausa normal para texto
    sleep(Math.random() * 1 + 0.5); // 0.5-1.5 segundos
  }
}

export function setup() {
  console.log('🚀 Iniciando teste de carga com mídia...');
  console.log(`📍 URL base: ${BASE_URL}`);
  
  const healthResponse = http.get(`${BASE_URL}/api/health/healthz`);
  if (healthResponse.status !== 200) {
    throw new Error(`Aplicação não está acessível: ${healthResponse.status}`);
  }
  
  console.log('✅ Aplicação está acessível, iniciando teste com mídia...');
  return { startTime: Date.now() };
}

export function teardown(data) {
  const duration = Date.now() - data.startTime;
  console.log(`🏁 Teste de carga com mídia finalizado em ${duration}ms`);
}

