'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');
const { parsePDF } = require('../src/import/pdf');
const { pdfItemKeys } = require('../src/util');

const PDFS = { antigo: process.env.AUDIT_PDF, uti: process.env.AUDIT_PDF_UTI || '/tmp/testpdfs/uti.pdf', ped: process.env.AUDIT_PDF_PED || '/tmp/testpdfs/ped.pdf' };
const has = (k) => PDFS[k] && fs.existsSync(PDFS[k]);
const b64 = (k) => fs.readFileSync(PDFS[k]).toString('base64');

for (const [k, exp] of Object.entries({ antigo: { days: 3, first: '2026-09-10', hours: 98 }, uti: { days: 10, first: '2026-10-27', hours: 379 }, ped: { days: 5, first: '2026-11-12', hours: 71 } })) {
  test(`2.1: data do lançamento em todos os itens do PDF (${k}), hora só em materiais e medicamentos`, { skip: !has(k) && 'PDF ausente' }, async () => {
    const p = await parsePDF(b64(k));
    assert.ok(p.items.every((i) => /^\d{4}-\d{2}-\d{2}$/.test(i.item_date)), 'todo item com data');
    const days = [...new Set(p.items.map((i) => i.item_date))].sort();
    assert.equal(days.length, exp.days); assert.equal(days[0], exp.first);
    const withTime = p.items.filter((i) => i.item_time);
    assert.equal(withTime.length, exp.hours);
    assert.ok(withTime.every((i) => /MATERIAIS E MEDICAMENTOS/.test(i.report_group) && /^\d{2}:\d{2}$/.test(i.item_time)));
    assert.ok(p.items.every((i) => i.item_date >= p.metadata.admission_date && (!p.metadata.discharge_date || i.item_date <= p.metadata.discharge_date)), 'datas dentro da internação');
  });
}

test('2.1: conta importada antes da 2.1 recebe as datas na reimportação, sem duplicar itens', { skip: !has('ped') && 'PDF ausente' }, async () => {
  const s = await boot();
  try {
    const A = s.call, data = b64('ped');
    const prev = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    const r1 = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, modality: 'Conta aberta', types: prev.types.map((t) => t.type) })).body;
    // Simula a importação da 1.9: chave antiga e sem data.
    const p = await parsePDF(data), legacy = pdfItemKeys(p.items, false), v2 = pdfItemKeys(p.items, true);
    for (let i = 0; i < v2.length; i++) s.h.run("UPDATE account_items SET import_key=?,item_date='',item_time='' WHERE account_id=? AND import_key=?", legacy[i], r1.id, v2[i]);
    assert.equal(s.h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_date=''", r1.id).n, 75);
    const pv = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    assert.equal(pv.new_items.length, 0); assert.equal(pv.missing_items.length, 0); assert.equal(pv.dates_backfill, 75);
    const r2 = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, types: pv.types.filter((t) => t.selected).map((t) => t.type) })).body;
    assert.equal(r2.new_items, 0); assert.equal(r2.dates_backfill, 75);
    assert.equal(s.h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_date<>'' AND import_key LIKE 'pdf2:%'", r1.id).n, 75);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=?', r1.id).n, 75);
    // Próxima reimportação: nada novo, nada a migrar.
    const pv2 = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    assert.equal(pv2.new_items.length, 0); assert.equal(pv2.dates_backfill, 0);
  } finally { s.stop(); }
});

test('2.1: auditar lançamentos do dia, conta completa e lançamento retroativo', { skip: !has('ped') && 'PDF ausente' }, async () => {
  const s = await boot();
  try {
    const A = s.call, data = b64('ped');
    // 1ª importação só com Medicamentos
    const r1 = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, modality: 'Conta aberta', types: ['Medicamentos'] })).body;
    let det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    const day = '2026-11-15', inDay = det.items.filter((i) => i.item_date === day);
    assert.ok(inDay.length >= 2);
    const nc = (await A('POST', '/api/ncs', { account_id: r1.id, account_item_id: inDay[0].id, reason: 'RASURA', description: 'x', sector: 'UTI 1', professional: 'Enf. Joana', professional_category: 'Enfermagem' })).body;
    assert.ok(nc.id);
    assert.equal((await A('POST', `/api/accounts/${r1.id}/days/2026-13-01/audit`)).status, 400);
    assert.equal((await A('POST', `/api/accounts/${r1.id}/days/2020-01-01/audit`)).status, 400);
    const au = (await A('POST', `/api/accounts/${r1.id}/days/${day}/audit`)).body;
    assert.equal(au.checked, inDay.length - 1, 'o item com NC segue o fluxo da NC');
    det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    const dd = det.days.find((x) => x.day === day);
    assert.ok(dd && dd.audited_by === 'Ana Admin');
    assert.ok(det.items.filter((i) => i.item_date === day && i.id !== inDay[0].id).every((i) => i.item_status === 'Auditado sem NC'));
    assert.ok(det.items.filter((i) => i.item_date !== day).every((i) => i.item_status === 'Não auditado'), 'outros dias continuam pendentes');
    assert.equal(det.account.retro_items, 0);
    // Reimportação com Materiais: itens novos no dia já auditado = retroativos
    await new Promise((r) => setTimeout(r, 1100));
    const pv = (await A('POST', '/api/import/pdf/preview', { file_base64: data })).body;
    const nd = pv.days_new.find((x) => x.day === day);
    assert.ok(nd && nd.retro === true && nd.items > 0);
    assert.ok(pv.days_new.filter((x) => x.day !== day).every((x) => x.retro === false));
    const r2 = (await A('POST', '/api/import/pdf/confirm', { file_base64: data, types: ['Medicamentos', 'Materiais'] })).body;
    assert.deepEqual(r2.retro_days, [day]);
    det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    const retroMat = det.items.filter((i) => i.item_date === day && i.product_type === 'Materiais' && i.item_status === 'Não auditado').length;
    assert.ok(retroMat > 0); assert.equal(det.account.retro_items, retroMat);
    const q = (await A('GET', '/api/accounts?stage=pending')).body.find((x) => x.id === r1.id);
    assert.equal(q.retro_items, retroMat, 'destaque na fila da etapa 1');
    // Auditar a conta completa: todos os dias registrados, sem retroativos
    const c = (await A('POST', `/api/accounts/${r1.id}/conclude`)).body;
    assert.ok(c.checked > 0);
    det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    assert.equal(det.days.length, new Set(det.items.map((i) => i.item_date)).size);
    assert.equal(det.account.retro_items, 0);
    // Item manual com data informada e padrão hoje
    const it = (await A('POST', '/api/account-items', { account_id: r1.id, description: 'SERINGA 10ML', quantity: 1, billed_unit_value: 2, item_date: '14/11/2026' })).body;
    assert.equal(s.h.get('SELECT item_date d FROM account_items WHERE id=?', it.id).d, '2026-11-14');
    assert.equal((await A('POST', '/api/account-items', { account_id: r1.id, description: 'X', quantity: 1, billed_unit_value: 1, item_date: 'ontem' })).status, 400);
    const it2 = (await A('POST', '/api/account-items', { account_id: r1.id, description: 'Y', quantity: 1, billed_unit_value: 1 })).body;
    assert.match(s.h.get('SELECT item_date d FROM account_items WHERE id=?', it2.id).d, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await A('GET', '/api/accounts/' + r1.attendance)).body.account.retro_items, 0, 'item manual da auditoria não conta como retroativo');
  } finally { s.stop(); }
});
