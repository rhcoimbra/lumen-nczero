'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');

async function setup() {
  const s = await boot();
  const A = s.call;
  await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
  const login = async (username, password = 'Provisoria1') => {
    const c = s.client();
    await c('POST', '/api/auth/login', { username, password });
    await c('POST', '/api/auth/change-password', { current_password: password, new_password: 'NovaSenha9' });
    return c;
  };
  return { s, A, login };
}

test('modalidade da conta, filtros da lista de contas e profissional obrigatório', async () => {
  const { s, A } = await setup();
  try {
    assert.equal((await A('POST', '/api/accounts', { attendance: '1', patient: 'P' })).status, 400, 'modalidade obrigatória');
    const a1 = (await A('POST', '/api/accounts', { modality: 'Pacote', attendance: '1', patient: 'ANA', insurer: 'UNIMED', admission_date: '01/11/2026' })).body.id;
    const a2 = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '2', patient: 'BIA', insurer: 'BRADESCO', admission_date: '2026-11-10', discharge_date: '2026-11-12' })).body.id;
    assert.equal((await A('GET', '/api/accounts/1')).body.account.admission_date, '2026-11-01', 'data normalizada');
    const ids = async (qs) => (await A('GET', '/api/accounts?' + qs)).body.map((a) => a.attendance).sort();
    assert.deepEqual(await ids('modality=Pacote'), ['1']);
    assert.deepEqual(await ids('date_field=admission&from=2026-11-05'), ['2']);
    assert.deepEqual(await ids('date_field=admission&from=01/11/2026&to=05/11/2026'), ['1']);
    assert.deepEqual(await ids('date_field=import&from=2026-01-01'), ['1', '2']);
    assert.deepEqual(await ids('stay=internado'), ['1']);
    assert.deepEqual(await ids('stay=alta'), ['2']);
    assert.deepEqual(await ids('insurer=BRADESCO'), ['2']);
    await A('PUT', `/api/accounts/${a2}`, { modality: 'Pacote' });
    assert.deepEqual(await ids('modality=Pacote'), ['1', '2']);
    const it = (await A('POST', '/api/account-items', { account_id: a1, description: 'LUVA', quantity: 1, billed_unit_value: 10, usage_sector: 'UTI 1' })).body.id;
    assert.deepEqual(await ids('usage_sector=UTI%201'), ['1']);
    // Profissional obrigatório; nome novo entra no cadastro; "Não identificado" é aceito e não entra
    const nc = { account_id: a1, account_item_id: it, reason: 'R', description: 'd', sector: 'UTI 1', professional_category: 'Médico' };
    assert.equal((await A('POST', '/api/ncs', nc)).status, 400);
    assert.equal((await A('POST', '/api/ncs', { ...nc, professional_category: 'Enfermagem', professional: 'Enf. Joana Prado' })).status, 200);
    assert.equal((await A('POST', '/api/ncs', { ...nc, professional_category: 'Enfermagem', professional: 'Não identificado' })).status, 200);
    const lists = (await A('GET', '/api/lists')).body;
    assert.ok(lists.professional.includes('Enf. Joana Prado'));
    assert.ok(!lists.professional.includes('Não identificado'));
    assert.deepEqual(await ids('auditor=Ana%20Admin'), ['1'], 'filtro por quem lançou a NC');
    assert.ok((await A('GET', '/api/accounts-facets')).body.auditor.includes('Ana Admin'));
  } finally { s.stop(); }
});

test('encaminhar todas, finalizar auditoria do dia por filtro e checado pela assistência (regra R$ 150)', async () => {
  const { s, A } = await setup();
  try {
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '10', patient: 'P' })).body.id;
    const add = async (d, sector, v = 10) => (await A('POST', '/api/account-items', { account_id: acc, description: d, quantity: 1, billed_unit_value: v, usage_sector: sector })).body.id;
    const uti1 = await add('A', 'UTI'), uti2 = await add('B', 'UTI'), uti3 = await add('C', 'UTI', 300), int1 = await add('D', 'INTERNACAO');
    const n1 = (await A('POST', '/api/ncs', { account_id: acc, account_item_id: uti3, reason: 'R', description: 'd', sector: 'UTI', professional_category: 'Enfermagem', professional: 'X', billed_value: 300, potential_value: 300 })).body.id;
    const n2 = (await A('POST', '/api/ncs', { account_id: acc, account_item_id: int1, reason: 'R', description: 'd', sector: 'INTERNACAO', professional_category: 'Enfermagem', professional: 'X' })).body.id;
    assert.equal((await A('GET', '/api/accounts/10')).body.account.nc_unsent, 2);
    // Finalizar só o filtro UTI: 2 itens sem NC viram checados; o item com NC e o da internação ficam como estão
    let p = (await A('POST', '/api/audit/finalize', { preview: true, filters: { attendance: '10', usage_sector: 'UTI' } })).body;
    assert.equal(p.count, 2); assert.equal(p.skipped, 1);
    assert.equal((await A('POST', '/api/audit/finalize', { filters: { attendance: '10', usage_sector: 'UTI' } })).body.checked, 2);
    let acct = (await A('GET', '/api/accounts/10')).body;
    const st = (id) => acct.items.find((i) => i.id === id).item_status;
    assert.equal(st(uti1), 'Auditado sem NC'); assert.equal(st(uti2), 'Auditado sem NC'); assert.equal(st(int1), 'Auditado com NC');
    assert.ok(acct.events.some((e) => e.action === 'Auditoria do dia finalizada'));
    assert.equal((await A('POST', '/api/audit/finalize', { filters: { attendance: '10' } })).status, 400, 'nada mais a finalizar');
    // Encaminhar todas
    assert.equal((await A('POST', '/api/ncs/forward-all', { account_id: acc })).body.forwarded, 2);
    // 1.6: acima do valor configurado o setor justifica com o mínimo de caracteres; anexo opcional; validação sem observação
    const longTxt = 'Checagem registrada na folha de enfermagem de 10/11 às 22h.';
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n1 })).status, 400, 'sem justificativa');
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n1, response: 'ok, corrigido' })).status, 400, 'justificativa curta');
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n1, response: longTxt })).status, 200, 'sem anexo, com justificativa');
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n2 })).status, 200, 'até o valor: envio direto');
    const t2 = (await A('GET', `/api/ncs/${n2}`)).body;
    assert.equal(t2.treatments.at(-1).response, 'Corrigido pelo setor');
    assert.equal(t2.needs_justification, 0);
    assert.equal((await A('GET', `/api/ncs/${n1}`)).body.needs_justification, 1);
    assert.equal((await A('POST', '/api/ncs/reaudit', { nc_id: n1, approved: true })).status, 200, 'validação sem observação');
    assert.equal((await A('POST', '/api/ncs/reaudit', { nc_id: n2, approved: true })).status, 200, 'até R$ 150 sem observação');
    const ev = (await A('GET', `/api/ncs/${n1}`)).body.events;
    assert.ok(ev.some((e) => e.action === 'Validada pela auditoria (solucionada)'));
  } finally { s.stop(); }
});

test('exclusão de NC: solicitação, autorização, registro arquivado e regra das NCs encerradas', async () => {
  const { s, A, login } = await setup();
  try {
    await A('POST', '/api/users', { full_name: 'Bruno Auditor', username: 'bruno.auditor', profile: 'Auditor', password: 'Provisoria1' });
    await A('POST', '/api/users', { full_name: 'Gil Gestor', username: 'gil.gestor', profile: 'Gestor', password: 'Provisoria1' });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '20', patient: 'P' })).body.id;
    const it = (await A('POST', '/api/account-items', { account_id: acc, description: 'A', quantity: 1, billed_unit_value: 10 })).body.id;
    const b = await login('bruno.auditor');
    const nc = (await b('POST', '/api/ncs', { account_id: acc, account_item_id: it, reason: 'R', description: 'd', sector: 'UTI', professional_category: 'Enfermagem', professional: 'X' })).body.id;
    // Auditor sem permissão de excluir: vira solicitação
    let r = await b('POST', '/api/deletions', { kind: 'nc', id: nc, reason: 'lançada no item errado' });
    assert.equal(r.body.requested, true);
    assert.equal((await b('POST', '/api/deletions', { kind: 'nc', id: nc, reason: 'de novo' })).status, 400, 'uma solicitação pendente por vez');
    assert.equal((await b('GET', '/api/deletions')).status, 403, 'auditor não autoriza');
    assert.equal((await A('GET', `/api/ncs/${nc}`)).body.pending_deletion.requested_by, 'Bruno Auditor');
    const g = await login('gil.gestor');
    const reqs = (await g('GET', '/api/deletions')).body.requests;
    assert.equal(reqs.length, 1);
    assert.equal((await g('POST', `/api/deletions/${reqs[0].id}/decide`, { approve: false })).status, 400, 'recusa exige motivo');
    assert.equal((await g('POST', `/api/deletions/${reqs[0].id}/decide`, { approve: true, note: 'ok' })).status, 200);
    assert.equal((await A('GET', `/api/ncs/${nc}`)).status, 404);
    const acct = (await A('GET', '/api/accounts/20')).body;
    assert.equal(acct.items[0].item_status, 'Não auditado', 'item volta a pendente');
    const arch = (await A('GET', '/api/deletions')).body.archive;
    assert.equal(arch[0].requested_by, 'Bruno Auditor'); assert.equal(arch[0].approved_by, 'Gil Gestor');
    assert.equal((await A('GET', '/api/dashboard')).body.nc_total, 0, 'some dos indicadores');
    // NC encerrada: gestor não autoriza, administrador sim
    const nc2 = (await A('POST', '/api/ncs', { account_id: acc, account_item_id: it, reason: 'R', description: 'd', sector: 'UTI', professional_category: 'Enfermagem', professional: 'X' })).body.id;
    await A('POST', '/api/ncs/forward', { nc_id: nc2 });
    await A('POST', '/api/ncs/glosa', { nc_id: nc2, note: 'setor não corrigiu' });
    await b('POST', '/api/deletions', { kind: 'nc', id: nc2, reason: 'glosa indevida' });
    const rq2 = (await A('GET', '/api/deletions')).body.requests.find((x) => x.status === 'Pendente');
    assert.equal(rq2.admin_only, true);
    assert.equal((await g('POST', `/api/deletions/${rq2.id}/decide`, { approve: true })).status, 403);
    assert.equal((await A('POST', `/api/deletions/${rq2.id}/decide`, { approve: true })).status, 200);
    // Administrador (com permissão de excluir) exclui direto
    const nc3 = (await A('POST', '/api/ncs', { account_id: acc, account_item_id: it, reason: 'R', description: 'd', sector: 'UTI', professional_category: 'Enfermagem', professional: 'X' })).body.id;
    assert.equal((await A('POST', '/api/deletions', { kind: 'nc', id: nc3, reason: 'duplicada' })).body.deleted, true);
  } finally { s.stop(); }
});

test('1.5: NC com gravidade e local no prontuário, áreas dos setores e caixa dos setores', async () => {
  const { s, A, login } = await setup();
  try {
    const sectors = (await A('GET', '/api/sectors')).body;
    const area = (name) => sectors.find((x) => x.name === name)?.area;
    assert.equal(area('FARMÁCIA') || area('FARMACIA'), 'Apoio');
    assert.ok(sectors.some((x) => x.area === 'Assistência'));
    assert.equal((await A('POST', '/api/sectors', { name: 'SETOR TESTE NEO', area: 'Assistência' })).status, 200);
    assert.equal((await A('POST', '/api/sectors', { name: 'SETOR TESTE NEO', area: 'Apoio' })).status, 409);
    const uti = (await A('GET', '/api/sectors')).body.find((x) => x.name === 'SETOR TESTE NEO');
    assert.equal((await A('PUT', `/api/sectors/${uti.id}`, { area: 'Apoio' })).status, 200);
    assert.equal((await A('PUT', `/api/sectors/${uti.id}`, { area: 'Outro' })).status, 400);
    await A('PUT', `/api/sectors/${uti.id}`, { area: 'Assistência' });
    await A('POST', '/api/users', { full_name: 'Nina Neo', username: 'nina.neo', profile: 'Setor', password: 'Provisoria1', sectors: ['SETOR TESTE NEO'] });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '40', patient: 'P' })).body.id;
    const it = (await A('POST', '/api/account-items', { account_id: acc, description: 'A', quantity: 1, billed_unit_value: 10 })).body.id;
    const base = { account_id: acc, account_item_id: it, reason: 'CHECAGEM AUSENTE', description: 'sem checagem', sector: 'SETOR TESTE NEO', professional_category: 'Enfermagem', professional: 'Enf. X' };
    assert.equal((await A('POST', '/api/ncs', { ...base, severity: 'Grave' })).status, 400);
    const nc = (await A('POST', '/api/ncs', { ...base, severity: 'Alta', record_location: 'Folha de checagem 10/11' })).body.id;
    let n = (await A('GET', `/api/ncs/${nc}`)).body;
    assert.equal(n.severity, 'Alta'); assert.equal(n.record_location, 'Folha de checagem 10/11'); assert.equal(n.area, 'Assistência'); assert.equal(n.created_by, 'Ana Admin');
    const nina = await login('nina.neo');
    assert.equal((await nina('GET', '/api/queues')).body.inbox_setor, 0, 'antes de encaminhar o setor não vê');
    await A('POST', '/api/ncs/forward', { nc_id: nc });
    const q = (await nina('GET', '/api/queues')).body;
    assert.equal(q.inbox_setor, 1); assert.equal(q.inbox_validation, 0);
    // 1.5.1: o setor não vê valores, mas sabe se precisa justificar
    const seen = (await nina('GET', '/api/ncs')).body.find((x) => x.id === nc);
    assert.equal(seen.potential_value, null); assert.equal(seen.needs_justification, 0);
    // NC acima de R$ 150 de outro setor: o setor não pode enviar
    const big = (await A('POST', '/api/ncs', { ...base, sector: 'UTI 1', billed_value: 500, potential_value: 500 })).body.id;
    await A('POST', '/api/ncs/forward', { nc_id: big });
    assert.equal((await nina('POST', '/api/ncs/respond', { nc_id: big, response: 'x', attachment_base64: PNG, attachment_name: 'a.png' })).status, 403);
    assert.equal((await nina('POST', '/api/ncs/respond', { nc_id: nc })).status, 200, 'até R$ 150: um clique');
    assert.equal((await nina('GET', '/api/queues')).body.inbox_validation, 1);
    const an = (await A('GET', '/api/analytics')).body;
    assert.ok(an.byArea.some((x) => x.label === 'Assistência'));
    assert.ok(an.bySeverity.some((x) => x.label === 'Alta'));
    assert.equal((await A('GET', '/api/users')).body.permissions.some((p) => p.key.startsWith('assist')), false, 'permissões assistenciais removidas');
    assert.equal((await A('POST', '/api/filters', { scope: 'flow', name: 'Neo', query: { area: 'Assistência' } })).status, 200);
  } finally { s.stop(); }
});

test('1.5: pendências assistenciais da 1.4 são convertidas em NCs com tratativas e histórico', async () => {
  const { s, A } = await setup();
  try {
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '50', patient: 'P' })).body.id;
    const it = (await A('POST', '/api/account-items', { account_id: acc, description: 'A', quantity: 1, billed_unit_value: 10 })).body.id;
    // Simula dados gravados pela 1.4
    const t = s.h.get("SELECT id FROM assist_types WHERE name='Checagem ausente'").id;
    s.h.run("INSERT INTO assist_pendencies(account_id,account_item_id,type_id,sector,professional,severity,description,record_location,status,created_by,clock_phase,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", acc, it, t, 'UTI 1', 'Dr. Rui', 'Alta', 'faltou checagem', 'Folha 3', 'Aguardando validação', 'Ana Admin', 'auditoria', '2026-11-12 10:00:00', '2026-11-12 10:00:00');
    const pid = s.h.get('SELECT MAX(id) id FROM assist_pendencies').id;
    s.h.run("INSERT INTO assist_pendencies(account_id,type_id,sector,professional,description,status,created_by,clock_phase,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)", acc, t, 'UTI 1', 'Não identificado', 'sem item', 'Não regularizada', 'Ana Admin', 'encerrado', '2026-11-12 10:00:00', '2026-11-12 10:00:00');
    s.h.run("INSERT INTO assist_treatments(pendency_id,response,created_by,created_at) VALUES(?,?,?,?)", pid, 'checagem regularizada', 'Sara (UTI 1)', '2026-11-12 11:00:00');
    s.h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('assist',?,'Pendência assistencial registrada','x','Ana Admin','2026-11-12 10:00:00')", pid);
    s.h.run('DELETE FROM schema_migrations WHERE id=8');
    const { migrate } = require('../src/migrations');
    const r = await migrate(s.h, {});
    assert.equal(r.applied[0].id, 8);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM assist_pendencies').n, 0);
    const ncs = s.h.all("SELECT * FROM nonconformities WHERE account_id=? ORDER BY id", acc);
    assert.equal(ncs.length, 2);
    assert.equal(ncs[0].reason, 'Checagem ausente'); assert.equal(ncs[0].status, 'Aguardando reauditoria'); assert.equal(ncs[0].severity, 'Alta'); assert.equal(ncs[0].record_location, 'Folha 3'); assert.equal(ncs[0].potential_value, 0);
    assert.equal(ncs[1].status, 'Encerrada como glosa'); assert.equal(ncs[1].occurrence_type, 'registro');
    assert.equal(s.h.get('SELECT COUNT(*) n FROM treatments WHERE nc_id=?', ncs[0].id).n, 1);
    const ev = s.h.all("SELECT action FROM audit_events WHERE entity_type='nc' AND entity_id=?", ncs[0].id).map((e) => e.action);
    assert.ok(ev.includes('Pendência assistencial registrada')); assert.ok(ev.includes('Convertida de pendência assistencial'));
    assert.equal(s.h.get('SELECT item_status FROM account_items WHERE id=?', it).item_status, 'Auditado com NC');
  } finally { s.stop(); }
});
