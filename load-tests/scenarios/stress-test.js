/**
 * Teste de Stress - WhatsApp Multi-User
 * @fileoverview Teste de stress para identificar limites do sistema
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

export const errorRate = new Rate('errors');
export const responseTime = new Trend('response_time');
export const messagesSent = new Counter('messages_sent');
export const messagesFailed = new Counter('messages_failed');

export const options = {
  stages: [
    { duration: '1m', target: 20 },   // Ramp up para 20 usuários
    { duration: '3m', target: 20 },   // Mantém 20 usuários
    { duration: '1m', target: 50 },   // Ramp up para 50 usuários
    { duration: '3m', target: 50 },   // Mantém 50 usuários
    { duration: '1m', target: 100 },  // Ramp up para 100 usuários
    { duration: '5m', target: 100 },  // Mantém 100 usuários (stress)
    { duration: '2m', target: 0 },    // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<5000', 'p(99)<10000'],
    http_req_failed: ['rate<0.05'], // 5% de tolerância no stress
    errors: ['rate<0.05'],
    response_time: ['p(95)<5000'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';

const testMessages = [
  'Stress test message 1',
  'Stress test message 2',
  'Stress test message 3',
  'Testing system limits',
  'High load simulation',
  'Performance validation',
  'Throughput testing',
  'System resilience test',
];

const testRecipients = [
  '5511999999999',
  '5511888888888',
  '5511777777777',
  '5511666666666',
  '5511555555555',
  '5511444444444',
  '5511333333333',
  '5511222222222',
  '5511111111111',
  '5511000000000',
];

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

  const startTime = Date.now();
  const response = http.post(
    `${BASE_URL}/api/messages/send`,
    JSON.stringify(payload),
    { headers, timeout: '10s' }
  );
  const endTime = Date.now();

  const success = check(response, {
    'message sent successfully': (r) => r.status >= 200 && r.status <= 201,
    'response time acceptable': (r) => r.timings.duration < 10000,
    'no server errors': (r) => r.status < 500,
  });

  if (success) {
    messagesSent.add(1);
  } else {
    messagesFailed.add(1);
  }

  errorRate.add(!success);
  responseTime.add(endTime - startTime);

  return { response, success };
}

function checkSystemHealth() {
  const endpoints = [
    '/api/health/healthz',
    '/api/whatsapp/status',
    '/metrics',
  ];

  endpoints.forEach(endpoint => {
    const response = http.get(`${BASE_URL}${endpoint}`, { timeout: '5s' });
    check(response, {
      [`${endpoint} is accessible`]: (r) => r.status === 200,
      [`${endpoint} response time < 2s`]: (r) => r.timings.duration < 2000,
    });
  });
}

export default function() {
  // Verificar saúde do sistema periodicamente
  if (Math.random() < 0.1) { // 10% de chance
    checkSystemHealth();
  }

  // Enviar múltiplas mensagens em sequência (simulando usuário ativo)
  const messageCount = Math.floor(Math.random() * 3) + 1; // 1-3 mensagens
  
  for (let i = 0; i < messageCount; i++) {
    const recipient = testRecipients[Math.floor(Math.random() * testRecipients.length)];
    const message = testMessages[Math.floor(Math.random() * testMessages.length)];
    
    const result = sendMessage(recipient, message);
    
    if (result.success) {
      console.log(`✅ VU${__VU}: Mensagem ${i+1} enviada para ${recipient}`);
    } else {
      console.log(`❌ VU${__VU}: Falha na mensagem ${i+1} para ${recipient} - Status: ${result.response.status}`);
    }
    
    // Pausa mínima entre mensagens
    sleep(0.1);
  }

  // Pausa entre ciclos de mensagens
  sleep(Math.random() * 0.5 + 0.1); // 0.1-0.6 segundos
}

export function setup() {
  console.log('🔥 Iniciando teste de stress...');
  console.log(`📍 URL base: ${BASE_URL}`);
  console.log('📊 Cenário: Ramp up até 100 usuários simultâneos');
  
  const healthResponse = http.get(`${BASE_URL}/api/health/healthz`);
  if (healthResponse.status !== 200) {
    throw new Error(`Aplicação não está acessível: ${healthResponse.status}`);
  }
  
  console.log('✅ Aplicação está acessível, iniciando stress test...');
  return { startTime: Date.now() };
}

export function teardown(data) {
  const duration = Date.now() - data.startTime;
  console.log(`🏁 Stress test finalizado em ${duration}ms`);
  console.log('📈 Verifique os relatórios para análise de performance e limites');
}

