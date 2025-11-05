#!/bin/bash

# Script de teste para endpoints de mensagens e DLQ
# Execute após subir o servidor

BASE_URL="http://localhost:4000"
API_BASE="$BASE_URL/api"

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}🧪 Testando endpoints de mensagens e DLQ${NC}"
echo "=================================================="

# 1. Teste de login para obter token
echo -e "\n${YELLOW}1️⃣ Testando login...${NC}"
LOGIN_RESPONSE=$(curl -s -X POST "$API_BASE/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "username": "admin",
    "password": "admin123"
  }')

echo "Resposta do login: $LOGIN_RESPONSE"

# Extrair token (assumindo que a resposta é JSON válida)
TOKEN=$(echo $LOGIN_RESPONSE | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
  echo -e "${RED}❌ Falha ao obter token de autenticação${NC}"
  exit 1
fi

echo -e "${GREEN}✅ Token obtido: ${TOKEN:0:20}...${NC}"

# 2. Teste de envio de mensagem sem idempotência
echo -e "\n${YELLOW}2️⃣ Testando envio de mensagem sem idempotência...${NC}"
SEND_RESPONSE=$(curl -s -X POST "$API_BASE/messages/send" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "contactNumber": "5511999999999",
    "content": "Mensagem de teste sem idempotência",
    "messageType": "text"
  }')

echo "Resposta do envio: $SEND_RESPONSE"

# 3. Teste de envio de mensagem com idempotência
echo -e "\n${YELLOW}3️⃣ Testando envio de mensagem com idempotência...${NC}"
IDEMPOTENCY_KEY="test-key-$(date +%s)"

SEND_IDEMPOTENT_RESPONSE=$(curl -s -X POST "$API_BASE/messages/send" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d "{
    \"contactNumber\": \"5511999999999\",
    \"content\": \"Mensagem de teste com idempotência\",
    \"messageType\": \"text\",
    \"idempotencyKey\": \"$IDEMPOTENCY_KEY\"
  }")

echo "Resposta do envio idempotente: $SEND_IDEMPOTENT_RESPONSE"

# 4. Teste de reenvio com mesma chave de idempotência (deve retornar mensagem existente)
echo -e "\n${YELLOW}4️⃣ Testando reenvio com mesma chave de idempotência...${NC}"
RESEND_RESPONSE=$(curl -s -X POST "$API_BASE/messages/send" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d "{
    \"contactNumber\": \"5511999999999\",
    \"content\": \"Mensagem de teste com idempotência\",
    \"messageType\": \"text\",
    \"idempotencyKey\": \"$IDEMPOTENCY_KEY\"
  }")

echo "Resposta do reenvio: $RESEND_RESPONSE"

# 5. Teste de listagem da DLQ
echo -e "\n${YELLOW}5️⃣ Testando listagem da DLQ...${NC}"
DLQ_LIST_RESPONSE=$(curl -s -X GET "$API_BASE/admin/dlq" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

echo "Resposta da listagem DLQ: $DLQ_LIST_RESPONSE"

# 6. Teste de estatísticas da DLQ
echo -e "\n${YELLOW}6️⃣ Testando estatísticas da DLQ...${NC}"
DLQ_STATS_RESPONSE=$(curl -s -X GET "$API_BASE/admin/dlq/stats" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

echo "Resposta das estatísticas DLQ: $DLQ_STATS_RESPONSE"

# 7. Teste de envio com header de idempotência
echo -e "\n${YELLOW}7️⃣ Testando envio com header de idempotência...${NC}"
HEADER_IDEMPOTENCY_KEY="header-test-$(date +%s)"

SEND_HEADER_RESPONSE=$(curl -s -X POST "$API_BASE/messages/send" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: $HEADER_IDEMPOTENCY_KEY" \
  -d '{
    "contactNumber": "5511999999999",
    "content": "Mensagem de teste com header de idempotência",
    "messageType": "text"
  }')

echo "Resposta do envio com header: $SEND_HEADER_RESPONSE"

# 8. Teste de reenvio com mesmo header (deve retornar mensagem existente)
echo -e "\n${YELLOW}8️⃣ Testando reenvio com mesmo header...${NC}"
RESEND_HEADER_RESPONSE=$(curl -s -X POST "$API_BASE/messages/send" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: $HEADER_IDEMPOTENCY_KEY" \
  -d '{
    "contactNumber": "5511999999999",
    "content": "Mensagem de teste com header de idempotência",
    "messageType": "text"
  }')

echo "Resposta do reenvio com header: $RESEND_HEADER_RESPONSE"

# 9. Teste de busca de mensagens por estado
echo -e "\n${YELLOW}9️⃣ Testando busca de mensagens por estado...${NC}"
MESSAGES_RESPONSE=$(curl -s -X GET "$API_BASE/messages/conversations" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

echo "Resposta da busca de conversas: $MESSAGES_RESPONSE"

echo -e "\n${GREEN}🎉 Testes de endpoints concluídos!${NC}"
echo "=================================================="

# Resumo dos testes
echo -e "\n${BLUE}📋 Resumo dos testes executados:${NC}"
echo "1. Login e autenticação"
echo "2. Envio de mensagem sem idempotência"
echo "3. Envio de mensagem com idempotência (body)"
echo "4. Reenvio com mesma chave (teste de idempotência)"
echo "5. Listagem da DLQ"
echo "6. Estatísticas da DLQ"
echo "7. Envio com header de idempotência"
echo "8. Reenvio com mesmo header (teste de idempotência)"
echo "9. Busca de conversas/mensagens"

echo -e "\n${YELLOW}💡 Dicas:${NC}"
echo "- Verifique os logs do servidor para detalhes dos processamentos"
echo "- Use o endpoint /api/admin/dlq para gerenciar mensagens com falha"
echo "- Configure as variáveis de ambiente para ajustar comportamento do retry"
echo "- Monitore as estatísticas para acompanhar a saúde do sistema"
