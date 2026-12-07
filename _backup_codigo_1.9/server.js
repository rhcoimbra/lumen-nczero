'use strict';
// AUDIT MED — ponto de entrada. A lógica fica em ./src (ver ESTRUTURA no LEIA-ME).
const { createApp } = require('./src/app');

createApp()
  .then(({ app, startup }) => {
    if (startup.backup) console.log('Backup do banco criado:', startup.backup);
    for (const m of startup.migrations) {
      console.log(`Atualização do banco aplicada: ${m.id} - ${m.name}`);
      for (const f of m.fixes) console.log('   •', f);
    }
    if (startup.report) console.log('Relatório da atualização:', startup.report);
    const port = Number(process.env.PORT || 8765);
    const host = process.env.HOST || '127.0.0.1';
    app.listen(port, host, () => console.log(`AUDIT MED disponível em http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`));
  })
  .catch((e) => {
    console.error('\nNão foi possível iniciar o AUDIT MED:\n', e.message);
    console.error('Nenhum dado foi perdido: o backup automático fica em data/backups.');
    process.exit(1);
  });
