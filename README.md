# WhatsApp Multi-User

Sistema de multi-usuários para WhatsApp usando um único número, construído com Node.js, Express, Socket.IO e whatsapp-web.js.

## 🚀 Início Rápido

### Pré-requisitos

- Node.js 18+ 
- Docker e Docker Compose (recomendado)
- PostgreSQL (ou usar Docker)
- Redis (ou usar Docker)

### Opção 1: Docker Compose (Recomendado)

A forma mais fácil de subir toda a stack:

```bash
# 1. Clone o repositório
git clone <url-do-repositorio>
cd whatsapp-multiuser

# 2. Configure as variáveis de ambiente
cp env.example .env

# 3. Suba toda a stack
docker-compose up -d

# 4. Execute as migrações do banco
npx prisma migrate dev

# 5. Inicie o servidor
npm start
```

### Opção 2: Instalação Manual

```bash
# 1. Instale as dependências
npm install

# 2. Configure as variáveis de ambiente
cp env.example .env
# Edite o .env com suas configurações

# 3. Configure o banco de dados
# Certifique-se de que o PostgreSQL está rodando
npx prisma migrate dev

# 4. Inicie o servidor
npm start
```

## 📋 Configuração

### Variáveis de Ambiente

Copie o arquivo `env.example` para `.env` e configure:

- **JWT_SECRET**: Chave secreta para autenticação JWT
- **POSTGRES_URL**: URL de conexão do PostgreSQL
- **REDIS_URL**: URL de conexão do Redis (opcional)
- **S3_ENDPOINT**: Endpoint do MinIO/S3 para armazenamento de mídias

Veja `env.example` para todas as opções disponíveis.

## 🔑 Primeiro Acesso

1. Acesse `http://localhost:4000`
2. Faça login com suas credenciais
3. Escaneie o QR Code do WhatsApp quando solicitado
4. Aguarde a sincronização inicial das conversas

## 📁 Estrutura do Projeto

```
whatsapp-multiuser/
├── prisma/          # Schema e migrations do Prisma
├── routes/          # Rotas da API
├── services/        # Serviços principais (WhatsApp, mensagens, etc)
├── middleware/      # Middlewares (autenticação, etc)
├── public/          # Frontend (HTML, CSS, JS)
├── utils/           # Utilitários
├── server.js        # Ponto de entrada do servidor
└── package.json     # Dependências do projeto
```

## 🎯 Funcionalidades

- ✅ Multi-usuários com controle de acesso
- ✅ Sincronização automática de conversas e mensagens
- ✅ Envio e recebimento de mensagens em tempo real
- ✅ Armazenamento de mídias (MinIO/S3)
- ✅ Sistema de leads e automação
- ✅ Fluxos de mensagens automatizados
- ✅ Interface web responsiva
- ✅ API REST completa
- ✅ WebSocket para atualizações em tempo real

## 🔧 Comandos Úteis

```bash
# Desenvolvimento
npm run dev              # Inicia com nodemon
npm run dev:pretty       # Inicia com logs formatados

# Banco de dados
npm run db:push          # Aplica mudanças no schema
npm run db:migrate       # Executa migrations
npm run db:studio        # Abre Prisma Studio

# Docker
npm run compose:up       # Inicia todos os serviços
npm run compose:down     # Para todos os serviços
npm run compose:logs     # Ver logs dos serviços
```

## 📚 Documentação da API

A documentação da API está disponível em:
- Swagger UI: `http://localhost:4000/api/docs`
- ReDoc: `http://localhost:4000/api/docs/redoc`

## 🐛 Troubleshooting

### WhatsApp não conecta
- Verifique se não há múltiplas instâncias rodando
- Limpe a pasta `sessions/` e tente novamente
- Verifique os logs do servidor

### Erro de banco de dados
- Certifique-se de que o PostgreSQL está rodando
- Execute `npx prisma migrate dev` para aplicar migrations
- Verifique a URL de conexão no `.env`

## 📝 Licença

MIT

## 👥 Contribuindo

Contribuições são bem-vindas! Sinta-se à vontade para abrir issues e pull requests.
