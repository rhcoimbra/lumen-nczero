'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');
const { parsePDF } = require('../src/import/pdf');
const { productType } = require('../src/util');

// PDFs reais de conta (não vão no pacote). Ex.: AUDIT_PDF_UTI=C:\contas\uti.pdf
const PDFS = { antigo: process.env.AUDIT_PDF, uti: process.env.AUDIT_PDF_UTI || '/tmp/testpdfs/uti.pdf', ped: process.env.AUDIT_PDF_PED || '/tmp/testpdfs/ped.pdf' };
const has = (k) => PDFS[k] && fs.existsSync(PDFS[k]);
const b64 = (k) => fs.readFileSync(PDFS[k]).toString('base64');

test('1.9: Nutrição Clínica é um tipo de produto próprio', () => {
  assert.equal(productType('MATERIAIS E MEDICAMENTOS / NUTRIÇÃO CLÍNICA'), 'Nutrição Clínica');
  assert.equal(productType('MATERIAIS E MEDICAMENTOS / Medicamentos'), 'Medicamentos');
});

for (const [k, exp] of Object.entries({ antigo: { items: 136, total: 20190.31, guide: '2691030' }, uti: { items: 448, total: 132573.23, guide: '' }, ped: { items: 75, total: 8817.36, guide: '000030219' } })) {
  test(`1.9: leitura do PDF (${k}) fecha com o total e com o subtotal de cada bloco`, { skip: !has(k) && 'PDF de exemplo ausente' }, async () => {
    const p = await parsePDF(b64(k));
    assert.equal(p.items.length, exp.items);
    assert.equal(Math.round(p.items.reduce((s, x) => s + x.line_total, 0) * 100) / 100, exp.total);
    assert.equal(p.metadata.total_billed, exp.total);
    assert.equal(p.metadata.guide_number, exp.guide, 'guia vazia não vira "Remessa:"');
    assert.ok(p.checks.length >= 5 && p.checks.every((c) => c.ok === true), 'todos os blocos conferem');
    assert.match(p.model, /Emiss/);
  });
}

test('1.9: setores de uso e grupos aprendidos na importação, padronizados e aplicados às contas', { skip: !(has('uti') && has('ped')) && 'PDFs de exemplo ausentes' }, async () => {
  const s = await boot();
  try {
    const A = s.call;
    let prev = (await A('POST', '/api/import/pdf/preview', { file_base64: b64('uti') })).body;
    assert.ok(prev.checks.every((c) => c.ok));
    assert.deepEqual(prev.catalog_new.sectors.map((x) => x.raw), ['U.T.I']);
    const nut = prev.catalog_new.groups.find((g) => /NUTRI/.test(g.name));
    assert.equal(nut.type, 'Nutrição Clínica');
    assert.ok(prev.types.some((t) => t.type === 'Nutrição Clínica'));
    const all = prev.types.map((t) => t.type);
    const r1 = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64('uti'), modality: 'Conta aberta', types: all, catalog: { sectors: { 'U.T.I': 'UTI' } } })).body;
    assert.equal(r1.items_imported, 448);
    let det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    assert.ok(Math.abs(det.account.total_billed - 132573.23) < 0.01);
    const mat = det.items.filter((i) => i.product_type === 'Materiais');
    assert.ok(mat.length && mat.every((i) => i.usage_sector === 'UTI' && i.usage_sector_raw === 'U.T.I'));
    assert.equal(det.items.find((i) => i.product_type === 'Diárias e Taxas').usage_sector, 'UTI', 'diárias com o setor ao lado do grupo');
    assert.equal(det.account.guide_number, '');
    // segunda conta: U.T.I já padronizado; setores novos aparecem para revisar
    prev = (await A('POST', '/api/import/pdf/preview', { file_base64: b64('ped') })).body;
    assert.deepEqual(prev.catalog_new.sectors.map((x) => x.raw).sort(), ['Apartamento Pediatria', 'Enfermaria', 'Pronto Socorro']);
    const r2 = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64('ped'), modality: 'Conta aberta', types: prev.types.map((t) => t.type) })).body;
    assert.equal(r2.items_imported, 75);
    let cat = (await A('GET', '/api/catalog')).body;
    assert.equal(cat.sectors.find((x) => x.raw_name === 'U.T.I').reviewed, 1);
    const ap = cat.sectors.find((x) => x.raw_name === 'Apartamento Pediatria');
    assert.equal(ap.reviewed, 0); assert.ok(ap.items > 0); assert.ok(cat.pending.sectors >= 3);
    assert.equal((await A('PUT', `/api/catalog/sectors/${ap.id}`, { standard_name: '' })).status, 400);
    assert.equal((await A('PUT', `/api/catalog/sectors/${ap.id}`, { standard_name: 'APARTAMENTO PEDIATRIA' })).status, 200);
    det = (await A('GET', '/api/accounts/' + r2.attendance)).body;
    assert.ok(det.items.filter((i) => i.usage_sector_raw === 'Apartamento Pediatria').every((i) => i.usage_sector === 'APARTAMENTO PEDIATRIA'), 'contas já importadas recebem o nome padrão');
    // grupo revisado muda o tipo nos itens
    const g = cat.groups.find((x) => /NUTRI/.test(x.name));
    assert.equal((await A('PUT', `/api/catalog/groups/${g.id}`, { product_type: 'Inexistente' })).status, 400);
    assert.equal((await A('PUT', `/api/catalog/groups/${g.id}`, { product_type: 'Medicamentos' })).status, 200);
    det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    assert.equal(det.items.filter((i) => i.product_type === 'Nutrição Clínica').length, 0);
    assert.equal((await A('POST', '/api/catalog/confirm', { kind: 'all' })).status, 200);
    cat = (await A('GET', '/api/catalog')).body;
    assert.deepEqual(cat.pending, { sectors: 0, groups: 0 });
    assert.equal((await A('GET', '/api/queues')).body.catalog_review, 0);
  } finally { s.stop(); }
});
