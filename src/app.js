'use strict';
// Montagem do AUDIT MED: banco, backup, migrações, cadastros iniciais e rotas.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDb } = require('./db');
const { migrate, pendingMigrations, classifySectors } = require('./migrations');
const { backupDb } = require('./backup');
const { makeDomain } = require('./domain');
const { parsePDF } = require('./import/pdf');
const { makeAuth } = require('./auth');
const pkg = require('../package.json');

const DEFAULT_GROUPS = ['Diárias', 'Medicamentos', 'Materiais', 'OPME', 'Procedimentos', 'Exames', 'Taxas', 'Pacotes', 'Honorários médicos', 'Outros', 'Não classificado'];
const DEFAULT_SETTINGS = { sla_hours: '24', validation_hours: '4', workdays: '1,2,3,4,5', work_start: '08:00', work_end: '18:00', holidays: '', sla_mode: 'relogio', schedule_configured: '0', session_idle_minutes: '60', trash_days: '30', justification_value: '150', justification_min_chars: '50', conv_glosa_inicial: '', conv_glosa_final: '', conv_prazo_recebimento: '', conv_periodo: '' };

function seed(h, seedPaths) {
  for (const g of DEFAULT_GROUPS) h.run('INSERT OR IGNORE INTO groups_catalog(name) VALUES(?)', g);
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) h.run('INSERT OR IGNORE INTO app_settings(key,value) VALUES(?,?)', k, v);
  if (h.get('SELECT COUNT(*) n FROM reference_items').n > 0 && h.get('SELECT COUNT(*) n FROM lookup_values').n > 0) return;
  const file = seedPaths.find((p) => p && fs.existsSync(p));
  if (!file) return;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const gid = h.get("SELECT id FROM groups_catalog WHERE name='Não classificado'").id;
  h.tx(() => {
    for (const it of data.items || [])
      if (!h.get('SELECT id FROM reference_items WHERE code=? AND name=?', it.code || '', it.name))
        h.run('INSERT INTO reference_items(code,name,group_id,reference_value) VALUES(?,?,?,?)', it.code || '', it.name, gid, it.reference_value || 0);
    for (const [kind, key] of [['reason', 'reasons'], ['sector', 'sectors'], ['professional', 'professionals'], ['auditor', 'auditors'], ['professional_category', 'professional_categories']])
      for (const v of data[key] || []) h.run('INSERT OR IGNORE INTO lookup_values(kind,value) VALUES(?,?)', kind, v);
  });
}

async function createApp(opts = {}) {
  const root = opts.root || path.join(__dirname, '..');
  const dbPath = opts.dbPath || process.env.DB_PATH || path.join(root, 'data', 'audit_med.db');
  const uploadsDir = opts.uploadsDir || process.env.UPLOADS_DIR || path.join(root, 'uploads');
  const backupsDir = opts.backupsDir || process.env.BACKUPS_DIR || path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const existed = fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;
  const h = openDb(dbPath);
  const startup = { backup: null, migrations: [] };

  // 1) Backup antes de qualquer alteração.
  if (existed && opts.backup !== false) {
    const pend = pendingMigrations(h);
    startup.backup = backupDb(h, backupsDir, { label: pend.length ? 'antes-atualizacao' : '' });
  }
  // 2) Migrações versionadas.
  const m = await migrate(h, { uploadsDir, parsePDF });
  startup.migrations = m.applied;
  if (m.applied.length) {
    const report = [`Lumen NC Zero ${pkg.version} — atualização do banco em ${new Date().toISOString()}`, `Backup prévio: ${startup.backup || '(banco novo)'}`, ''];
    for (const a of m.applied) { report.push(`Migração ${a.id}: ${a.name}`); for (const f of a.fixes) report.push('  - ' + f); }
    fs.mkdirSync(backupsDir, { recursive: true });
    const rp = path.join(backupsDir, `relatorio_atualizacao_${Date.now()}.txt`);
    fs.writeFileSync(rp, report.join('\n'), 'utf8');
    startup.report = rp;
  }
  // 3) Cadastros iniciais e situação das contas.
  seed(h, [opts.seedPath, path.join(path.dirname(dbPath), 'seed_data.json'), path.join(root, 'seed', 'seed_data.json')]);
  classifySectors(h);
  require('./util').typeGroups(h);
  const d = makeDomain(h);
  d.recomputeAll();

  const settings = () => {
    const o = Object.fromEntries(h.all('SELECT key,value FROM app_settings').map((x) => [x.key, x.value]));
    // 2.5: os feriados vêm do cadastro (tabela holidays, só os ativos); o texto antigo continua valendo se alguém ainda o usar.
    let days = [];
    try { days = h.all('SELECT day FROM holidays WHERE active=1 ORDER BY day').map((x) => x.day); } catch (_) { /* banco antes da migração 19 */ }
    o.holidays = [...new Set([...String(o.holidays || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean), ...days])].join(', ');
    return o;
  };
  const err = (res, status, msg) => res.status(status).json({ error: msg });
  // Anexos: somente PDF e imagens (PNG/JPG), conferindo a extensão e o conteúdo do arquivo.
  const saveUpload = (b64, name, prefix) => {
    const buf = Buffer.from(String(b64), 'base64');
    const ext = path.extname(String(name || '')).toLowerCase();
    const kind = buf.slice(0, 4).toString('latin1') === '%PDF' ? '.pdf'
      : buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? '.png'
      : buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? '.jpg' : null;
    const allowed = { '.pdf': '.pdf', '.png': '.png', '.jpg': '.jpg', '.jpeg': '.jpg' };
    if (!kind || allowed[ext] !== kind) throw new Error('Anexo não aceito: envie um arquivo PDF, PNG ou JPG.');
    if (buf.length > 20 * 1024 * 1024) throw new Error('Anexo muito grande (limite de 20 MB).');
    const file = `${prefix}_${crypto.randomBytes(10).toString('hex')}${kind}`;
    fs.writeFileSync(path.join(uploadsDir, file), buf);
    return file;
  };
  const meta = () => ({
    version: pkg.version,
    migrations: h.all('SELECT id,name,applied_at FROM schema_migrations ORDER BY id'),
    last_backup: startup.backup ? path.basename(startup.backup) : null,
  });

  const auth = makeAuth(h, settings);
  const app = express();
  app.disable('x-powered-by');
  // 2.0: atrás do Nginx (HTTPS no proxy): respeita X-Forwarded-For e X-Forwarded-Proto.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // Cabeçalhos de segurança. O HSTS e o TLS ficam no Nginx.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'");
    next();
  });
  // Monitoramento: 200 quando o processo e o banco respondem (sem login, sem dados).
  app.get('/health', (req, res) => {
    try { h.get('SELECT 1 ok'); res.json({ status: 'ok', version: pkg.version }); }
    catch (e) { res.status(503).json({ status: 'erro', detail: 'banco indisponível' }); }
  });
  app.use(express.json({ limit: '30mb' }));
  app.use(auth.middleware);
  // 2.6.0: ícones (Lumen e setores do Natus) mudam raramente; ficam em cache no navegador por 7 dias.
  app.use('/icons', express.static(path.join(root, 'public', 'icons'), { maxAge: '7d', immutable: false }));
  app.use(express.static(path.join(root, 'public'), { etag: false, setHeaders: (r) => r.setHeader('Cache-Control', 'no-store') }));
  const catalog = require('./catalog').makeCatalog(h);
  const ctx = { h, d, err, settings, saveUpload, uploadsDir, meta, auth, catalog };
  const admin = require('./routes/admin')(app, ctx);
  ctx.deletions = require('./routes/deletions')(app, ctx);
  require('./routes/accounts')(app, ctx);
  require('./routes/ncs')(app, ctx);
  require('./routes/imports')(app, ctx);
  require('./routes/misc')(app, ctx);
  require('./routes/education')(app, ctx);
  require('./routes/analytics')(app, ctx);
  require('./routes/auditoria')(app, ctx);
  require('./routes/gestao')(app, ctx);
  require('./routes/catalog')(app, ctx);
  app.use('/api', (req, res) => err(res, 404, 'Rota não encontrada.'));
  app.get('*', (req, res) => res.sendFile(path.join(root, 'public', 'index.html')));
  // eslint-disable-next-line no-unused-vars
  app.use((e, req, res, next) => err(res, e.status || 500, e.type === 'entity.too.large' ? 'Arquivo muito grande (limite 30 MB).' : e.message));

  // Lixeira: exclusão definitiva automática após o prazo (na inicialização e de hora em hora).
  startup.purged = admin.autoPurge();
  const timer = setInterval(() => { try { admin.autoPurge(); } catch (_) {} }, 3600000);
  timer.unref();

  return { app, h, d, startup, autoPurge: admin.autoPurge, close: () => { clearInterval(timer); h.close(); } };
}

module.exports = { createApp };
