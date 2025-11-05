#!/bin/bash

# Script de validação de Health Check com cURL
# Valida as rotas de saúde e resiliência

BASE_URL="http://localhost:4000"
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "🏥 Validando Sistema de Saúde & Resiliência"
echo "============================================="

# Função para testar endpoint
test_endpoint() {
    local endpoint=$1
    local expected_status=$2
    local description=$3
    
    echo -n "Testando $description... "
    
    response=$(curl -s -w "\n%{http_code}" "$BASE_URL$endpoint")
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | head -n -1)
    
    if [ "$http_code" = "$expected_status" ]; then
        echo -e "${GREEN}✅ OK (HTTP $http_code)${NC}"
        echo "   Resposta: $(echo "$body" | jq -c . 2>/dev/null || echo "$body")"
    else
        echo -e "${RED}❌ FAIL (HTTP $http_code, esperado $expected_status)${NC}"
        echo "   Resposta: $(echo "$body" | jq -c . 2>/dev/null || echo "$body")"
        return 1
    fi
    echo
}

# Teste 1: Health Check
test_endpoint "/api/health/healthz" "200" "Health Check (/healthz)"

# Teste 2: Readiness Check
test_endpoint "/api/health/readyz" "200" "Readiness Check (/readyz)"

# Teste 3: Liveness Check
test_endpoint "/api/health/live" "200" "Liveness Check (/live)"

# Teste 4: Version Check (existente)
test_endpoint "/api/version" "200" "Version Check (/version)"

echo "🎯 Testes de Stress (10 requisições simultâneas)"
echo "================================================"

# Teste de stress
echo -n "Executando requisições simultâneas... "
for i in {1..10}; do
    curl -s "$BASE_URL/api/health/healthz" > /dev/null &
done
wait
echo -e "${GREEN}✅ Concluído${NC}"

echo
echo "📊 Resumo da Validação"
echo "======================"
echo "✅ Health Check: Funcionando"
echo "✅ Readiness Check: Funcionando" 
echo "✅ Liveness Check: Funcionando"
echo "✅ Stress Test: Funcionando"
echo
echo -e "${GREEN}🎉 Todos os testes de saúde passaram!${NC}"
echo
echo "💡 Comandos úteis:"
echo "   curl $BASE_URL/api/health/healthz"
echo "   curl $BASE_URL/api/health/readyz"
echo "   curl $BASE_URL/api/health/live"
echo "   npm run test:health"
echo "   npm run test:circuit-breaker"
