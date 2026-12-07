'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const { createApp } = require('../src/app');

const { boot } = require('./helpers/boot');

test('fluxo completo: conta, itens, NC, prazos, glosa e conta sempre aberta', async () => {
  const s = await boot();
  try {
    const { call } = s;
    // Cadastro e duplicidade
    let r = await call('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '000123', patient: 'PACIENTE TESTE', insurer: 'X' });
    assert.equal(r.status, 200); assert.equal(r.body.attendance, '123');
    r = await call('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '123', patient: 'OUTRO' });
    assert.equal(r.status, 409); assert.equal(r.body.existing_attendance, '123');
    // Busca aceita com e sem zeros
    assert.equal((await call('GET', '/api/accounts/000123')).status, 200);
    assert.equal((await call('GET', '/api/accounts?q=000123')).body.length, 1);
    const accId = (await call('GET', '/api/accounts/123')).body.account.id;

    // Itens com valores decimais (erro da V1.0)
    const i1 = (await call('POST', '/api/account-items', { account_id: accId, description: 'GAZE', quantity: '2', billed_unit_value: '10.50', group: 'Materiais' })).body.id;
    const i2 = (await call('POST', '/api/account-items', { account_id: accId, description: 'DIÁRIA', quantity: '1', billed_unit_value: '1.234,56', group: 'Diárias' })).body.id;
    let acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.account.total_billed, 1255.56);
    assert.equal(acc.account.audit_status, 'Aguardando auditoria');
    assert.equal((await call('GET', '/api/accounts?stage=audit')).body.length, 1);

    // Não pode marcar "com NC" sem NC
    assert.equal((await call('POST', '/api/audit/item-status', { item_id: i1, status: 'Auditado com NC' })).status, 400);
    await call('POST', '/api/audit/item-status', { item_id: i2, status: 'Auditado sem NC' });
    acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.account.audit_status, 'Em auditoria');
    assert.equal((await call('GET', '/api/accounts?stage=audit')).body.length, 1, 'conta em auditoria continua na fila "para auditar"');

    // NC com valor decimal
    r = await call('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: i1, reason: 'COBRANÇA INDEVIDA', description: 'teste', sector: 'FARMÁCIA', billed_value: '21.00', potential_value: 21 });
    const nc = r.body.id;
    let n = (await call('GET', `/api/ncs/${nc}`)).body;
    assert.equal(n.billed_value, 21); assert.equal(n.potential_value, 21);
    // Item acompanha a NC
    acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.items.find((x) => x.id === i1).item_status, 'Auditado com NC');
    assert.equal((await call('POST', '/api/audit/item-status', { item_id: i1, status: 'Auditado sem NC' })).status, 400);

    // Máquina de estados
    assert.equal((await call('POST', '/api/ncs/glosa', { nc_id: nc, note: 'x' })).status, 400, 'glosa exige encaminhamento');
    assert.equal((await call('POST', '/api/ncs/respond', { nc_id: nc, response: 'x' })).status, 400, 'resposta exige encaminhamento');
    assert.equal((await call('POST', '/api/ncs/forward', { nc_id: nc })).status, 400, 'calendário não configurado');
    await call('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
    assert.equal((await call('POST', '/api/ncs/forward', { nc_id: nc })).status, 200);
    assert.equal((await call('POST', '/api/ncs/forward', { nc_id: nc })).status, 400, 'não encaminha duas vezes');
    acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.account.audit_status, 'Em correção');
    assert.equal((await call('GET', '/api/accounts?stage=correction')).body.length, 1);
    assert.equal((await call('GET', '/api/accounts?stage=correction')).body.length, 1);

    // Resposta do setor: sai do relógio do setor (não conta como vencida)
    assert.equal((await call('POST', '/api/ncs/respond', { nc_id: nc, response: 'corrigido' })).status, 200);
    n = (await call('GET', `/api/ncs/${nc}`)).body;
    assert.equal(n.status, 'Aguardando reauditoria'); assert.equal(n.clock_phase, 'auditoria');
    assert.notEqual(n.deadline_state, 'vencido');
    assert.equal((await call('POST', '/api/ncs/reaudit', { nc_id: nc, approved: false })).status, 400, 'devolução exige motivo');
    assert.equal((await call('POST', '/api/ncs/reaudit', { nc_id: nc, approved: false, note: 'incompleto' })).status, 200);
    await call('POST', '/api/ncs/respond', { nc_id: nc, response: 'agora sim' });
    assert.equal((await call('POST', '/api/ncs/reaudit', { nc_id: nc, approved: true })).status, 200, 'até R$ 150 a observação é opcional');
    assert.equal((await call('POST', '/api/ncs/glosa', { nc_id: nc, note: 'x' })).status, 400, 'não glosa NC resolvida');

    acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.account.audit_status, 'Auditada');
    assert.equal((await call('GET', '/api/accounts?stage=completed')).body.length, 1);
    assert.equal((await call('POST', '/api/accounts/release', { account_id: accId })).status, 404, 'liberação não existe mais');

    // Conta sempre aberta: item novo entra pendente a qualquer momento
    r = await call('POST', '/api/account-items', { account_id: accId, description: 'ITEM NOVO', quantity: 1, billed_unit_value: '5,25', group: 'Materiais', usage_sector: 'UTI 1' });
    assert.equal(r.status, 200);
    acc = (await call('GET', '/api/accounts/123')).body;
    assert.equal(acc.account.total_billed, 1260.81);
    assert.equal(acc.account.audit_status, 'Em auditoria', 'situação apenas informa');
    assert.equal(acc.items.find((x) => x.description === 'ITEM NOVO').item_status, 'Não auditado');
    assert.ok(acc.events.some((e) => e.action === 'Item incluído manualmente' && e.actor === 'Ana Admin'));
  } finally { s.stop(); }
});

test('itens a auditar: filtros, opções de filtro e conferência em lote', async () => {
  const s = await boot();
  try {
    const { call } = s;
    const a1 = (await call('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '11', patient: 'MARIA', insurer: 'UNIMED' })).body.id;
    const a2 = (await call('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '22', patient: 'JOSE', insurer: 'BRADESCO' })).body.id;
    const add = async (acc, description, group, usage_sector) => (await call('POST', '/api/account-items', { account_id: acc, description, quantity: 1, billed_unit_value: 10, group, usage_sector })).body.id;
    const i1 = await add(a1, 'LUVA', 'Materiais', 'UTI 1');
    const i2 = await add(a1, 'DIPIRONA', 'Medicamentos', 'UTI 1');
    const i3 = await add(a2, 'GAZE', 'Materiais', 'EMERGENCIA');
    let r = (await call('GET', '/api/items')).body;
    assert.equal(r.total, 3);
    assert.deepEqual(r.facets.insurer, ['BRADESCO', 'UNIMED']);
    assert.ok(r.facets.usage_sector.includes('UTI 1'));
    assert.equal((await call('GET', '/api/items?group=Materiais')).body.total, 2);
    assert.equal((await call('GET', '/api/items?insurer=UNIMED&usage_sector=UTI%201')).body.total, 2);
    assert.equal((await call('GET', '/api/items?q=gaze')).body.total, 1);
    assert.equal((await call('GET', '/api/items?days=1')).body.total, 3, 'chegaram hoje');
    s.h.run("UPDATE account_items SET created_at=datetime('now','-3 days') WHERE id=?", i3);
    assert.equal((await call('GET', '/api/items?days=1')).body.total, 2);
    // NC em um item: lote ignora esse item
    await call('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: a1, account_item_id: i2, reason: 'R', description: 'd', sector: 'UTI 1' });
    r = (await call('POST', '/api/audit/items-status', { item_ids: [i1, i2, i3] })).body;
    assert.equal(r.changed, 2); assert.equal(r.skipped, 1);
    assert.equal((await call('GET', '/api/items')).body.total, 0, 'nenhum pendente');
    assert.equal((await call('GET', '/api/items?status=Auditado%20com%20NC')).body.total, 1);
    assert.equal((await call('GET', '/api/accounts/22')).body.account.audit_status, 'Auditada');
    // Filtros salvos são por usuário
    const f = await call('POST', '/api/filters', { scope: 'accounts', name: 'UTI 1 materiais', query: { usage_sector: 'UTI 1', group: 'Materiais', status: '' } });
    assert.equal(f.status, 200);
    let list = (await call('GET', '/api/filters')).body;
    assert.equal(list.length, 1); assert.deepEqual(list[0].query, { usage_sector: 'UTI 1', group: 'Materiais' });
    await call('POST', '/api/users', { full_name: 'Bia Auditora', username: 'bia.auditora', profile: 'Auditor', password: 'Provisoria1' });
    const b = s.client();
    await b('POST', '/api/auth/login', { username: 'bia.auditora', password: 'Provisoria1' });
    await b('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'NovaSenha9' });
    assert.equal((await b('GET', '/api/filters')).body.length, 0);
    assert.equal((await b('DELETE', `/api/filters/${f.body.id}`)).status, 404, 'não apaga filtro de outro usuário');
    assert.equal((await call('DELETE', `/api/filters/${f.body.id}`)).status, 200);
  } finally { s.stop(); }
});

test('importação Excel: valores decimais e reimportação sem duplicar itens', async () => {
  const s = await boot();
  try {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Atendimento', 'Paciente', 'Grupo', 'Código', 'Descrição', 'Quantidade', 'Valor unitário'],
      ['000777', 'MARIA', 'Materiais', '1', 'LUVA', 2, 12.5],
      ['777', 'MARIA', 'Materiais', '1', 'LUVA', 2, 12.5],
      ['777', 'MARIA', 'Medicamentos', '2', 'DIPIRONA', 1, '3,40'],
    ]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'P');
    const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    const prev = (await s.call('POST', '/api/import/preview', { file_base64: b64 })).body;
    let r = await s.call('POST', '/api/import/confirm', { file_base64: b64, mapping: prev.mapping, modality: 'Conta aberta' });
    assert.equal(r.body.accounts_imported, 1); assert.equal(r.body.items_imported, 3);
    let acc = (await s.call('GET', '/api/accounts/777')).body;
    assert.equal(acc.account.total_billed, 53.4);
    r = await s.call('POST', '/api/import/confirm', { file_base64: b64, mapping: prev.mapping, modality: 'Conta aberta' });
    assert.equal(r.body.items_imported, 0); assert.equal(r.body.duplicates_skipped, 3);
    acc = (await s.call('GET', '/api/accounts/777')).body;
    assert.equal(acc.items.length, 3);
  } finally { s.stop(); }
});

const USER_DB = process.env.AUDIT_USER_DB;
test('migração no banco real do usuário (cópia)', { skip: !USER_DB && 'defina AUDIT_USER_DB' }, async () => {
  const s = await boot(USER_DB);
  try {
    const accs = s.h.all('SELECT * FROM accounts ORDER BY id');
    const pdfAcc = accs.find((a) => a.source === 'pdf');
    assert.equal(pdfAcc.attendance, '28929');
    assert.equal(pdfAcc.guide_number, '2691030');
    assert.equal(pdfAcc.audit_status, 'Em correção');
    const m = accs.find((a) => a.attendance === '29966');
    assert.equal(m.total_billed, 690);
    assert.equal(m.audit_status, 'Auditada');
    assert.equal(s.h.get('SELECT billed_value v FROM nonconformities WHERE id=2').v, 42.39);
    assert.equal(s.h.get('SELECT billed_value v FROM nonconformities WHERE id=3').v, 845.2);
    assert.equal(s.h.get("SELECT COUNT(*) n FROM account_items ai WHERE EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_item_id=ai.id) AND ai.item_status<>'Auditado com NC'").n, 0);
    assert.ok(fs.readdirSync(path.join(s.dir, 'backups')).some((f) => f.includes('antes-atualizacao')));
    // Conta 29966 aparece na fila de auditadas (antes ficava invisível)
    assert.ok((await s.call('GET', '/api/accounts?stage=completed')).body.some((a) => a.attendance === '29966'));
    // Segunda inicialização não reaplica correções
    s.stop();
    const again = await createApp({ dbPath: path.join(s.dir, 'audit_med.db'), uploadsDir: path.join(s.dir, 'uploads') });
    assert.equal(again.startup.migrations.length, 0);
    again.close();
  } finally { try { s.stop(); } catch (_) {} }
});
