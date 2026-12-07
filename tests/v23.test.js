'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');
const { migrations } = require('../src/migrations');

test('2.3: perfis Gestão financeira, Gestor assistencial e Gestor administrativo', async () => {
  const s = await boot();
  try {
    const A = s.call;
    const u = (await A('GET', '/api/users')).body;
    assert.ok(u.profiles['Gestão financeira'] && u.profiles['Gestor assistencial'] && u.profiles['Gestor administrativo']);
    assert.equal(u.profiles.Gestor, undefined);
    // Nome antigo continua aceito e vira Gestão financeira.
    const g = (await A('POST', '/api/users', { full_name: 'Gil Gestor', username: 'gil.gestor', profile: 'Gestor', password: 'Provisoria1' })).body.user;
    assert.equal(g.profile, 'Gestão financeira'); assert.equal(g.custom, false);
    // Gestor de área precisa dos setores que acompanha; não corrige NC.
    assert.equal((await A('POST', '/api/users', { full_name: 'Rita Gerente', username: 'rita.gerente', profile: 'Gestor assistencial', password: 'Provisoria1' })).status, 400);
    const r = (await A('POST', '/api/users', { full_name: 'Rita Gerente', username: 'rita.gerente', profile: 'Gestor assistencial', password: 'Provisoria1', sectors: ['UTI 1'] })).body.user;
    assert.deepEqual(r.permissions, ['analytics.view', 'reports.nc']);
    assert.equal((await A('POST', '/api/users', { full_name: 'Fabio Fat', username: 'fabio.fat', profile: 'Gestor administrativo', password: 'Provisoria1', sectors: ['FATURAMENTO'] })).status, 200);
  } finally { s.stop(); }
});

test('2.3: migração 16 renomeia o perfil Gestor sem mudar permissões', () => {
  const m = migrations.find((x) => x.id === 16);
  const calls = [];
  const fake = { run: (sql) => { calls.push(sql); return { changes: 2 }; } };
  const fixes = m.up(fake);
  assert.match(calls[0], /SET profile='Gestão financeira' WHERE profile='Gestor'/);
  assert.match(fixes[0], /2 usuário/);
});

test('2.3: gestor de área vê só os setores dele, a quantidade a receber e os indicadores filtrados', async () => {
  const s = await boot();
  try {
    const A = s.call;
    await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
    await A('POST', '/api/users', { full_name: 'Rita Gerente', username: 'rita.gerente', profile: 'Gestor assistencial', password: 'Provisoria1', sectors: ['UTI 1'] });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '700', patient: 'PACIENTE C', insurer: 'X' })).body.id;
    const it = (await A('POST', '/api/account-items', { account_id: acc, description: 'GAZE', quantity: 1, billed_unit_value: '10' })).body.id;
    const it2 = (await A('POST', '/api/account-items', { account_id: acc, description: 'SORO', quantity: 1, billed_unit_value: '5' })).body.id;
    const it3 = (await A('POST', '/api/account-items', { account_id: acc, description: 'LUVA', quantity: 1, billed_unit_value: '2' })).body.id;
    await A('POST', '/api/account-items', { account_id: acc, description: 'EQUIPO', quantity: 1, billed_unit_value: '3' }); // fica pendente
    const nc = (k, item, sector) => A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'X', account_id: acc, account_item_id: item, reason: 'RASURA', description: 'd', sector, billed_value: k });
    const a1 = (await nc(10, it, 'UTI 1')).body.id;
    await nc(5, it2, 'FARMÁCIA').then((r) => A('POST', '/api/ncs/forward', { nc_id: r.body.id }));
    await nc(2, it3, 'UTI 1'); // fica "Aberta": a receber
    await A('POST', '/api/ncs/forward', { nc_id: a1 });
    const c = s.client();
    await c('POST', '/api/auth/login', { username: 'rita.gerente', password: 'Provisoria1' });
    await c('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'NovaSenha9' });
    const q = (await c('GET', '/api/queues')).body;
    assert.equal(q.flow_correction, 1); assert.equal(q.flow_incoming, 1); assert.equal(q.flow_audit_total, 1);
    assert.deepEqual(q.flow_correction_by_sector.map((x) => x.s), ['UTI 1']);
    const ncs = (await c('GET', '/api/ncs')).body;
    assert.deepEqual(ncs.map((n) => n.id), [a1], 'só a NC encaminhada da UTI 1');
    const an = (await c('GET', '/api/analytics?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(an.kpis.qty, 1); assert.equal(an.scoped, true); assert.deepEqual(an.sectors, ['UTI 1']);
    // Não corrige: responder é recusado.
    assert.equal((await c('POST', '/api/ncs/respond', { nc_id: a1, text: 'x'.repeat(60) })).status, 403);
    const adm = (await A('GET', '/api/analytics?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(adm.kpis.qty, 3); assert.equal(adm.scoped, false);
  } finally { s.stop(); }
});
