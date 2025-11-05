/**
 * Teste de Carga Básico - Mensagens WhatsApp
 * @fileoverview Simula 50-100 mensagens por minuto com cenários variados
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// Métricas customizadas
export const errorRate = new Rate('errors');
export const messageResponseTime = new Trend('message_response_time');

// Configuração do teste
export const options = {
  stages: [
    // Ramp-up: 0 a 10 usuários em 30 segundos
    { duration: '30s', target: 10 },
    // Mantém 10 usuários por 2 minutos (100 msg/min)
    { duration: '2m', target: 10 },
    // Ramp-down: 10 a 0 usuários em 30 segundos
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    // 95% das requisições devem ser mais rápidas que 2 segundos
    http_req_duration: ['p(95)<2000'],
    // Taxa de erro deve ser menor que 1%
    http_req_failed: ['rate<0.01'],
    // Tempo de resposta das mensagens deve ser menor que 5 segundos
    message_response_time: ['p(95)<5000'],
    // Taxa de erro geral deve ser menor que 1%
    errors: ['rate<0.01'],
  },
};

// Configuração base
const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';

// Dados de teste
const testMessages = [
  'Olá! Esta é uma mensagem de teste.',
  'Teste de carga em andamento...',
  'Sistema funcionando normalmente.',
  'Mensagem enviada via k6 load test.',
  'Verificando performance do sistema.',
  'Teste de throughput de mensagens.',
  'Validando latência da API.',
  'Simulando carga real de usuários.',
];

const testRecipients = [
  '5511999999999', // Número de teste
  '5511888888888', // Número de teste
  '5511777777777', // Número de teste
  '5511666666666', // Número de teste
  '5511555555555', // Número de teste
];

// Headers padrão
const headers = {
  'Content-Type': 'application/json',
  'Authorization': AUTH_TOKEN ? `Bearer ${AUTH_TOKEN}` : '',
};

/**
 * Função para enviar mensagem de texto
 */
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
    'status is 200 or 201': (r) => r.status === 200 || r.status === 201,
    'response time < 5s': (r) => r.timings.duration < 5000,
    'has message id': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.id || body.messageId || body.message_id;
      } catch {
        return false;
      }
    },
  });

  errorRate.add(!success);
  messageResponseTime.add(response.timings.duration);

  return { response, success };
}

/**
 * Função para verificar status da aplicação
 */
function checkHealth() {
  const response = http.get(`${BASE_URL}/api/health/healthz`);
  
  const success = check(response, {
    'health check status is 200': (r) => r.status === 200,
    'health check response time < 1s': (r) => r.timings.duration < 1000,
  });

  errorRate.add(!success);
  return success;
}

/**
 * Função para verificar métricas
 */
function checkMetrics() {
  const response = http.get(`${BASE_URL}/metrics`);
  
  const success = check(response, {
    'metrics endpoint status is 200': (r) => r.status === 200,
    'metrics response time < 2s': (r) => r.timings.duration < 2000,
  });

  errorRate.add(!success);
  return success;
}

/**
 * Função para obter status do WhatsApp
 */
function checkWhatsAppStatus() {
  const response = http.get(`${BASE_URL}/api/whatsapp/status`, { headers });
  
  const success = check(response, {
    'whatsapp status endpoint accessible': (r) => r.status === 200,
    'whatsapp status response time < 3s': (r) => r.timings.duration < 3000,
  });

  errorRate.add(!success);
  return success;
}

/**
 * Função principal do teste
 */
export default function() {
  // Verificar saúde da aplicação antes de enviar mensagens
  checkHealth();
  
  // Verificar status do WhatsApp
  checkWhatsAppStatus();
  
  // Verificar métricas
  checkMetrics();

  // Simular comportamento do usuário
  sleep(Math.random() * 2 + 1); // 1-3 segundos de pausa

  // Selecionar destinatário e mensagem aleatórios
  const recipient = testRecipients[Math.floor(Math.random() * testRecipients.length)];
  const message = testMessages[Math.floor(Math.random() * testMessages.length)];
  
  // Enviar mensagem
  const { response, success } = sendTextMessage(recipient, message);
  
  if (success) {
    console.log(`✅ Mensagem enviada para ${recipient}: ${message.substring(0, 50)}...`);
  } else {
    console.log(`❌ Falha ao enviar mensagem para ${recipient}: ${response.status}`);
  }

  // Pausa entre requisições (simula comportamento humano)
  sleep(Math.random() * 1 + 0.5); // 0.5-1.5 segundos
}

/**
 * Função executada no início do teste
 */
export function setup() {
  console.log('🚀 Iniciando teste de carga básico de mensagens...');
  console.log(`📍 URL base: ${BASE_URL}`);
  console.log(`🔑 Token de autenticação: ${AUTH_TOKEN ? 'Configurado' : 'Não configurado'}`);
  
  // Verificar se a aplicação está acessível
  const healthResponse = http.get(`${BASE_URL}/api/health/healthz`);
  if (healthResponse.status !== 200) {
    throw new Error(`Aplicação não está acessível: ${healthResponse.status}`);
  }
  
  console.log('✅ Aplicação está acessível, iniciando teste...');
  return { startTime: Date.now() };
}

/**
 * Função executada no final do teste
 */
export function teardown(data) {
  const duration = Date.now() - data.startTime;
  console.log(`🏁 Teste de carga finalizado em ${duration}ms`);
  console.log('📊 Verifique os relatórios gerados para análise detalhada');
}

