'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');

test('1.7: educação continuada — leituras, quiz com nota mínima, progresso e adesão', async () => {
  const s = await boot();
  try {
    const A = s.call;
    const ed = (await A('GET', '/api/education')).body;
    assert.equal(ed.readings.length, 5); assert.equal(ed.guide.profile, 'Administrador'); assert.equal(ed.pass_min, 2);
    const r = (await A('GET', '/api/education/glosas')).body;
    assert.equal(r.reading.quiz.length, 3);
    assert.equal(r.reading.quiz[0].answer, undefined, 'respostas não vão para a tela');
    assert.ok('ncs30' in r.stats && 'conv' in r.stats);
    assert.equal((await A('POST', '/api/education/glosas/quiz', { answers: [0, 1] })).status, 400, 'todas as perguntas');
    let q = (await A('POST', '/api/education/glosas/quiz', { answers: [1, 0, 0] })).body;
    assert.equal(q.score, 0); assert.equal(q.passed, false); assert.equal(q.results[0].answer, 0);
    q = (await A('POST', '/api/education/glosas/quiz', { answers: [0, 1, 0] })).body;
    assert.equal(q.score, 2); assert.equal(q.passed, true); assert.equal(q.progress.attempts, 2);
    q = (await A('POST', '/api/education/glosas/quiz', { answers: [1, 0, 0] })).body;
    assert.equal(q.progress.passed, 1, 'uma vez aprovado, continua aprovado'); assert.equal(q.progress.best_score, 2);
    const home = (await A('GET', '/api/home')).body;
    assert.equal(home.education.done, 1); assert.ok(home.tip); assert.ok(home.week); assert.equal(home.week.days.length, 7, 'semana com 7 dias');
    const adh = (await A('GET', '/api/education-adherence')).body;
    assert.equal(adh.people[0].done, 1); assert.equal(adh.sectors[0].label, 'Auditoria e gestão'); assert.equal(adh.sectors[0].pct, 20);
    // setor não vê adesão; vê o próprio início
    await A('POST', '/api/users', { full_name: 'Nina Setor', username: 'nina.setor', profile: 'Setor', password: 'Provisoria1', sectors: ['UTI 1'] });
    const nina = s.client();
    await nina('POST', '/api/auth/login', { username: 'nina.setor', password: 'Provisoria1' });
    await nina('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'NinaSenha22' });
    assert.equal((await nina('GET', '/api/education-adherence')).status, 403);
    const nh = (await nina('GET', '/api/home')).body;
    assert.deepEqual(nh.sectors, ['UTI 1']); assert.equal(nh.to_fix_total, 0); assert.equal(nh.money, false);
    assert.equal((await nina('GET', '/api/education')).body.guide.profile, 'Setor');
    assert.equal((await nina('GET', '/api/education/glosas')).body.stats.value_open, undefined, 'setor não vê valores');
  } finally { s.stop(); }
});

test('1.7: responsável e WhatsApp do setor; números de convênio em Configurações', async () => {
  const s = await boot();
  try {
    const A = s.call;
    const sec = (await A('GET', '/api/sectors')).body.find((x) => x.name === 'UTI 1');
    assert.equal((await A('PUT', `/api/sectors/${sec.id}`, { manager_phone: '123' })).status, 400);
    assert.equal((await A('PUT', `/api/sectors/${sec.id}`, { manager_name: 'Enf. Marta Reis', manager_phone: '(85) 99999-4417' })).status, 200);
    const l = (await A('GET', '/api/lists')).body;
    assert.deepEqual(l.sector_contact['UTI 1'], { name: 'Enf. Marta Reis', phone: '85999994417' });
    assert.equal((await A('PUT', '/api/settings', { conv_glosa_inicial: '140' })).status, 400);
    assert.equal((await A('PUT', '/api/settings', { conv_glosa_inicial: '15,9', conv_glosa_final: '1.7', conv_prazo_recebimento: '77', conv_periodo: '3º tri 2026' })).status, 200);
    const st = (await A('GET', '/api/education/glosas')).body.stats.conv;
    assert.deepEqual(st, { glosa_inicial: '15.9', glosa_final: '1.7', prazo: '77', periodo: '3º tri 2026' });
  } finally { s.stop(); }
});
