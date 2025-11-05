/**
 * Gerador de Relatórios HTML para Testes de Carga
 * @fileoverview Gera relatórios HTML detalhados dos testes de carga
 */

const fs = require('fs');
const path = require('path');

class LoadTestReportGenerator {
  constructor() {
    this.reportsDir = path.join(__dirname, 'reports');
    this.outputDir = path.join(__dirname, 'reports', 'html');
    
    // Garantir que o diretório existe
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  /**
   * Ler arquivo JSON do k6
   */
  readK6Report(filePath) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.trim().split('\n');
      return lines.map(line => JSON.parse(line));
    } catch (error) {
      console.log(`❌ Erro ao ler relatório ${filePath}: ${error.message}`);
      return [];
    }
  }

  /**
   * Calcular estatísticas dos dados
   */
  calculateStats(data, metric) {
    if (!data || data.length === 0) return null;

    const values = data
      .filter(d => d.metric === metric && typeof d.data.value === 'number')
      .map(d => d.data.value)
      .sort((a, b) => a - b);

    if (values.length === 0) return null;

    const count = values.length;
    const sum = values.reduce((a, b) => a + b, 0);
    const mean = sum / count;
    const median = values[Math.floor(count / 2)];
    const p95 = values[Math.floor(count * 0.95)];
    const p99 = values[Math.floor(count * 0.99)];
    const min = values[0];
    const max = values[count - 1];

    return {
      count,
      mean: Math.round(mean),
      median: Math.round(median),
      p95: Math.round(p95),
      p99: Math.round(p99),
      min: Math.round(min),
      max: Math.round(max)
    };
  }

  /**
   * Gerar HTML do relatório
   */
  generateHTMLReport(testName, data, config) {
    const duration = this.calculateDuration(data);
    const httpReqs = this.calculateStats(data, 'http_reqs');
    const httpDuration = this.calculateStats(data, 'http_req_duration');
    const httpFailed = this.calculateStats(data, 'http_req_failed');
    const vus = this.calculateStats(data, 'vus');
    const checks = this.calculateStats(data, 'checks');
    const errors = this.calculateStats(data, 'errors');

    const timestamp = new Date().toISOString();
    
    return `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Relatório de Teste de Carga - ${testName}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f5f5f5; }
        .container { max-width: 1200px; margin: 0 auto; padding: 20px; }
        .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 10px; margin-bottom: 30px; }
        .header h1 { font-size: 2.5em; margin-bottom: 10px; }
        .header p { font-size: 1.2em; opacity: 0.9; }
        .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 20px; margin-bottom: 30px; }
        .card { background: white; padding: 25px; border-radius: 10px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
        .card h3 { color: #333; margin-bottom: 15px; font-size: 1.3em; }
        .metric { display: flex; justify-content: space-between; margin: 10px 0; padding: 8px; background: #f8f9fa; border-radius: 5px; }
        .metric-label { font-weight: 500; color: #555; }
        .metric-value { font-weight: bold; color: #333; }
        .status-pass { color: #28a745; }
        .status-fail { color: #dc3545; }
        .status-warn { color: #ffc107; }
        .details { background: white; padding: 25px; border-radius: 10px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); margin-bottom: 30px; }
        .details h3 { color: #333; margin-bottom: 20px; font-size: 1.5em; }
        .chart-container { background: white; padding: 25px; border-radius: 10px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); margin-bottom: 30px; }
        .footer { text-align: center; color: #666; margin-top: 40px; padding: 20px; }
        .threshold { display: inline-block; padding: 4px 8px; border-radius: 4px; font-size: 0.8em; margin-left: 10px; }
        .threshold-pass { background: #d4edda; color: #155724; }
        .threshold-fail { background: #f8d7da; color: #721c24; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🚀 Relatório de Teste de Carga</h1>
            <p><strong>Teste:</strong> ${testName}</p>
            <p><strong>Data:</strong> ${new Date(timestamp).toLocaleString('pt-BR')}</p>
            <p><strong>Duração:</strong> ${duration}</p>
        </div>

        <div class="summary">
            <div class="card">
                <h3>📊 Resumo Geral</h3>
                <div class="metric">
                    <span class="metric-label">Total de Requisições:</span>
                    <span class="metric-value">${httpReqs ? httpReqs.count.toLocaleString() : 'N/A'}</span>
                </div>
                <div class="metric">
                    <span class="metric-label">Duração:</span>
                    <span class="metric-value">${duration}</span>
                </div>
                <div class="metric">
                    <span class="metric-label">VUs Máximo:</span>
                    <span class="metric-value">${vus ? vus.max : 'N/A'}</span>
                </div>
                <div class="metric">
                    <span class="metric-label">Taxa de Erro:</span>
                    <span class="metric-value ${httpFailed && httpFailed.mean < 0.01 ? 'status-pass' : 'status-fail'}">
                        ${httpFailed ? (httpFailed.mean * 100).toFixed(2) + '%' : 'N/A'}
                    </span>
                </div>
            </div>

            <div class="card">
                <h3>⏱️ Tempo de Resposta</h3>
                <div class="metric">
                    <span class="metric-label">Média:</span>
                    <span class="metric-value">${httpDuration ? httpDuration.mean + 'ms' : 'N/A'}</span>
                </div>
                <div class="metric">
                    <span class="metric-label">Mediana:</span>
                    <span class="metric-value">${httpDuration ? httpDuration.median + 'ms' : 'N/A'}</span>
                </div>
                <div class="metric">
                    <span class="metric-label">P95:</span>
                    <span class="metric-value ${httpDuration && httpDuration.p95 < 3000 ? 'status-pass' : 'status-fail'}">
                        ${httpDuration ? httpDuration.p95 + 'ms' : 'N/A'}
                    </span>
                </div>
                <div class="metric">
                    <span class="metric-label">P99:</span>
                    <span class="metric-value ${httpDuration && httpDuration.p99 < 5000 ? 'status-pass' : 'status-fail'}">
                        ${httpDuration ? httpDuration.p99 + 'ms' : 'N/A'}
                    </span>
                </div>
            </div>

            <div class="card">
                <h3>🎯 Metas de Performance</h3>
                <div class="metric">
                    <span class="metric-label">P95 < 3000ms:</span>
                    <span class="metric-value">
                        ${httpDuration && httpDuration.p95 < 3000 ? '✅ PASSOU' : '❌ FALHOU'}
                    </span>
                </div>
                <div class="metric">
                    <span class="metric-label">Taxa de Erro < 1%:</span>
                    <span class="metric-value">
                        ${httpFailed && httpFailed.mean < 0.01 ? '✅ PASSOU' : '❌ FALHOU'}
                    </span>
                </div>
                <div class="metric">
                    <span class="metric-label">Throughput > 50/min:</span>
                    <span class="metric-value">
                        ${this.calculateThroughput(httpReqs, duration) > 50 ? '✅ PASSOU' : '❌ FALHOU'}
                    </span>
                </div>
            </div>
        </div>

        <div class="details">
            <h3>📈 Estatísticas Detalhadas</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-top: 20px;">
                ${this.generateDetailedStats(httpDuration, 'Tempo de Resposta HTTP')}
                ${this.generateDetailedStats(httpReqs, 'Requisições HTTP')}
                ${this.generateDetailedStats(vus, 'Usuários Virtuais')}
                ${this.generateDetailedStats(checks, 'Checks')}
            </div>
        </div>

        <div class="chart-container">
            <h3>📊 Dados Brutos</h3>
            <p>Para análise detalhada, use os arquivos JSON gerados pelo k6.</p>
            <p><strong>Métricas disponíveis:</strong></p>
            <ul style="margin-top: 10px; padding-left: 20px;">
                <li>http_req_duration: Tempo de resposta das requisições HTTP</li>
                <li>http_req_failed: Taxa de falha das requisições</li>
                <li>http_reqs: Total de requisições HTTP</li>
                <li>vus: Usuários virtuais ativos</li>
                <li>checks: Checks executados</li>
                <li>errors: Erros encontrados</li>
            </ul>
        </div>

        <div class="footer">
            <p>Relatório gerado automaticamente pelo sistema de testes de carga</p>
            <p>WhatsApp Multi-User - ${new Date().getFullYear()}</p>
        </div>
    </div>
</body>
</html>`;
  }

  /**
   * Calcular duração do teste
   */
  calculateDuration(data) {
    if (!data || data.length === 0) return 'N/A';
    
    const timestamps = data.map(d => d.data.time).sort();
    if (timestamps.length === 0) return 'N/A';
    
    const duration = (timestamps[timestamps.length - 1] - timestamps[0]) / 1000;
    const minutes = Math.floor(duration / 60);
    const seconds = Math.floor(duration % 60);
    
    return `${minutes}m ${seconds}s`;
  }

  /**
   * Calcular throughput
   */
  calculateThroughput(httpReqs, duration) {
    if (!httpReqs || !duration) return 0;
    
    const durationMatch = duration.match(/(\d+)m (\d+)s/);
    if (!durationMatch) return 0;
    
    const totalSeconds = parseInt(durationMatch[1]) * 60 + parseInt(durationMatch[2]);
    return Math.round((httpReqs.count / totalSeconds) * 60);
  }

  /**
   * Gerar estatísticas detalhadas
   */
  generateDetailedStats(stats, title) {
    if (!stats) return '';
    
    return `
      <div style="background: #f8f9fa; padding: 15px; border-radius: 8px;">
        <h4 style="color: #333; margin-bottom: 10px;">${title}</h4>
        <div class="metric">
          <span class="metric-label">Contagem:</span>
          <span class="metric-value">${stats.count.toLocaleString()}</span>
        </div>
        <div class="metric">
          <span class="metric-label">Média:</span>
          <span class="metric-value">${stats.mean.toLocaleString()}</span>
        </div>
        <div class="metric">
          <span class="metric-label">Mínimo:</span>
          <span class="metric-value">${stats.min.toLocaleString()}</span>
        </div>
        <div class="metric">
          <span class="metric-label">Máximo:</span>
          <span class="metric-value">${stats.max.toLocaleString()}</span>
        </div>
      </div>
    `;
  }

  /**
   * Gerar relatório para um arquivo
   */
  generateReport(jsonFile) {
    const fileName = path.basename(jsonFile, '.json');
    const data = this.readK6Report(jsonFile);
    
    if (data.length === 0) {
      console.log(`❌ Nenhum dado encontrado em ${jsonFile}`);
      return;
    }
    
    const html = this.generateHTMLReport(fileName, data);
    const outputFile = path.join(this.outputDir, `${fileName}.html`);
    
    fs.writeFileSync(outputFile, html);
    console.log(`✅ Relatório HTML gerado: ${outputFile}`);
    
    return outputFile;
  }

  /**
   * Gerar todos os relatórios
   */
  generateAllReports() {
    console.log('📊 Gerando relatórios HTML...');
    
    const jsonFiles = fs.readdirSync(this.reportsDir)
      .filter(file => file.endsWith('.json'))
      .map(file => path.join(this.reportsDir, file));
    
    if (jsonFiles.length === 0) {
      console.log('❌ Nenhum arquivo JSON encontrado');
      return;
    }
    
    const htmlFiles = [];
    
    jsonFiles.forEach(jsonFile => {
      const htmlFile = this.generateReport(jsonFile);
      if (htmlFile) {
        htmlFiles.push(htmlFile);
      }
    });
    
    // Gerar índice
    this.generateIndex(htmlFiles);
    
    console.log(`✅ ${htmlFiles.length} relatórios HTML gerados`);
    console.log(`📁 Localização: ${this.outputDir}`);
  }

  /**
   * Gerar página índice
   */
  generateIndex(htmlFiles) {
    const indexHTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Relatórios de Testes de Carga</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f5f5f5; }
        .container { max-width: 800px; margin: 0 auto; padding: 40px 20px; }
        .header { text-align: center; margin-bottom: 40px; }
        .header h1 { color: #333; font-size: 2.5em; margin-bottom: 10px; }
        .header p { color: #666; font-size: 1.2em; }
        .reports-list { background: white; border-radius: 10px; padding: 30px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
        .report-item { display: flex; justify-content: space-between; align-items: center; padding: 15px; margin: 10px 0; background: #f8f9fa; border-radius: 8px; }
        .report-item a { color: #007bff; text-decoration: none; font-weight: 500; }
        .report-item a:hover { text-decoration: underline; }
        .report-date { color: #666; font-size: 0.9em; }
        .footer { text-align: center; margin-top: 40px; color: #666; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📊 Relatórios de Testes de Carga</h1>
            <p>WhatsApp Multi-User - Análise de Performance</p>
        </div>
        
        <div class="reports-list">
            <h2 style="margin-bottom: 20px; color: #333;">Relatórios Disponíveis</h2>
            ${htmlFiles.map(file => {
              const fileName = path.basename(file, '.html');
              const stats = fs.statSync(file);
              return `
                <div class="report-item">
                  <a href="${path.basename(file)}">${fileName}</a>
                  <span class="report-date">${new Date(stats.mtime).toLocaleString('pt-BR')}</span>
                </div>
              `;
            }).join('')}
        </div>
        
        <div class="footer">
            <p>Relatórios gerados automaticamente pelo sistema de testes de carga</p>
            <p>WhatsApp Multi-User - ${new Date().getFullYear()}</p>
        </div>
    </div>
</body>
</html>`;

    const indexFile = path.join(this.outputDir, 'index.html');
    fs.writeFileSync(indexFile, indexHTML);
    console.log(`📄 Página índice gerada: ${indexFile}`);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  const generator = new LoadTestReportGenerator();
  generator.generateAllReports();
}

module.exports = LoadTestReportGenerator;

