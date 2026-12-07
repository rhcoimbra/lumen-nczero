'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');
const { productType, PRODUCT_TYPES } = require('../src/util');

const BIG = process.env.AUDIT_PDF_BIG || '/tmp/testpdfs/sel27315.pdf';
const OK = process.env.AUDIT_PDF_OK || '/tmp/testpdfs/rn29771_ok.pdf';
const b64 = (f) => fs.readFileSync(f).toString('base64');

test('2.4.1: tipos Diárias e Taxas, Pacotes e OPME', () => {
  assert.ok(['Diárias e Taxas', 'Pacotes', 'OPME'].every((t) => PRODUCT_TYPES.includes(t)));
  assert.ok(!PRODUCT_TYPES.includes('Taxas'));
  assert.equal(productType('SERVIÇOS HOSPITALARES'), 'Diárias e Taxas');
  assert.equal(productType('DIARIAS E TAXAS'), 'Diárias e Taxas');
  assert.equal(productType('PACOTES'), 'Pacotes'); assert.equal(productType('PACOTES, DIÁRIAS E TAXAS HOSPITALARES'), 'Diárias e Taxas');
  assert.equal(productType('OPME'), 'OPME');
  assert.equal(productType('ORTESES E PROTESES'), 'OPME');
  assert.equal(productType('MATERIAL HOSPITALAR'), 'Materiais');
  assert.equal(productType('MEDICAMENTOS'), 'Medicamentos');
  assert.equal(productType('NUTRICAO CLINICA'), 'Nutrição Clínica');
});

test('2.4.1: relatório corrigido segue os títulos e título OPME é reconhecido', { skip: !(fs.existsSync(BIG) && fs.existsSync(OK)) && 'arquivos de teste ausentes' }, async () => {
  const s = await boot();
  try {
    const A = s.call;
    const ok = (await A('POST', '/api/import/pdf/preview', { file_base64: b64(OK) })).body;
    const t1 = Object.fromEntries(ok.types.map((t) => [t.type, t.items]));
    assert.deepEqual(t1, { Materiais: 35, Medicamentos: 13, Honorários: 1, 'Diárias e Taxas': 1, Exames: 11 });
    assert.ok(!(ok.hints || []).length, 'sem observação quando os títulos estão certos');
    const pv = (await A('POST', '/api/import/pdf/preview', { file_base64: b64(BIG) })).body;
    assert.equal(pv.items_count, 1782); assert.equal(pv.metadata.total_billed, 626883.93); assert.equal(pv.checks[0].ok, true);
    const t2 = Object.fromEntries(pv.types.map((t) => [t.type, t.items]));
    assert.deepEqual(t2, { Materiais: 869, OPME: 1, Medicamentos: 424, Honorários: 81, 'Diárias e Taxas': 39, Exames: 293, 'Nutrição Clínica': 75 });
    const all = PRODUCT_TYPES;
    const r = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(BIG), modality: 'Conta aberta', types: all })).body;
    assert.equal(r.items_imported, 1782);
    const again = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(BIG), modality: 'Conta aberta', types: all })).body;
    assert.ok(!again.items_imported, 'reimportar não duplica');
    const acc = (await A('GET', '/api/accounts/27315')).body;
    const opme = acc.items.filter((i) => i.product_type === 'OPME');
    assert.equal(opme.length, 1); assert.equal(opme[0].code, "8772"); assert.equal(acc.account.total_billed, 626883.93);
  } finally { s.stop(); }
});
