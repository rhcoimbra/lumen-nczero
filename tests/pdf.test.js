'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot } = require('./helpers/boot');

// Usa um PDF real de conta (não incluído no pacote). Ex.: AUDIT_PDF=C:\audit_med\uploads\conta_xxx.pdf
const PDF = process.env.AUDIT_PDF;
test('reimportar o PDF atualiza a conta: só itens novos entram, análises preservadas, itens fora do PDF sinalizados', { skip: !(PDF && fs.existsSync(PDF)) && 'defina AUDIT_PDF' }, async () => {
  const s = await boot();
  try {
    const { call } = s;
    const b64 = fs.readFileSync(PDF).toString('base64');
    const first = (await call('POST', '/api/import/pdf/confirm', { file_base64: b64, modality: 'Pacote' })).body;
    assert.equal(first.mode, 'create');
    const att = first.attendance;
    let acc = (await call('GET', `/api/accounts/${att}`)).body;
    const n = acc.items.length;
    // Auditor confere um item
    await call('POST', '/api/audit/item-status', { item_id: acc.items[0].id, status: 'Auditado sem NC' });
    // Mesmo PDF de novo: nada novo
    let prev = (await call('POST', '/api/import/pdf/preview', { file_base64: b64 })).body;
    assert.equal(prev.mode, 'update'); assert.equal(prev.new_items.length, 0); assert.equal(prev.missing_items.length, 0);
    // Simula: 2 lançamentos ainda não existiam na conta e 1 item da conta não vem no PDF novo
    s.h.run('DELETE FROM account_items WHERE id IN (?,?)', acc.items[n - 1].id, acc.items[n - 2].id);
    s.h.run("UPDATE account_items SET import_key='pdf:estornado' WHERE id=?", acc.items[1].id);
    prev = (await call('POST', '/api/import/pdf/preview', { file_base64: b64 })).body;
    assert.equal(prev.new_items.length, 3, '2 removidos + 1 com chave alterada'); assert.equal(prev.missing_items.length, 1);
    const r = (await call('POST', '/api/import/pdf/confirm', { file_base64: b64 })).body;
    assert.equal(r.mode, 'update'); assert.equal(r.new_items, 3); assert.equal(r.missing, 1);
    acc = (await call('GET', `/api/accounts/${att}`)).body;
    assert.equal(acc.items.find((i) => i.id === acc.items[0].id).item_status, 'Auditado sem NC', 'análise preservada');
    const miss = acc.items.find((i) => i.missing_in_last_pdf === 1);
    assert.ok(miss);
    assert.equal(acc.account.items_missing, 1);
    // Decisão do auditor: remover
    assert.equal((await call('POST', `/api/account-items/${miss.id}/missing`, { action: 'remove' })).status, 200);
    acc = (await call('GET', `/api/accounts/${att}`)).body;
    assert.equal(acc.items.length, n, '2 voltaram, 1 entrou com a chave nova e o fora do PDF foi removido');
    assert.ok(acc.events.some((e) => e.action === 'Conta atualizada por novo PDF'));
    // Na lixeira: aviso com id para restaurar
    await call('DELETE', `/api/accounts/${acc.account.id}`, { reason: 'teste da lixeira com PDF', confirm_attendance: att });
    prev = (await call('POST', '/api/import/pdf/preview', { file_base64: b64 })).body;
    assert.equal(prev.mode, 'trash'); assert.equal(prev.trash_account_id, acc.account.id);
  } finally { s.stop(); }
});
