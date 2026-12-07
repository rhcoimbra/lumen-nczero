'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');

/** Cria um cenário: admin logado, usuários de cada perfil e uma conta com NCs de dois setores. */
async function scenario() {
  const s = await boot();
  const A = s.call;
  await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
  const mk = (full_name, username, profile, extra = {}) => A('POST', '/api/users', { full_name, username, profile, password: 'Provisoria1', ...extra });
  assert.equal((await mk('Bruno Auditor', 'bruno.auditor', 'Auditor')).status, 200);
  assert.equal((await mk('Carla Setor', 'carla.setor', 'Setor', { sectors: ['UTI 1'] })).status, 200);
  assert.equal((await mk('Davi Gestor', 'davi.gestor', 'Gestor')).status, 200);
  const accId = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '500', patient: 'PACIENTE A', insurer: 'X' })).body.id;
  const it = (await A('POST', '/api/account-items', { account_id: accId, description: 'GAZE', quantity: 1, billed_unit_value: '12,30' })).body.id;
  const it2 = (await A('POST', '/api/account-items', { account_id: accId, description: 'SORO', quantity: 1, billed_unit_value: '5' })).body.id;
  const ncUti = (await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: it, reason: 'R', description: 'd', sector: 'UTI 1', billed_value: 12.3 })).body.id;
  const ncOutro = (await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: it2, reason: 'R', description: 'd', sector: 'FARMÁCIA', billed_value: 5 })).body.id;
  await A('POST', '/api/ncs/forward', { nc_id: ncUti });
  await A('POST', '/api/ncs/forward', { nc_id: ncOutro });
  await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '600', patient: 'PACIENTE B' }); // conta sem NC da UTI 1
  const login = async (username, password = 'Provisoria1') => {
    const c = s.client();
    const r = await c('POST', '/api/auth/login', { username, password });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    if (r.body.user.must_change_password) assert.equal((await c('POST', '/api/auth/change-password', { current_password: password, new_password: 'NovaSenha9' })).status, 200);
    return c;
  };
  return { s, A, accId, it, it2, ncUti, ncOutro, login };
}

test('sem login: acesso negado; primeiro administrador só uma vez; proteção contra requisição forjada', async () => {
  const s = await boot(null, { login: false });
  try {
    const anon = s.client();
    assert.equal((await anon('GET', '/api/setup/status')).body.needs_setup, true);
    assert.equal((await anon('GET', '/api/accounts')).status, 401);
    assert.equal((await anon('POST', '/api/setup/admin', { full_name: 'X', username: 'semponto', password: 'Senha1234' })).status, 400, 'exige nome.sobrenome');
    assert.equal((await anon('POST', '/api/setup/admin', { full_name: 'X', username: 'x.y', password: 'curta' })).status, 400, 'senha fraca');
    assert.equal((await anon('POST', '/api/setup/admin', { full_name: 'Ana Admin', username: 'Ana.Admin', password: 'Senha1234' })).status, 200);
    assert.equal((await anon('GET', '/api/accounts')).status, 200, 'sessão criada no primeiro acesso');
    assert.equal((await s.client()('POST', '/api/setup/admin', { full_name: 'Outro', username: 'o.utro', password: 'Senha1234' })).status, 400);
    const raw = await fetch(s.base + '/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(raw.status, 403, 'sem o cabeçalho do sistema');
  } finally { s.stop(); }
});

test('bloqueio após 5 senhas erradas', async () => {
  const s = await boot();
  try {
    const c = s.client();
    for (let i = 0; i < 4; i++) assert.equal((await c('POST', '/api/auth/login', { username: 'ana.admin', password: 'errada' })).status, 401);
    assert.equal((await c('POST', '/api/auth/login', { username: 'ana.admin', password: 'errada' })).status, 423);
    assert.equal((await c('POST', '/api/auth/login', { username: 'ana.admin', password: 'Senha1234' })).status, 423, 'continua bloqueado');
  } finally { s.stop(); }
});

test('perfil Setor: troca de senha obrigatória, vê só o seu setor, sem valores, responde só o seu setor', async () => {
  const { s, A, ncUti, ncOutro } = await scenario();
  try {
    // Ocorrência ainda não encaminhada (rascunho da auditoria) não aparece para o setor
    const id600 = s.h.get("SELECT id FROM accounts WHERE attendance='600'").id;
    const draft = (await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: id600, occurrence_type: 'cobranca_ausente', reason: 'R', description: 'rascunho', sector: 'UTI 1', potential_value: 10 })).body.id;
    const c = s.client();
    await c('POST', '/api/auth/login', { username: 'carla.setor', password: 'Provisoria1' });
    const blocked = await c('GET', '/api/accounts');
    assert.equal(blocked.status, 403); assert.equal(blocked.body.reason, 'trocar_senha');
    assert.equal((await c('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'Provisoria1' })).status, 400);
    assert.equal((await c('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'NovaSenha9' })).status, 200);
    const accs = (await c('GET', '/api/accounts')).body;
    assert.deepEqual(accs.map((a) => a.attendance), ['500'], 'só contas com pendência da UTI 1');
    assert.equal(accs[0].total_billed, null, 'valores ocultos');
    const ncs = (await c('GET', '/api/ncs')).body;
    assert.deepEqual(ncs.map((n) => n.id), [ncUti], 'sem a NC de outro setor e sem o rascunho');
    assert.equal((await c('GET', `/api/ncs/${draft}`)).status, 404);
    assert.equal(ncs[0].potential_value, null);
    assert.equal((await c('GET', `/api/ncs/${ncOutro}`)).status, 404);
    assert.equal((await c('GET', '/api/dashboard')).status, 403);
    assert.equal((await c('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '1', patient: 'x' })).status, 403);
    assert.equal((await c('POST', '/api/import/preview', { file_base64: '' })).status, 403);
    assert.equal((await c('POST', '/api/ncs/forward', { nc_id: ncUti })).status, 403);
    assert.equal((await c('POST', '/api/ncs/respond', { nc_id: ncOutro, response: 'x' })).status, 403, 'não responde por outro setor');
    const r = await c('POST', '/api/ncs/respond', { nc_id: ncUti, response: 'corrigido na prescrição' });
    assert.equal(r.status, 200);
    const nc = (await s.call('GET', `/api/ncs/${ncUti}`)).body;
    assert.match(nc.treatments[0].created_by, /Carla Setor/);
    assert.ok(nc.events.some((e) => e.actor === 'Carla Setor'));
  } finally { s.stop(); }
});

test('perfis Gestor e Auditor: somente o que a tabela permite', async () => {
  const { s, accId, it2, login } = await scenario();
  try {
    const g = await login('davi.gestor');
    assert.equal((await g('GET', '/api/dashboard')).status, 200);
    assert.equal((await g('GET', '/api/accounts')).body.length, 2);
    assert.ok((await g('GET', '/api/accounts')).body[0].total_billed !== null, 'gestor vê valores');
    assert.equal((await g('POST', '/api/audit/item-status', { item_id: it2, status: 'Auditado sem NC' })).status, 403);
    assert.equal((await g('PUT', '/api/settings', { sla_hours: 1 })).status, 403);
    const b = await login('bruno.auditor');
    assert.equal((await b('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '700', patient: 'P' })).status, 200);
    assert.equal((await b('DELETE', `/api/accounts/${accId}`, { reason: 'motivo qualquer longo', confirm_attendance: '500' })).status, 403);
    assert.equal((await b('GET', '/api/users')).status, 403);
    assert.equal((await b('GET', '/api/trash')).status, 403);
    // Histórico com o nome real
    const acc = (await s.call('GET', '/api/accounts/700')).body;
    assert.ok(acc.events.some((e) => e.actor === 'Bruno Auditor'));
  } finally { s.stop(); }
});

test('permissões por usuário, travas do administrador e desativação', async () => {
  const { s, A, accId, login } = await scenario();
  try {
    const users = (await A('GET', '/api/users')).body.users;
    const me = users.find((u) => u.username === 'ana.admin');
    const bruno = users.find((u) => u.username === 'bruno.auditor');
    assert.equal((await A('PUT', `/api/users/${me.id}`, { permissions: ['view.all'] })).status, 400, 'não retira a própria administração');
    assert.equal((await A('PUT', `/api/users/${me.id}`, { active: false })).status, 400, 'não se desativa');
    // Concede exclusão ao auditor: vira "personalizado"
    const r = await A('PUT', `/api/users/${bruno.id}`, { permissions: [...bruno.permissions, 'accounts.delete'] });
    assert.equal(r.body.user.custom, true);
    const b = await login('bruno.auditor');
    assert.equal((await b('DELETE', `/api/accounts/${accId}`, { reason: 'conta duplicada no sistema', confirm_attendance: '500' })).status, 200);
    // Desativação encerra a sessão
    await A('PUT', `/api/users/${bruno.id}`, { active: false });
    assert.equal((await b('GET', '/api/accounts')).status, 401);
    assert.equal((await s.client()('POST', '/api/auth/login', { username: 'bruno.auditor', password: 'NovaSenha9' })).status, 401);
    const evs = (await A('GET', '/api/events')).body;
    assert.ok(evs.some((e) => e.action === 'Usuário alterado' && /accounts.delete/.test(e.details)));
  } finally { s.stop(); }
});

test('sessão encerra após 60 minutos sem uso', async () => {
  const s = await boot();
  try {
    assert.equal((await s.call('GET', '/api/accounts')).status, 200);
    s.h.run("UPDATE sessions SET last_seen_at=datetime('now','-61 minutes')");
    const r = await s.call('GET', '/api/accounts');
    assert.equal(r.status, 401); assert.equal(r.body.reason, 'expirada');
  } finally { s.stop(); }
});

test('lixeira: justificativa, some das filas, restaura, exclui definitivamente e registro permanece', async () => {
  const { s, A, accId } = await scenario();
  try {
    assert.equal((await A('DELETE', `/api/accounts/${accId}`, { reason: 'curto', confirm_attendance: '500' })).status, 400);
    assert.equal((await A('DELETE', `/api/accounts/${accId}`, { reason: 'conta lançada em duplicidade', confirm_attendance: '999' })).status, 400);
    const before = (await A('GET', '/api/dashboard')).body.nc_open;
    assert.equal((await A('DELETE', `/api/accounts/${accId}`, { reason: 'conta lançada em duplicidade', confirm_attendance: '000500' })).status, 200);
    assert.equal((await A('GET', '/api/accounts/500')).status, 404);
    assert.ok(!(await A('GET', '/api/accounts')).body.some((a) => a.attendance === '500'));
    assert.equal((await A('GET', '/api/dashboard')).body.nc_open, before - 2, 'indicadores ignoram a lixeira');
    assert.equal((await A('GET', '/api/ncs')).body.length, 0);
    const dup = await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '500', patient: 'X' });
    assert.equal(dup.status, 409); assert.equal(dup.body.in_trash, true);
    let trash = (await A('GET', '/api/trash')).body;
    assert.equal(trash.accounts.length, 1); assert.equal(trash.days, 30);
    assert.equal((await A('POST', `/api/trash/${accId}/restore`)).status, 200);
    assert.equal((await A('GET', '/api/accounts/500')).status, 200);
    assert.equal((await A('GET', '/api/accounts/500')).body.items.length, 2, 'análises preservadas');
    await A('DELETE', `/api/accounts/${accId}`, { reason: 'conta lançada em duplicidade', confirm_attendance: '500' });
    assert.equal((await A('POST', `/api/trash/${accId}/purge`)).status, 200);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM accounts WHERE id=?', accId).n, 0);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM nonconformities WHERE account_id=?', accId).n, 0);
    trash = (await A('GET', '/api/trash')).body;
    assert.equal(trash.accounts.length, 0);
    assert.ok(trash.log.some((l) => l.attendance === '500' && l.restored_at), 'registro da restauração');
    assert.ok(trash.log.some((l) => l.attendance === '500' && l.purged_at && l.reason), 'registro permanente da exclusão');
    // Exclusão automática após 30 dias
    const id600 = s.h.get("SELECT id FROM accounts WHERE attendance='600'").id;
    await A('DELETE', `/api/accounts/${id600}`, { reason: 'teste de prazo da lixeira', confirm_attendance: '600' });
    s.h.run("UPDATE accounts SET deleted_at=datetime('now','-31 days') WHERE id=?", id600);
    assert.equal(s.autoPurge(), 1);
    assert.ok(s.h.get("SELECT purged_by FROM account_deletions WHERE attendance='600'").purged_by.startsWith('Sistema'));
  } finally { s.stop(); }
});

test('anexos: apenas PDF e imagens', async () => {
  const { s, A, accId, it2 } = await scenario();
  try {
    const bad = Buffer.from('<script>alert(1)</script>').toString('base64');
    let r = await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: it2, reason: 'R', description: 'd', sector: 'UTI 1', evidence_base64: bad, evidence_name: 'x.html' });
    assert.equal(r.status, 400);
    r = await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: it2, reason: 'R', description: 'd', sector: 'UTI 1', evidence_base64: bad, evidence_name: 'disfarcado.pdf' });
    assert.equal(r.status, 400, 'conteúdo não é PDF');
    const pdf = Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
    r = await A('POST', '/api/ncs', { professional_category: 'Enfermagem', professional: 'Dra. Teste', account_id: accId, account_item_id: it2, reason: 'R', description: 'd', sector: 'UTI 1', evidence_base64: pdf, evidence_name: 'evidencia.pdf' });
    assert.equal(r.status, 200);
  } finally { s.stop(); }
});
