const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');

// Conectar ao SQLite
const db = new sqlite3.Database('./database/whatsapp_multiuser.db');

// Função para fazer backup de uma tabela
function backupTable(tableName) {
    return new Promise((resolve, reject) => {
        console.log(`📋 Fazendo backup da tabela: ${tableName}`);
        
        db.all(`SELECT * FROM ${tableName}`, (err, rows) => {
            if (err) {
                console.error(`❌ Erro ao fazer backup da tabela ${tableName}:`, err.message);
                reject(err);
                return;
            }
            
            console.log(`✅ ${tableName}: ${rows.length} registros`);
            resolve({
                table: tableName,
                data: rows,
                count: rows.length
            });
        });
    });
}

// Função principal de backup
async function backupAllTables() {
    try {
        console.log('🔄 Iniciando backup completo do SQLite...');
        
        // Lista de todas as tabelas
        const tables = [
            'users',
            'conversations', 
            'messages',
            'flows',
            'sequences',
            'intervalos',
            'leads',
            'automation_logs'
        ];
        
        const backup = {
            timestamp: new Date().toISOString(),
            tables: {}
        };
        
        // Fazer backup de cada tabela
        for (const table of tables) {
            try {
                const tableData = await backupTable(table);
                backup.tables[table] = tableData;
            } catch (error) {
                console.error(`❌ Erro na tabela ${table}:`, error.message);
                // Continuar com outras tabelas mesmo se uma falhar
            }
        }
        
        // Salvar backup em arquivo
        const backupFile = `backup-sqlite-${Date.now()}.json`;
        fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
        
        console.log(`✅ Backup completo salvo em: ${backupFile}`);
        
        // Estatísticas
        const totalRecords = Object.values(backup.tables).reduce((sum, table) => sum + table.count, 0);
        console.log(`📊 Total de registros: ${totalRecords}`);
        
        Object.entries(backup.tables).forEach(([table, data]) => {
            console.log(`  - ${table}: ${data.count} registros`);
        });
        
        return backup;
        
    } catch (error) {
        console.error('❌ Erro no backup:', error);
        throw error;
    } finally {
        db.close();
    }
}

// Executar backup
backupAllTables()
    .then(backup => {
        console.log('🎉 Backup concluído com sucesso!');
        process.exit(0);
    })
    .catch(error => {
        console.error('💥 Falha no backup:', error);
        process.exit(1);
    });









