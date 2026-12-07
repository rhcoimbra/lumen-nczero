'use strict';
// Lumen NC Zero — ponto de entrada. A lógica fica em ./src (ver ESTRUTURA no LEIA-ME).
const net = require('net');
const { createApp } = require('./src/app');

// Porta: PORT do .env; sem PORT, 3000 no servidor e 8765 no Windows (instalação local já em uso).
const port = Number(process.env.PORT || (process.platform === 'win32' ? 8765 : 3000));
const host = process.env.HOST || '127.0.0.1';

/** 2.1.1: confere a porta ANTES de abrir o banco, para não atualizar o banco com outro Lumen NC Zero ainda aberto. */
function portFree() {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', (e) => resolve(e.code !== 'EADDRINUSE'));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(port, host);
  });
}

portFree().then((free) => {
  if (!free) {
    console.error(`\nJá existe um Lumen NC Zero (ou outro programa) aberto na porta ${port}.`);
    console.error('Este não foi iniciado e o banco de dados não foi alterado.');
    console.error('Para resolver: feche a outra janela do Lumen NC Zero (Ctrl+C e S) ou, no Gerenciador de Tarefas,');
    console.error('finalize "Node.js JavaScript Runtime". Depois inicie de novo.\n');
    process.exit(1);
  }
  return createApp().then(({ app, startup }) => {
    if (startup.backup) console.log('Backup do banco criado:', startup.backup);
    for (const m of startup.migrations) {
      console.log(`Atualização do banco aplicada: ${m.id} - ${m.name}`);
      for (const f of m.fixes) console.log('   •', f);
    }
    if (startup.report) console.log('Relatório da atualização:', startup.report);
    const server = app.listen(port, host, () => console.log(`Lumen NC Zero ${require('./package.json').version} ouvindo em http://${host}:${port}${process.env.APP_URL ? ` · acesso: ${process.env.APP_URL}` : ''}`));
    // systemd envia SIGTERM ao parar ou reiniciar: encerra as conexões e sai sem corromper o banco.
    for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log(`Recebido ${sig}: encerrando o Lumen NC Zero.`); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
    server.on('error', (e) => { console.error(`\nNão foi possível abrir a porta ${port}: ${e.code === 'EADDRINUSE' ? 'outro programa acabou de ocupá-la' : e.message}.`); process.exit(1); });
  });
})
  .catch((e) => {
    console.error('\nNão foi possível iniciar o Lumen NC Zero:\n', e.message);
    console.error('Nenhum dado foi perdido: o backup automático fica em data/backups.');
    process.exit(1);
  });
