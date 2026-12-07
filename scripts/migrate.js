'use strict';
// Cria ou atualiza o banco do AUDIT MED (backup automático antes) e sai, sem subir o servidor.
// Uso: npm run migrate   (lê DB_PATH, UPLOADS_DIR e BACKUPS_DIR do .env)
const { createApp } = require('../src/app');
createApp()
  .then(({ startup }) => {
    if (startup.backup) console.log('Backup do banco criado:', startup.backup);
    if (!startup.migrations.length) console.log('Banco já está na versão atual. Nada a aplicar.');
    for (const m of startup.migrations) {
      console.log(`Atualização do banco aplicada: ${m.id} - ${m.name}`);
      for (const f of m.fixes) console.log('   •', f);
    }
    console.log('Banco pronto:', process.env.DB_PATH || 'data/audit_med.db');
    process.exit(0);
  })
  .catch((e) => { console.error('Falha ao preparar o banco:', e.message); process.exit(1); });
