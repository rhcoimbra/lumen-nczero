'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');

const PED = process.env.AUDIT_PDF_PED || '/tmp/testpdfs/ped.pdf';
const has = fs.existsSync(PED);

test('2.2: Início traz a fila de hoje e a sugestão de por onde começar', { skip: !has && 'PDF ausente' }, async () => {
  const s = await boot();
  try {
    const A = s.call, data = fs.readFileSync(PED).toString('base64');
    let h = (await A('GET', '/api/home')).body;
    assert.deepEqual(h.today, { done: 0, pending: 0, pct: 100 });
    assert.equal(h.suggest, null);
    const prev = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    const r = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, modality: 'Conta aberta', types: prev.types.map((t) => t.type) })).body;
    h = (await A('GET', '/api/home')).body;
    assert.equal(h.today.pending, 1); assert.equal(h.today.done, 0); assert.equal(h.today.pct, 0);
    assert.equal(h.suggest.attendance, r.attendance); assert.equal(h.suggest.recent, true); assert.equal(h.suggest.n, 75);
    assert.equal((await A('POST', `/api/accounts/${r.id}/conclude`, {})).status, 200);
    h = (await A('GET', '/api/home')).body;
    assert.deepEqual(h.today, { done: 1, pending: 0, pct: 100 });
  } finally { s.stop(); }
});

test('2.2: indicadores comparam com o período anterior de mesmo tamanho', async () => {
  const s = await boot();
  try {
    const r = (await s.call('GET', '/api/analytics?from=2026-11-01&to=2026-11-27')).body;
    assert.equal(r.prev.from, '2026-10-05'); assert.equal(r.prev.to, '2026-10-31');
    assert.equal(r.prev.kpis.qty, 0);
    const all = (await s.call('GET', '/api/analytics')).body;
    assert.equal(all.prev, null);
  } finally { s.stop(); }
});

test('2.2: interface com o nome Lumen e as letras embutidas', () => {
  const html = fs.readFileSync(__dirname + '/../public/index.html', 'utf8');
  assert.match(html, /<title>Lumen · NC Zero<\/title>/);
  assert.ok(fs.existsSync(__dirname + '/../public/fonts/bricolage-grotesque-latin-wght-normal.woff2'));
  const js = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
  for (const k of ['data-act="audit-day"', 'data-act="conclude"', "['date', 'Por data']", 'data-act="forward-all"', 'data-act="expand-all"', 'savedFiltersHtml']) assert.ok(js.includes(k), 'função mantida: ' + k);
});
