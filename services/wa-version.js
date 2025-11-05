// Pin de versão do WhatsApp Web + fallback local
const fs = require('fs');
const path = require('path');
const https = require('https');

const WA_WEB_VERSION = process.env.WA_WEB_VERSION || '2.2412.54';
const REMOTE_URL = process.env.WA_WEB_VERSION_URL
  || `https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/${WA_WEB_VERSION}.html`;
const LOCAL_CACHE = path.resolve(__dirname, '../assets/waweb.html');

function fetchRemote(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

async function resolveWebVersionCache() {
  try {
    const html = await fetchRemote(REMOTE_URL);
    // cache local (opcional)
    try { 
      fs.mkdirSync(path.dirname(LOCAL_CACHE), { recursive: true });
      fs.writeFileSync(LOCAL_CACHE, html, 'utf8'); 
    } catch(_) {}
    return { type: 'remote', remotePath: REMOTE_URL };
  } catch {
    if (fs.existsSync(LOCAL_CACHE)) {
      return { type: 'local', localPath: LOCAL_CACHE };
    }
    // fallback duro: sem cache — segue sem pin (não recomendado)
    return null;
  }
}

module.exports = { resolveWebVersionCache };

