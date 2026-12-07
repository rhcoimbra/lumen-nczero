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
    // Porta: PORT do .env; sem PORT, 3000 no servidor e 8765 no Windows (instalação local já em uso).
    const port = Number(process.env.PORT || (process.platform === 'win32' ? 8765 : 3000));
    const host = process.env.HOST || '127.0.0.1';
    const server = app.listen(port, host, () => console.log(`AUDIT MED ${require('./package.json').version} ouvindo em http://${host}:${port}${process.env.APP_URL ? ` · acesso: ${process.env.APP_URL}` : ''}`));
    // systemd envia SIGTERM ao parar ou reiniciar: encerra as conexões e sai sem corromper o banco.
    for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log(`Recebido ${sig}: encerrando o AUDIT MED.`); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
  })
  .catch((e) => {
    console.error('\nNão foi possível iniciar o AUDIT MED:\n', e.message);
    console.error('Nenhum dado foi perdido: o backup automático fica em data/backups.');
    process.exit(1);
  });
