#!/bin/bash

# Script de configuração rápida para Docker Compose
# WhatsApp Multi-User - Setup Automático

set -e

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
BOLD='\033[1m'
NC='\033[0m' # No Color

# Função para imprimir mensagens coloridas
print_message() {
    echo -e "${BLUE}${BOLD}$1${NC}"
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️ $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

# Verificar se Docker está instalado
check_docker() {
    print_message "🔍 Verificando Docker..."
    
    if ! command -v docker &> /dev/null; then
        print_error "Docker não está instalado. Por favor, instale o Docker primeiro."
        exit 1
    fi
    
    if ! command -v docker-compose &> /dev/null; then
        print_error "Docker Compose não está instalado. Por favor, instale o Docker Compose primeiro."
        exit 1
    fi
    
    print_success "Docker e Docker Compose estão instalados"
}

# Verificar se o arquivo .env existe
check_env() {
    print_message "🔍 Verificando arquivo .env..."
    
    if [ ! -f ".env" ]; then
        print_warning "Arquivo .env não encontrado. Criando a partir do .env.example..."
        cp env.example .env
        print_success "Arquivo .env criado com sucesso"
    else
        print_success "Arquivo .env já existe"
    fi
}

# Subir os serviços
start_services() {
    print_message "🚀 Iniciando serviços Docker Compose..."
    
    # Parar serviços existentes se houver
    docker-compose down 2>/dev/null || true
    
    # Subir os serviços
    docker-compose up -d
    
    print_success "Serviços iniciados com sucesso"
}

# Aguardar serviços ficarem prontos
wait_for_services() {
    print_message "⏳ Aguardando serviços ficarem prontos..."
    
    # Aguardar API ficar pronta
    print_message "   Aguardando API..."
    timeout=60
    while [ $timeout -gt 0 ]; do
        if curl -s http://localhost:4000/api/health/healthz > /dev/null 2>&1; then
            print_success "API está pronta"
            break
        fi
        sleep 2
        timeout=$((timeout - 2))
    done
    
    if [ $timeout -le 0 ]; then
        print_warning "API demorou para ficar pronta, mas continuando..."
    fi
}

# Executar migrações do banco
run_migrations() {
    print_message "🗄️ Executando migrações do banco de dados..."
    
    # Aguardar PostgreSQL ficar pronto
    print_message "   Aguardando PostgreSQL..."
    timeout=30
    while [ $timeout -gt 0 ]; do
        if docker-compose exec -T postgres pg_isready -U postgres -d wa_multiuser > /dev/null 2>&1; then
            print_success "PostgreSQL está pronto"
            break
        fi
        sleep 2
        timeout=$((timeout - 2))
    done
    
    # Executar migrações
    if command -v npx &> /dev/null; then
        npx prisma migrate dev --name init
        print_success "Migrações executadas com sucesso"
    else
        print_warning "npx não encontrado. Execute manualmente: npx prisma migrate dev"
    fi
}

# Executar testes
run_tests() {
    print_message "🧪 Executando testes da stack..."
    
    if [ -f "scripts/test-docker-compose.js" ]; then
        node scripts/test-docker-compose.js
    else
        print_warning "Script de teste não encontrado. Executando testes básicos..."
        curl -f http://localhost:4000/api/health/healthz && print_success "Health check OK"
        curl -f http://localhost:4000/api/status/readyz && print_success "Readiness check OK"
        curl -f http://localhost:4000/metrics && print_success "Metrics OK"
    fi
}

# Mostrar informações dos serviços
show_service_info() {
    print_message "🌐 Informações dos serviços:"
    echo ""
    echo "   📡 API: http://localhost:4000"
    echo "   📊 Grafana: http://localhost:3000 (admin/admin123)"
    echo "   🗄️ MinIO Console: http://localhost:9001 (minioadmin/minioadmin)"
    echo "   📈 Prometheus: http://localhost:9090"
    echo ""
    print_message "📋 Comandos úteis:"
    echo "   Ver logs: npm run compose:logs"
    echo "   Status: npm run compose:status"
    echo "   Parar: npm run compose:down"
    echo "   Testar: npm run compose:test"
    echo ""
}

# Função principal
main() {
    print_message "🐳 WhatsApp Multi-User - Setup Docker Compose"
    echo ""
    
    check_docker
    check_env
    start_services
    wait_for_services
    run_migrations
    run_tests
    show_service_info
    
    print_success "🎉 Setup concluído com sucesso!"
    print_message "Acesse http://localhost:4000 para usar a aplicação"
}

# Executar script
main "$@"

