'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot } = require('./helpers/boot');
const { parsePDF } = require('../src/import/pdf');
const { pdfItemKeys } = require('../src/util');

const PED = process.env.AUDIT_PDF_PED || '/tmp/testpdfs/ped.pdf';

test('2.1.1: ao atualizar, contas importadas antes da 2.1 recebem as datas relendo o PDF guardado', { skip: !fs.existsSync(PED) && 'PDF ausente' }, async () => {
  const data = fs.readFileSync(PED).toString('base64');
  const s = await boot();
  let dbFile, uploads, accId, manualId;
  try {
    const A = s.call;
    const pv = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    const r = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, modality: 'Conta aberta', types: pv.types.map((t) => t.type) })).body;
    accId = r.id;
    manualId = (await A('POST', '/api/account-items', { account_id: accId, description: 'SERINGA', quantity: 1, billed_unit_value: 1 })).body.id;
    // Volta ao estado de uma conta da 1.9: chave antiga, sem data, e migração 15 ainda não aplicada.
    const p = await parsePDF(data), legacy = pdfItemKeys(p.items, false), v2 = pdfItemKeys(p.items, true);
    for (let i = 0; i < v2.length; i++) s.h.run("UPDATE account_items SET import_key=?,item_date='',item_time='' WHERE account_id=? AND import_key=?", legacy[i], accId, v2[i]);
    s.h.run("UPDATE account_items SET item_date='',created_at='2026-11-20 13:30:00' WHERE id=?", manualId);
    s.h.run('DELETE FROM schema_migrations WHERE id=15');
    dbFile = path.join(s.dir, 'audit_med.db'); uploads = path.join(s.dir, 'uploads');
  } finally { s.stop(); }
  const old = process.env.AUDIT_USER_UPLOADS; process.env.AUDIT_USER_UPLOADS = uploads;
  const s2 = await boot(dbFile, { login: false });
  try {
    const m = s2.startup.migrations.find((x) => x.id === 15);
    assert.ok(m, 'migração 15 aplicada');
    assert.match(m.fixes[0], /Datas preenchidas: 75 item\(ns\) em 1 conta\(s\).*1 item\(ns\) manuais/);
    assert.equal(s2.h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND source='pdf' AND item_date<>'' AND import_key LIKE 'pdf2:%'", accId).n, 75);
    assert.equal(s2.h.get('SELECT item_date d FROM account_items WHERE id=?', manualId).d, '2026-11-20');
    assert.equal(s2.h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_time<>''", accId).n, 71);
    assert.equal(s2.h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_status<>'Não auditado'", accId).n, 0, 'situações não mudam');
  } finally { s2.stop(); if (old === undefined) delete process.env.AUDIT_USER_UPLOADS; else process.env.AUDIT_USER_UPLOADS = old; }
});

test('2.1.1: com a porta ocupada, o servidor avisa e não abre o banco', async () => {
  const net = require('net'), { spawnSync } = require('child_process'), os = require('os');
  const blocker = net.createServer(); await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const port = blocker.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditmed-port-'));
  try {
    const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(dir, 'audit_med.db') }, encoding: 'utf8', timeout: 20000 });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /Já existe um Lumen NC Zero .* na porta/);
    assert.equal(fs.existsSync(path.join(dir, 'audit_med.db')), false, 'banco não foi criado nem alterado');
  } finally { blocker.close(); }
});
