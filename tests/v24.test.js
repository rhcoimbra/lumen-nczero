'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');
const { num, timeOf } = require('../src/import/csv');
const { guessMatMed } = require('../src/import/spdata');

const PDF = process.env.AUDIT_PDF_SPDATA || '/tmp/testpdfs/rn29771.pdf';
const CSV = process.env.AUDIT_CSV || '/tmp/testpdfs/rn29771.csv';
const has = fs.existsSync(PDF) && fs.existsSync(CSV);
const b64 = (f) => fs.readFileSync(f).toString('base64');
const ALL = ['Materiais', 'OPME', 'Medicamentos', 'Honorários', 'Diárias e Taxas', 'Pacotes', 'Exames', 'Nutrição Clínica', 'Outros'];

test('2.4: números, horas e regra de material × medicamento', () => {
  assert.equal(num('02.00'), 2); assert.equal(num('1020.95'), 1020.95); assert.equal(num('1.020,95'), 1020.95); assert.equal(num('2,5'), 2.5);
  assert.equal(timeOf('0807'), '08:07'); assert.equal(timeOf('8:07'), '08:07');
  assert.equal(guessMatMed({ description: 'CAPTOPRIL 25MG' }), 'Medicamentos');
  assert.equal(guessMatMed({ description: 'AGUA PARA INJEÇAO 10ML' }), 'Medicamentos');
  assert.equal(guessMatMed({ description: 'SERINGA DESC ESTERIL 20ML S/AG LUER LOCK' }), 'Materiais');
  assert.equal(guessMatMed({ description: 'CAVILON SPRAY 28ML' }), 'Materiais');
  assert.equal(guessMatMed({ description: 'LUVA', type_hint: 'MED' }), 'Medicamentos', 'a coluna de tipo, quando vem, manda');
});

test('2.4: novo PDF S.P.Data e CSV da consulta atualizam a mesma conta sem duplicar', { skip: !has && 'arquivos de teste ausentes' }, async () => {
  const s = await boot();
  try {
    const A = s.call;
    const pv = (await A('POST', '/api/import/pdf/preview', { file_base64: b64(PDF) })).body;
    assert.equal(pv.format, 'spdata'); assert.equal(pv.items_count, 61);
    assert.equal(pv.metadata.attendance, '29771'); assert.equal(pv.metadata.total_billed, 3269.39);
    assert.equal(pv.metadata.admission_date, '2026-10-20'); assert.equal(pv.metadata.discharge_date, '2026-10-24');
    assert.equal(pv.checks[0].ok, true);
    const types = Object.fromEntries(pv.types.map((t) => [t.type, t.items]));
    assert.deepEqual(types, { Materiais: 36, Medicamentos: 12, Honorários: 1, 'Diárias e Taxas': 1, Exames: 11 });
    const r = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(PDF), modality: 'Conta aberta', types: ALL })).body;
    assert.equal(r.items_imported, 61);
    let acc = (await A('GET', '/api/accounts/29771')).body;
    assert.equal(acc.account.total_billed, 3269.39);
    assert.ok(acc.items.every((i) => i.item_date && i.item_time));
    // CSV do mesmo atendimento: nada novo.
    const cv = (await A('POST', '/api/import/pdf/preview', { file_base64: b64(CSV) })).body;
    assert.equal(cv.format, 'csv'); assert.equal(cv.mode, 'update'); assert.equal(cv.new_items.length, 0); assert.equal(cv.missing_items.length, 0);
    assert.ok(cv.notes.some((n) => /VALOR_TOTAL/.test(n)));
    const u = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(CSV), types: ALL })).body;
    assert.equal(u.new_items, 0); assert.equal(u.missing, 0);
    acc = (await A('GET', '/api/accounts/29771')).body;
    assert.equal(acc.items.length, 61);
    // Correção material → medicamento fica guardada pelo código.
    const cav = acc.items.find((i) => i.code === '281');
    assert.match(cav.group_name, /MATERIAL HOSPITALAR$/);
    const m = (await A('POST', `/api/account-items/${cav.id}/matmed`, { type: 'Medicamentos' })).body;
    assert.equal(m.changed, 1);
    acc = (await A('GET', '/api/accounts/29771')).body;
    assert.equal(acc.items.find((i) => i.code === '281').product_type, 'Medicamentos');
    const again = (await A('POST', '/api/import/pdf/preview', { file_base64: b64(PDF) })).body;
    assert.equal(again.new_items.length, 0, 'trocar o tipo não duplica na reimportação');
    assert.equal(again.preview.find((i) => i.code === '281').type, 'Medicamentos');
  } finally { s.stop(); }
});

test('2.4: CSV como conta nova: alta vazia = internado, acentos do Windows', { skip: !has && 'arquivos de teste ausentes' }, async () => {
  const s = await boot();
  try {
    const A = s.call;
    const r = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(CSV), modality: 'Conta aberta', types: ALL })).body;
    assert.equal(r.items_imported, 61);
    const acc = (await A('GET', '/api/accounts/29771')).body;
    assert.equal(acc.account.discharge_date, ''); assert.equal(acc.account.source, 'csv');
    assert.ok(acc.items.some((i) => i.description === 'AGUA PARA INJEÇAO 10ML'));
    assert.equal(acc.items.filter((i) => i.product_type === 'Medicamentos').length, 12);
    // Depois o PDF (com alta): mesmos itens, alta preenchida.
    const u = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64(PDF), types: ALL })).body;
    assert.equal(u.new_items, 0);
    assert.equal((await A('GET', '/api/accounts/29771')).body.account.discharge_date, '2026-10-24');
    // CSV com dois atendimentos é recusado com mensagem clara.
    const two = Buffer.from('ID_ATENDIMENTO;NOME_PACIENTE;CODIGO;DESCRICAO_ITEM;QUANTIDADE;VALOR_UNITARIO\n1;A;1;X;1;1\n2;B;1;X;1;1\n').toString('base64');
    const e = await A('POST', '/api/import/pdf/preview', { file_base64: two });
    assert.equal(e.status, 400); assert.match(e.body.error, /2 atendimentos/);
  } finally { s.stop(); }
});
