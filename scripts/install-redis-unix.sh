#!/bin/bash

echo "========================================"
echo "Instalação do Redis para Linux/macOS"
echo "========================================"
echo

# Detectar sistema operacional
if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    OS="linux"
elif [[ "$OSTYPE" == "darwin"* ]]; then
    OS="macos"
else
    echo "Sistema operacional não suportado: $OSTYPE"
    exit 1
fi

echo "Sistema detectado: $OS"
echo

# Instalar Redis
if [[ "$OS" == "linux" ]]; then
    echo "Instalando Redis no Linux..."
    
    # Detectar distribuição
    if command -v apt-get &> /dev/null; then
        # Ubuntu/Debian
        echo "Usando apt-get..."
        sudo apt update
        sudo apt install -y redis-server
    elif command -v yum &> /dev/null; then
        # CentOS/RHEL
        echo "Usando yum..."
        sudo yum install -y redis
    elif command -v dnf &> /dev/null; then
        # Fedora
        echo "Usando dnf..."
        sudo dnf install -y redis
    else
        echo "Gerenciador de pacotes não suportado. Instale Redis manualmente."
        exit 1
    fi
    
    # Iniciar serviço
    echo "Iniciando serviço Redis..."
    sudo systemctl start redis-server
    sudo systemctl enable redis-server
    
elif [[ "$OS" == "macos" ]]; then
    echo "Instalando Redis no macOS..."
    
    # Verificar se Homebrew está instalado
    if ! command -v brew &> /dev/null; then
        echo "Homebrew não encontrado. Instalando..."
        /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    fi
    
    # Instalar Redis
    brew install redis
    brew services start redis
fi

echo
echo "Testando conexão com Redis..."
redis-cli ping
if [ $? -eq 0 ]; then
    echo "✅ Redis está funcionando corretamente!"
else
    echo "❌ Redis não está respondendo. Verifique se o serviço está rodando."
    if [[ "$OS" == "linux" ]]; then
        echo "Comando: sudo systemctl start redis-server"
    elif [[ "$OS" == "macos" ]]; then
        echo "Comando: brew services start redis"
    fi
    exit 1
fi

echo
echo "========================================"
echo "Instalação concluída!"
echo "========================================"
echo
echo "Para testar o sistema:"
echo "  npm run test:redis"
echo "  npm run test:redis-api"
echo
