#!/usr/bin/env node

/**
 * Script de verificação pré-deploy
 * Executa testes e verificações de saúde antes do deploy
 */

const { spawn } = require('child_process');
const http = require('http');
const https = require('https');

const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m'
};

const log = (message, color = 'reset') => {
  console.log(`${colors[color]}${message}${colors.reset}`);
};

const runCommand = (command, args = [], options = {}) => {
  return new Promise((resolve, reject) => {
    log(`\n🔧 Executando: ${command} ${args.join(' ')}`, 'blue');
    
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: true,
      ...options
    });

    child.on('close', (code) => {
      if (code === 0) {
        log(`✅ Comando executado com sucesso`, 'green');
        resolve();
      } else {
        log(`❌ Comando falhou com código ${code}`, 'red');
        reject(new Error(`Comando falhou: ${command}`));
      }
    });

    child.on('error', (error) => {
      log(`❌ Erro ao executar comando: ${error.message}`, 'red');
      reject(error);
    });
  });
};

const makeRequest = (url, options = {}) => {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    
    const req = client.request(url, {
      timeout: 10000,
      ...options
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const jsonData = JSON.parse(data);
          resolve({ status: res.statusCode, data: jsonData });
        } catch (error) {
          resolve({ status: res.statusCode, data: data });
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => reject(new Error('Request timeout')));
    req.end();
  });
};

const checkHealthEndpoint = async (url, expectedStatus = 200) => {
  try {
    log(`\n🏥 Verificando endpoint: ${url}`, 'cyan');
    
    const response = await makeRequest(url);
    
    if (response.status === expectedStatus) {
      log(`✅ Endpoint ${url} está saudável (${response.status})`, 'green');
      return true;
    } else {
      log(`❌ Endpoint ${url} retornou status ${response.status}`, 'red');
      return false;
    }
  } catch (error) {
    log(`❌ Erro ao verificar endpoint ${url}: ${error.message}`, 'red');
    return false;
  }
};

const checkDatabaseConnection = async () => {
  try {
    log(`\n🗄️ Verificando conexão com banco de dados...`, 'cyan');
    
    const { dbUtils } = require('../database/database');
    const result = await dbUtils.get('SELECT 1 as test');
    
    if (result && result.test === 1) {
      log(`✅ Conexão com banco de dados OK`, 'green');
      return true;
    } else {
      log(`❌ Banco de dados não respondeu corretamente`, 'red');
      return false;
    }
  } catch (error) {
    log(`❌ Erro ao conectar com banco de dados: ${error.message}`, 'red');
    return false;
  }
};

const checkRedisConnection = async () => {
  try {
    log(`\n🔴 Verificando conexão com Redis...`, 'cyan');
    
    const redisClient = require('../lib/redis');
    const connected = await redisClient.connect();
    
    if (connected) {
      log(`✅ Conexão com Redis OK`, 'green');
      return true;
    } else {
      log(`⚠️ Redis não conectado (usando fallback local)`, 'yellow');
      return true; // Não é crítico
    }
  } catch (error) {
    log(`⚠️ Erro ao conectar com Redis: ${error.message}`, 'yellow');
    return true; // Não é crítico
  }
};

const runTests = async () => {
  try {
    log(`\n🧪 Executando testes...`, 'cyan');
    await runCommand('npm', ['run', 'test']);
    return true;
  } catch (error) {
    log(`❌ Testes falharam: ${error.message}`, 'red');
    return false;
  }
};

const checkCodeQuality = async () => {
  try {
    log(`\n🔍 Verificando qualidade do código...`, 'cyan');
    
    // Verificar se há arquivos não commitados
    await runCommand('git', ['diff', '--exit-code']);
    log(`✅ Não há mudanças não commitadas`, 'green');
    
    // Verificar se há arquivos não adicionados
    await runCommand('git', ['diff', '--cached', '--exit-code']);
    log(`✅ Não há mudanças não adicionadas`, 'green');
    
    return true;
  } catch (error) {
    log(`❌ Verificação de qualidade falhou: ${error.message}`, 'red');
    return false;
  }
};

const checkEnvironmentVariables = () => {
  log(`\n🔧 Verificando variáveis de ambiente...`, 'cyan');
  
  const requiredVars = [
    'JWT_SECRET',
    'NODE_ENV'
  ];
  
  const missingVars = requiredVars.filter(varName => !process.env[varName]);
  
  if (missingVars.length > 0) {
    log(`❌ Variáveis de ambiente obrigatórias não encontradas: ${missingVars.join(', ')}`, 'red');
    return false;
  }
  
  log(`✅ Variáveis de ambiente OK`, 'green');
  return true;
};

const main = async () => {
  log(`\n🚀 Iniciando verificação pré-deploy...`, 'magenta');
  log(`📅 Data: ${new Date().toISOString()}`, 'blue');
  
  const checks = [
    { name: 'Variáveis de ambiente', fn: checkEnvironmentVariables },
    { name: 'Qualidade do código', fn: checkCodeQuality },
    { name: 'Testes unitários', fn: runTests },
    { name: 'Conexão com banco de dados', fn: checkDatabaseConnection },
    { name: 'Conexão com Redis', fn: checkRedisConnection }
  ];
  
  const results = [];
  
  for (const check of checks) {
    try {
      const result = await check.fn();
      results.push({ name: check.name, passed: result });
    } catch (error) {
      log(`❌ Erro em ${check.name}: ${error.message}`, 'red');
      results.push({ name: check.name, passed: false, error: error.message });
    }
  }
  
  // Verificar endpoints de saúde (apenas se servidor estiver rodando)
  const baseUrl = process.env.BASE_URL || 'http://localhost:4000';
  
  try {
    const healthChecks = [
      { url: `${baseUrl}/api/health/healthz`, status: 200 },
      { url: `${baseUrl}/api/status/readyz`, status: 200 },
      { url: `${baseUrl}/metrics`, status: 200 }
    ];
    
    for (const healthCheck of healthChecks) {
      const result = await checkHealthEndpoint(healthCheck.url, healthCheck.status);
      results.push({ 
        name: `Endpoint ${healthCheck.url}`, 
        passed: result 
      });
    }
  } catch (error) {
    log(`⚠️ Servidor não está rodando, pulando verificações de endpoints`, 'yellow');
  }
  
  // Resumo dos resultados
  log(`\n📊 Resumo da verificação:`, 'magenta');
  log(`================================`, 'blue');
  
  const passed = results.filter(r => r.passed).length;
  const total = results.length;
  
  results.forEach(result => {
    const status = result.passed ? '✅' : '❌';
    const color = result.passed ? 'green' : 'red';
    log(`${status} ${result.name}`, color);
    
    if (result.error) {
      log(`   Erro: ${result.error}`, 'red');
    }
  });
  
  log(`================================`, 'blue');
  log(`📈 Resultado: ${passed}/${total} verificações passaram`, 
      passed === total ? 'green' : 'red');
  
  if (passed === total) {
    log(`\n🎉 Todas as verificações passaram! Deploy aprovado.`, 'green');
    process.exit(0);
  } else {
    log(`\n💥 Algumas verificações falharam! Deploy rejeitado.`, 'red');
    process.exit(1);
  }
};

// Executar se chamado diretamente
if (require.main === module) {
  main().catch(error => {
    log(`\n💥 Erro fatal: ${error.message}`, 'red');
    process.exit(1);
  });
}

module.exports = { main };

