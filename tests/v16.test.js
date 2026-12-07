'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');

async function setup() {
  const s = await boot();
  const A = s.call;
  await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
  const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '700', patient: 'MARIA TESTE' })).body.id;
  const item = async (description, unit) => (await A('POST', '/api/account-items', { account_id: acc, description, quantity: 1, billed_unit_value: unit, usage_sector: 'UTI 1' })).body.id;
  const nc = (extra) => ({ account_id: acc, reason: 'AUSÊNCIA DE CHECAGEM', description: 'sem checagem', sector: 'UTI 1', professional: 'Enf. Joana Prado', professional_category: 'Enfermagem', ...extra });
  return { s, A, acc, item, nc };
}

test('1.6: categoria do profissional obrigatória e gravada', async () => {
  const { s, A, item, nc } = await setup();
  try {
    const it = await item('A', 10);
    assert.equal((await A('POST', '/api/ncs', nc({ account_item_id: it, professional_category: '' }))).status, 400);
    assert.equal((await A('POST', '/api/ncs', nc({ account_item_id: it, professional_category: 'Dentista' }))).status, 400);
    const id = (await A('POST', '/api/ncs', nc({ account_item_id: it, professional_category: 'Médico', professional: 'Dr. Rui Matos' }))).body.id;
    const n = (await A('GET', `/api/ncs/${id}`)).body;
    assert.equal(n.professional_category, 'Médico'); assert.equal(n.professional, 'Dr. Rui Matos'); assert.equal(n.created_by, 'Ana Admin');
  } finally { s.stop(); }
});

test('1.6: limite e mínimo de caracteres configuráveis, anexo opcional, validação sem observação', async () => {
  const { s, A, item, nc } = await setup();
  try {
    const a = (await A('POST', '/api/ncs', nc({ account_item_id: await item('A', 120) }))).body.id;
    const b = (await A('POST', '/api/ncs', nc({ account_item_id: await item('B', 300) }))).body.id;
    assert.equal((await A('POST', '/api/ncs/forward-many', { ids: [a, b, 9999] })).body.forwarded, 2);
    assert.equal((await A('GET', `/api/ncs/${a}`)).body.needs_justification, 0);
    // Limite passa para R$ 100 e mínimo para 20 caracteres
    assert.equal((await A('PUT', '/api/settings', { justification_value: '100,00', justification_min_chars: 20 })).status, 200);
    assert.equal((await A('GET', '/api/settings')).body.justification_value, '100.00');
    assert.equal((await A('GET', `/api/ncs/${a}`)).body.needs_justification, 1, 'vale na hora para NC aberta');
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: a, response: 'curta demais' })).status, 400);
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: a, response: '   lançado na conta    em 12/11   ' })).status, 200, '20+ caracteres sem anexo');
    assert.equal((await A('GET', `/api/ncs/${a}`)).body.treatments.at(-1).response, 'lançado na conta em 12/11');
    assert.equal((await A('PUT', '/api/settings', { justification_min_chars: -1 })).status, 400);
    assert.equal((await A('PUT', '/api/settings', { justification_value: 'abc' })).status, 400);
    assert.ok((await A('GET', '/api/events')).body.some((e) => e.action === 'Configurações alteradas' && /Valor que exige justificativa: 150 → 100.00/.test(e.details)));
    assert.equal((await A('POST', '/api/ncs/reaudit', { nc_id: a, approved: true })).status, 200);
    assert.equal((await A('GET', `/api/ncs/${a}`)).body.status, 'Resolvida');
  } finally { s.stop(); }
});

test('1.6: item não cobrado gera item e NC juntos; concluir conta exige decidir itens fora do PDF', async () => {
  const { s, A, acc, item, nc } = await setup();
  try {
    const pend = await item('DIPIRONA', 5);
    assert.equal((await A('POST', '/api/ncs/missing-item', { account_id: acc, item: { description: 'CURATIVO', quantity: 2, billed_unit_value: 38.9 }, nc: nc({ professional_category: '' }) })).status, 400, 'NC inválida não cria item');
    let conta = (await A('GET', '/api/accounts/700')).body;
    assert.equal(conta.items.length, 1, 'nada foi criado');
    const r = (await A('POST', '/api/ncs/missing-item', { account_id: acc, item: { description: 'CURATIVO', quantity: 2, billed_unit_value: 38.9, usage_sector: 'UTI 1' }, nc: nc(), forward: true })).body;
    assert.ok(r.item_id && r.nc_id); assert.equal(r.forwarded, true);
    const n = (await A('GET', `/api/ncs/${r.nc_id}`)).body;
    assert.equal(n.occurrence_type, 'cobranca_ausente'); assert.equal(n.status, 'Encaminhada'); assert.equal(n.potential_value, 77.8);
    let q = (await A('GET', '/api/queues')).body;
    assert.equal(q.flow_audit, 1); assert.equal(q.flow_correction, 1); assert.equal(q.flow_forward, 0);
    // item fora do último PDF bloqueia a conclusão
    s.h.run('UPDATE account_items SET missing_in_last_pdf=1 WHERE id=?', pend);
    const blocked = await A('POST', `/api/accounts/${acc}/conclude`, {});
    assert.equal(blocked.status, 400); assert.match(blocked.body.error, /último PDF/);
    await A('POST', `/api/account-items/${pend}/missing`, { action: 'keep' });
    assert.equal((await A('POST', `/api/accounts/${acc}/conclude`, {})).body.checked, 1);
    conta = (await A('GET', '/api/accounts/700')).body;
    assert.equal(conta.account.items_pending, 0);
    assert.ok(conta.events.some((e) => e.action === 'Auditoria da conta concluída'));
    q = (await A('GET', '/api/queues')).body;
    assert.equal(q.flow_audit, 0);
    assert.equal((await A('POST', `/api/accounts/${acc}/conclude`, {})).status, 400, 'nada pendente');
  } finally { s.stop(); }
});

test('1.6: migração 9 leva filtros salvos para as novas listas', async () => {
  const { s, A } = await setup();
  try {
    const uid = s.h.get('SELECT id FROM users LIMIT 1').id;
    const ins = (scope, name, q) => s.h.run("INSERT INTO saved_filters(user_id,scope,name,query,created_at) VALUES(?,?,?,?,'2026-11-01 10:00:00')", uid, scope, name, JSON.stringify(q));
    ins('ncs', 'NCs UTI', { sector: 'UTI 1' }); ins('items', 'Itens UTI', { usage_sector: 'UTI 1', group: 'Materiais' }); ins('items', 'Só grupo', { group: 'Materiais' });
    s.h.run('DELETE FROM schema_migrations WHERE id=9');
    const { migrate } = require('../src/migrations');
    const out = await migrate(s.h);
    assert.equal(out.applied[0].id, 9);
    const f = (await A('GET', '/api/filters')).body;
    assert.deepEqual(f.map((x) => [x.scope, x.name]).sort(), [['accounts', 'Itens UTI'], ['flow', 'NCs UTI']]);
    assert.deepEqual(f.find((x) => x.name === 'Itens UTI').query, { usage_sector: 'UTI 1' });
    assert.ok(out.applied[0].fixes.some((x) => /Só grupo/.test(x)));
  } finally { s.stop(); }
});

test('1.6.1: novas categorias, "Outro" exige descrição e soma em Outro nos indicadores', async () => {
  const { s, A, item, nc } = await setup();
  try {
    assert.equal((await A('POST', '/api/ncs', nc({ account_item_id: await item('A', 10), professional_category: 'Fisioterapia' }))).status, 200);
    assert.equal((await A('POST', '/api/ncs', nc({ account_item_id: await item('B', 10), professional_category: 'Outro' }))).status, 400);
    const id = (await A('POST', '/api/ncs', nc({ account_item_id: await item('C', 10), professional_category: 'Outro', professional_category_other: ' Fonoaudiologia ' }))).body.id;
    await A('POST', '/api/ncs', nc({ account_item_id: await item('D', 10), professional_category: 'Outro', professional_category_other: 'Serviço social' }));
    const n = (await A('GET', `/api/ncs/${id}`)).body;
    assert.equal(n.professional_category, 'Outro'); assert.equal(n.professional_category_other, 'Fonoaudiologia');
    const cat = (await A('GET', '/api/analytics')).body.byCategory;
    assert.equal(cat.find((c) => c.label === 'Outro').qty, 2);
    assert.equal(cat.find((c) => c.label === 'Fisioterapia').qty, 1);
  } finally { s.stop(); }
});

test('1.6.1: tela de versão anterior não consegue gravar (pede para recarregar)', async () => {
  const { s, acc } = await setup();
  try {
    const raw = async (headers) => fetch(s.base + '/api/accounts/' + acc + '/conclude', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Audit-Med': '1', ...headers }, body: '{}' });
    let r = await raw({});
    assert.equal(r.status, 409); assert.equal((await r.json()).reason, 'versao');
    r = await raw({ 'X-App-Version': '1.6.0' });
    assert.equal(r.status, 409);
    r = await raw({ 'X-App-Version': require('../package.json').version });
    assert.notEqual(r.status, 409);
  } finally { s.stop(); }
});
