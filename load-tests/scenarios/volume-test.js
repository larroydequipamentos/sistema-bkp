/**
 * Teste de Volume - WhatsApp Multi-User
 * @fileoverview Teste de volume para 50-100 mensagens por minuto sustentado
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

export const errorRate = new Rate('errors');
export const responseTime = new Trend('response_time');
export const messagesPerMinute = new Counter('messages_per_minute');
export const queueLength = new Trend('queue_length');

export const options = {
  stages: [
    { duration: '30s', target: 5 },   // Ramp up suave
    { duration: '10m', target: 5 },   // 50 msg/min por 10 minutos
    { duration: '30s', target: 10 },  // Ramp up para 100 msg/min
    { duration: '10m', target: 10 },  // 100 msg/min por 10 minutos
    { duration: '30s', target: 0 },   // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<3000'],
    http_req_failed: ['rate<0.01'], // 1% de tolerância
    errors: ['rate<0.01'],
    response_time: ['p(95)<3000'],
    messages_per_minute: ['count>800'], // Mínimo 800 mensagens no teste
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';

// Pool maior de mensagens para evitar repetição
const testMessages = Array.from({ length: 100 }, (_, i) => 
  `Volume test message ${i + 1} - Lorem ipsum dolor sit amet, consectetur adipiscing elit.`
);

const testRecipients = Array.from({ length: 20 }, (_, i) => 
  `5511${String(i).padStart(9, '0')}`
);

const headers = {
  'Content-Type': 'application/json',
  'Authorization': AUTH_TOKEN ? `Bearer ${AUTH_TOKEN}` : '',
};

function sendMessage(recipient, message) {
  const payload = {
    to: recipient,
    message: message,
    type: 'text'
  };

  const response = http.post(
    `${BASE_URL}/api/messages/send`,
    JSON.stringify(payload),
    { headers, timeout: '5s' }
  );

  const success = check(response, {
    'message sent successfully': (r) => r.status >= 200 && r.status <= 201,
    'response time < 3s': (r) => r.timings.duration < 3000,
    'valid response body': (r) => {
      try {
        JSON.parse(r.body);
        return true;
      } catch {
        return false;
      }
    },
  });

  if (success) {
    messagesPerMinute.add(1);
  }

  errorRate.add(!success);
  responseTime.add(response.timings.duration);

  return { response, success };
}

function checkQueueStatus() {
  const response = http.get(`${BASE_URL}/api/messages/queue/status`, { headers });
  
  if (response.status === 200) {
    try {
      const data = JSON.parse(response.body);
      if (data.queueLength !== undefined) {
        queueLength.add(data.queueLength);
      }
    } catch (e) {
      // Ignore parsing errors
    }
  }
}

function checkSystemMetrics() {
  const response = http.get(`${BASE_URL}/metrics`);
  
  if (response.status === 200) {
    // Parse Prometheus metrics to extract queue length
    const metrics = response.body;
    const queueMatch = metrics.match(/queue_length\s+(\d+)/);
    if (queueMatch) {
      queueLength.add(parseInt(queueMatch[1]));
    }
  }
}

export default function() {
  // Verificar status da fila periodicamente
  if (Math.random() < 0.2) { // 20% de chance
    checkQueueStatus();
  }
  
  if (Math.random() < 0.1) { // 10% de chance
    checkSystemMetrics();
  }

  // Enviar mensagem
  const recipient = testRecipients[Math.floor(Math.random() * testRecipients.length)];
  const message = testMessages[Math.floor(Math.random() * testMessages.length)];
  
  const result = sendMessage(recipient, message);
  
  if (result.success) {
    console.log(`📨 VU${__VU}: Mensagem enviada para ${recipient} (${messagesPerMinute.count} total)`);
  } else {
    console.log(`❌ VU${__VU}: Falha ao enviar para ${recipient} - Status: ${result.response.status}`);
  }

  // Intervalo fixo para manter taxa consistente
  // 5 usuários = ~50 msg/min, 10 usuários = ~100 msg/min
  sleep(6); // 6 segundos entre mensagens por usuário
}

export function setup() {
  console.log('📊 Iniciando teste de volume...');
  console.log(`📍 URL base: ${BASE_URL}`);
  console.log('🎯 Meta: 50-100 mensagens por minuto sustentado');
  console.log('⏱️ Duração total: ~22 minutos');
  
  const healthResponse = http.get(`${BASE_URL}/api/health/healthz`);
  if (healthResponse.status !== 200) {
    throw new Error(`Aplicação não está acessível: ${healthResponse.status}`);
  }
  
  console.log('✅ Aplicação está acessível, iniciando teste de volume...');
  return { startTime: Date.now() };
}

export function teardown(data) {
  const duration = Date.now() - data.startTime;
  const minutes = Math.round(duration / 60000);
  const messagesSent = messagesPerMinute.count;
  const avgPerMinute = Math.round(messagesSent / minutes);
  
  console.log(`🏁 Teste de volume finalizado:`);
  console.log(`⏱️ Duração: ${minutes} minutos`);
  console.log(`📨 Mensagens enviadas: ${messagesSent}`);
  console.log(`📈 Média: ${avgPerMinute} mensagens/minuto`);
  console.log(`🎯 Meta atingida: ${avgPerMinute >= 50 ? '✅' : '❌'}`);
}

